/**
 * @module {"owns":"Backup & transfer floating panel: one manager surface for cloud checkpoints, file exports, scheduled backups and imports","related":["cloudBackup.js","scheduledBackup.js","app/services.js","desktopFloatChrome.js","desktopStack.js"],"events":["cloud:status-changed","scheduled:status-changed"]}
 */
import { bindFloatResize, mountFloatChrome } from './desktopFloatChrome.js';
import { raiseDesktopElement } from './desktopStack.js';
import { escapeAttr, escapeHTML } from './domEscape.js';
import { ACTION_ICONS, CARD_ICONS } from './icons.js';
import { showAppToast } from './toast.js';

const PANEL_STORAGE_KEY = 'matrix_backup_panel';
const DEFAULT_W = 520;
const DEFAULT_H = 600;
const MIN_W = 380;
const MIN_H = 320;

const PROVIDER_LABELS = Object.freeze({
    mega: 'MEGA',
    local: 'Local folder'
});

const CLOUD_STATUS_EVENT = 'cloud:status-changed';
const SCHEDULED_STATUS_EVENT = 'scheduled:status-changed';
const STATUS_POLL_MS = 1000;

/**
 * Every action the manager exposes, grouped for display. Pure data so the
 * renderer, the click router and the tests all read the same list.
 */
export const BACKUP_SECTIONS = Object.freeze([
    Object.freeze({
        id: 'cloud',
        title: 'Cloud',
        description: 'Sync checkpoints with MEGA or a local folder.',
        actions: Object.freeze([
            Object.freeze({ id: 'cloud-open', label: 'Cloud backup', hint: 'Connect or manage a cloud drive', icon: 'cloud' }),
            Object.freeze({ id: 'cloud-export', label: 'Export to cloud', hint: 'Upload a checkpoint now', icon: 'cloudExport' }),
            Object.freeze({ id: 'cloud-import', label: 'Import from cloud', hint: 'Restore from a cloud checkpoint', icon: 'cloudImport' })
        ])
    }),
    Object.freeze({
        id: 'export',
        title: 'Export',
        description: 'Download this workspace to a file on this device.',
        actions: Object.freeze([
            Object.freeze({ id: 'export-db', label: 'Export backup', hint: 'JSON package of the whole library', icon: 'export' }),
            Object.freeze({ id: 'export-all', label: 'Export all', hint: 'Workspace plus media archive (ZIP)', icon: 'export' }),
            Object.freeze({ id: 'export-txt', label: 'Export as TXT', hint: 'Every note as plain text', icon: 'exportTxt' }),
            Object.freeze({ id: 'schedule', label: 'Scheduled backup', hint: 'Automatic checkpoints on a timer', icon: 'scheduleExport' })
        ])
    }),
    Object.freeze({
        id: 'import',
        title: 'Import',
        description: 'Restore from a file on this device.',
        actions: Object.freeze([
            Object.freeze({ id: 'import-db', label: 'Import backup', hint: 'Replace the library from a JSON backup', icon: 'importBackup' }),
            Object.freeze({ id: 'import-all', label: 'Import all', hint: 'Restore a full ZIP archive', icon: 'importAll' }),
            Object.freeze({ id: 'import-note', label: 'Import note', hint: 'Add a single-note package', icon: 'importNote' })
        ])
    })
]);

const CLOUD_GATED_ACTIONS = new Set(['cloud-export', 'cloud-import']);

let panel = null;
let appApi = null;
let deps = null;
let depsPromise = null;
let floatChromeBound = false;
let statusTimerId = null;

function clamp(n, min, max) {
    return Math.min(max, Math.max(min, n));
}

/** Format a duration for the status chips (compact: "2h 05m", "4m 12s", "9s"). */
function formatDuration(ms) {
    const value = Number(ms);
    const totalSec = Number.isFinite(value) ? Math.max(0, Math.ceil(value / 1000)) : 0;
    const hours = Math.floor(totalSec / 3600);
    const minutes = Math.floor((totalSec % 3600) / 60);
    const seconds = totalSec % 60;
    if (hours > 0) {
        return `${hours}h ${String(minutes).padStart(2, '0')}m`;
    }
    if (minutes > 0) {
        return `${minutes}m ${String(seconds).padStart(2, '0')}s`;
    }
    return `${seconds}s`;
}

/**
 * Human label for the cloud half of the footer.
 * @param {{ configured?: boolean, connected?: boolean, provider?: string|null }|null} status
 */
export function formatCloudStatus(status) {
    if (!status || !status.configured) return 'Not connected';
    const provider = PROVIDER_LABELS[status.provider] || 'Cloud';
    return status.connected ? `${provider} · connected` : `${provider} · offline`;
}

/**
 * Human label for the scheduled-backup half of the footer.
 * @param {{ enabled?: boolean, paused?: boolean, running?: boolean, remainingMs?: number }|null} status
 */
export function formatSchedulerStatus(status) {
    if (!status || !status.enabled) return 'Off';
    if (status.paused) return `Paused · ${formatDuration(status.remainingMs)} left`;
    if (status.running) return 'Backing up…';
    return `Next in ${formatDuration(status.remainingMs)}`;
}

/**
 * One-line header summary combining both halves.
 * @param {{ cloud?: object|null, scheduler?: object|null }} [status]
 */
export function buildBackupSummary(status = {}) {
    return `${formatCloudStatus(status.cloud)} · ${formatSchedulerStatus(status.scheduler)}`;
}

function isActionGated(actionId, status) {
    if (!CLOUD_GATED_ACTIONS.has(actionId)) return false;
    return !(status?.cloud?.configured && status?.cloud?.connected);
}

/** Lazily pull the cloud/scheduler singletons so the panel module stays cheap. */
async function loadDeps() {
    if (deps) return deps;
    if (!depsPromise) {
        depsPromise = Promise.all([
            import('./cloudBackup.js'),
            import('./scheduledBackup.js')
        ]).then(([cloudModule, scheduleModule]) => {
            deps = {
                CloudBackup: cloudModule.CloudBackup,
                ScheduledBackup: scheduleModule.ScheduledBackup
            };
            return deps;
        }).catch(() => {
            depsPromise = null;
            return null;
        });
    }
    return depsPromise;
}

function readStatus() {
    return {
        cloud: deps?.CloudBackup?.getStatus?.() || null,
        scheduler: deps?.ScheduledBackup?.getStatus?.() || null
    };
}

function loadPanelGeom() {
    try {
        return JSON.parse(localStorage.getItem(PANEL_STORAGE_KEY) || 'null') || {};
    } catch {
        return {};
    }
}

function savePanelGeom(patch = {}) {
    if (!panel) return;
    const next = {
        ...loadPanelGeom(),
        x: panel.offsetLeft,
        y: panel.offsetTop,
        w: panel.offsetWidth,
        h: panel.offsetHeight,
        ...patch
    };
    try {
        localStorage.setItem(PANEL_STORAGE_KEY, JSON.stringify(next));
    } catch {
        /* ignore quota */
    }
}

function viewportBounds() {
    return {
        left: 8,
        top: 8,
        right: window.innerWidth - 8,
        bottom: window.innerHeight - 8
    };
}

function clampPanelPos(x, y, w, h) {
    const b = viewportBounds();
    return {
        x: clamp(x, b.left, Math.max(b.left, b.right - w)),
        y: clamp(y, b.top, Math.max(b.top, b.bottom - h))
    };
}

function applySavedGeometry() {
    if (!panel) return;
    const saved = loadPanelGeom();
    const w = Number.isFinite(saved.w) ? saved.w : DEFAULT_W;
    const h = Number.isFinite(saved.h) ? saved.h : DEFAULT_H;
    const width = clamp(w, MIN_W, window.innerWidth - 16);
    const height = clamp(h, MIN_H, window.innerHeight - 16);
    const fallbackX = Math.max(16, (window.innerWidth - width) / 2);
    const fallbackY = Math.max(16, (window.innerHeight - height) / 5);
    const pos = clampPanelPos(
        Number.isFinite(saved.x) ? saved.x : fallbackX,
        Number.isFinite(saved.y) ? saved.y : fallbackY,
        width,
        height
    );
    panel.style.width = `${width}px`;
    panel.style.height = `${height}px`;
    panel.style.left = `${pos.x}px`;
    panel.style.top = `${pos.y}px`;
}

function bringPanelFront() {
    if (panel) raiseDesktopElement(panel);
}

function pointerDelta(clientX, clientY, startX, startY) {
    return { dx: clientX - startX, dy: clientY - startY };
}

const PANEL_DRAG_BLOCK_SEL = [
    'button',
    'input',
    'textarea',
    'select',
    'a',
    'label',
    '.btn',
    '.backup-panel__row',
    '.ff-resize',
    '.ff-resize-layer'
].join(', ');

function isPanelDragBlocked(target) {
    if (!target?.closest) return true;
    if (target.closest('.backup-panel__drag')) return false;
    if (target.closest('.card-act')) return true;
    return !!target.closest(PANEL_DRAG_BLOCK_SEL);
}

function bindPanelDrag() {
    if (!panel) return;
    let dragging = false;
    let startX = 0;
    let startY = 0;
    let originLeft = 0;
    let originTop = 0;

    const onPointerDown = (e) => {
        if (e.button !== 0 || !panel.contains(e.target) || isPanelDragBlocked(e.target)) return;
        e.preventDefault();
        dragging = true;
        startX = e.clientX;
        startY = e.clientY;
        originLeft = panel.offsetLeft;
        originTop = panel.offsetTop;
        try {
            panel.setPointerCapture(e.pointerId);
        } catch {
            /* ignore */
        }
        panel.classList.add('is-dragging');
        bringPanelFront();
    };

    const onPointerMove = (e) => {
        if (!dragging) return;
        const { dx, dy } = pointerDelta(e.clientX, e.clientY, startX, startY);
        const pos = clampPanelPos(originLeft + dx, originTop + dy, panel.offsetWidth, panel.offsetHeight);
        panel.style.left = `${pos.x}px`;
        panel.style.top = `${pos.y}px`;
    };

    const endDrag = (e) => {
        if (!dragging) return;
        dragging = false;
        panel.classList.remove('is-dragging');
        try {
            panel.releasePointerCapture(e.pointerId);
        } catch {
            /* ignore */
        }
        savePanelGeom();
    };

    panel.addEventListener('pointerdown', onPointerDown);
    panel.addEventListener('pointermove', onPointerMove);
    panel.addEventListener('pointerup', endDrag);
    panel.addEventListener('pointercancel', endDrag);
}

function setupFloatingChrome() {
    if (!panel || floatChromeBound) return;
    mountFloatChrome(panel, { resizable: true, mode: 'tool' });
    bindFloatResize(panel, {
        mins: { w: MIN_W, h: MIN_H },
        getBounds: viewportBounds,
        pointerDelta,
        clampPosition: (el, x, y) => clampPanelPos(x, y, el.offsetWidth, el.offsetHeight),
        onEnd: () => savePanelGeom(),
        onBringToFront: bringPanelFront
    });
    bindPanelDrag();
    panel.addEventListener('pointerdown', () => bringPanelFront());
    floatChromeBound = true;
}

function buildSectionHtml(section) {
    const rows = section.actions.map((action) => {
        const icon = ACTION_ICONS[action.icon] || ACTION_ICONS.export;
        return `<button type="button" class="backup-panel__row" data-backup-action="${escapeAttr(action.id)}"
                    title="${escapeAttr(action.hint)}">
                    <span class="backup-panel__row-icon" aria-hidden="true">${icon}</span>
                    <span class="backup-panel__row-text">
                        <span class="backup-panel__row-label">${escapeHTML(action.label)}</span>
                        <span class="backup-panel__row-hint">${escapeHTML(action.hint)}</span>
                    </span>
                </button>`;
    }).join('');
    return `<section class="backup-panel__group" data-backup-group="${escapeAttr(section.id)}">
                <h3 class="backup-panel__group-title">${escapeHTML(section.title)}</h3>
                <p class="backup-panel__group-desc">${escapeHTML(section.description)}</p>
                <div class="backup-panel__rows">${rows}</div>
            </section>`;
}

function applyStatus(status) {
    if (!panel) return;
    const summary = panel.querySelector('[data-backup-summary]');
    if (summary) summary.textContent = buildBackupSummary(status);
    const cloudState = panel.querySelector('[data-backup-cloud-state]');
    if (cloudState) cloudState.textContent = formatCloudStatus(status.cloud);
    const scheduleState = panel.querySelector('[data-backup-schedule-state]');
    if (scheduleState) scheduleState.textContent = formatSchedulerStatus(status.scheduler);
    panel.querySelectorAll('[data-backup-action]').forEach((row) => {
        const gated = isActionGated(row.dataset.backupAction, status);
        row.disabled = gated;
        row.classList.toggle('is-disabled', gated);
    });
}

function renderChrome() {
    if (!panel) return;
    const status = readStatus();
    const header = panel.querySelector('[data-backup-header]');
    if (header) {
        header.innerHTML = `
            <h2 class="backup-panel__title">Backup &amp; transfer</h2>
            <p class="backup-panel__summary" data-backup-summary></p>
        `;
    }
    const body = panel.querySelector('[data-backup-body]');
    if (body) {
        body.innerHTML = BACKUP_SECTIONS.map((section) => buildSectionHtml(section)).join('');
    }
    const footer = panel.querySelector('[data-backup-footer]');
    if (footer) {
        footer.innerHTML = `
            <span class="backup-panel__chip">
                <span class="backup-panel__chip-label">Cloud</span>
                <span class="backup-panel__chip-value" data-backup-cloud-state></span>
            </span>
            <span class="backup-panel__chip">
                <span class="backup-panel__chip-label">Auto</span>
                <span class="backup-panel__chip-value" data-backup-schedule-state></span>
            </span>
        `;
    }
    const drag = panel.querySelector('[data-backup-drag]');
    if (drag) drag.innerHTML = CARD_ICONS.drag;
    const closeBtn = panel.querySelector('[data-backup-close]');
    if (closeBtn) closeBtn.innerHTML = CARD_ICONS.close;
    applyStatus(status);
}

async function runAction(actionId, anchor) {
    if (actionId === 'import-db' || actionId === 'import-all') {
        const pickerId = actionId === 'import-db' ? 'system-import-file-picker' : 'system-import-all-picker';
        const picker = document.getElementById(pickerId);
        if (!picker) {
            showAppToast('Import picker unavailable');
            return;
        }
        picker.click();
        return;
    }

    if (actionId === 'import-note') {
        const { importNotePackageFromPicker } = await import('./noteQuickActions.js');
        const result = await importNotePackageFromPicker();
        if (result?.status && result.status !== 'cancelled') {
            await appApi?.syncDataStore?.();
        }
        return;
    }

    const loaded = await loadDeps();
    if (!loaded) {
        showAppToast('Backup tools unavailable');
        return;
    }
    const { CloudBackup, ScheduledBackup } = loaded;

    switch (actionId) {
        case 'cloud-open':
            CloudBackup.handleCloudClick(anchor);
            break;
        case 'cloud-export':
            await CloudBackup.exportCheckpoint(anchor);
            break;
        case 'cloud-import':
            CloudBackup.handleImportClick(anchor);
            break;
        case 'schedule':
            ScheduledBackup.handleClick(anchor);
            break;
        case 'export-db':
            await appApi?.executeDataBackupExport?.({ anchor });
            break;
        case 'export-all':
            await appApi?.executeFullBackupExport?.({ anchor });
            break;
        case 'export-txt':
            appApi?.executeExportAllTxt?.({ anchor });
            break;
        default:
            break;
    }
}

export const ExportImportOverlay = {
    /**
     * @param {{ app?: object }} [opts] `app` supplies the export commands and syncDataStore.
     */
    init(opts = {}) {
        panel = document.getElementById('backup-panel');
        if (!panel) return;
        appApi = opts.app || null;

        applySavedGeometry();
        renderChrome();
        this.bindChrome();
        setupFloatingChrome();

        document.addEventListener('keydown', (e) => {
            if (e.key !== 'Escape' || !this.isOpen()) return;
            // Let the cloud/scheduler popovers opened from this panel close first.
            if (e.target?.closest?.('.cloud-popover, .schedule-export-popover')) return;
            e.preventDefault();
            this.close();
        });

        const onStatusEvent = () => {
            if (this.isOpen()) applyStatus(readStatus());
        };
        window.addEventListener(CLOUD_STATUS_EVENT, onStatusEvent);
        window.addEventListener(SCHEDULED_STATUS_EVENT, onStatusEvent);
        window.addEventListener('storage', (e) => {
            if (e.key !== 'matrix_cloud_config' && e.key !== 'matrix_scheduled_export') return;
            if (this.isOpen()) applyStatus(readStatus());
        });

        window.addEventListener('resize', () => {
            if (!panel || panel.classList.contains('is-hidden')) return;
            const pos = clampPanelPos(panel.offsetLeft, panel.offsetTop, panel.offsetWidth, panel.offsetHeight);
            panel.style.left = `${pos.x}px`;
            panel.style.top = `${pos.y}px`;
        });

        // Cloud/scheduler modules are imported lazily; repaint once they land so
        // the footer chips show the real state on the first open.
        void loadDeps().then(() => {
            if (!panel) return;
            renderChrome();
        });
    },

    bindChrome() {
        if (!panel) return;
        panel.querySelector('[data-backup-close]')?.addEventListener('click', () => this.close());
        panel.querySelector('[data-backup-body]')?.addEventListener('click', (e) => {
            const row = e.target.closest?.('[data-backup-action]');
            if (!row || !panel.contains(row) || row.disabled) return;
            e.preventDefault();
            void runAction(row.dataset.backupAction, row);
        });
    },

    isOpen() {
        return !!(panel && !panel.classList.contains('is-hidden'));
    },

    async open() {
        if (!panel) return;
        applySavedGeometry();
        panel.classList.remove('is-hidden');
        panel.classList.add('is-open');
        bringPanelFront();
        this.refresh();
        this.startStatusTimer();
        const loaded = await loadDeps();
        if (loaded && this.isOpen()) this.refresh();
    },

    close() {
        if (!panel) return;
        savePanelGeom();
        panel.classList.remove('is-open');
        panel.classList.add('is-hidden');
        this.stopStatusTimer();
    },

    refresh() {
        renderChrome();
    },

    /** Keep the countdown chips honest while the panel sits open. */
    startStatusTimer() {
        this.stopStatusTimer();
        statusTimerId = window.setInterval(() => {
            if (!this.isOpen()) return;
            applyStatus(readStatus());
        }, STATUS_POLL_MS);
    },

    stopStatusTimer() {
        if (!statusTimerId) return;
        window.clearInterval(statusTimerId);
        statusTimerId = null;
    }
};

