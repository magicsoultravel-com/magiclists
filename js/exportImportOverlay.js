/**
 * @module {"owns":"Backup & transfer floating panel: one manager surface for cloud checkpoints, file exports, scheduled backups and imports","related":["cloudBackup.js","scheduledBackup.js","checkpointPartsUi.js","backup.js","app/services.js","desktopFloatChrome.js","desktopStack.js"],"events":["cloud:status-changed","scheduled:status-changed"]}
 *
 * Compact icon grid, not a wall of text: the ten retired sidebar controls are
 * one icon-only tile each (the full sentence rides on hover/aria), the schedule
 * group hosts its own interval + start/pause/stop + parts controls so nothing
 * has to be configured in a second popover, and the history group lists each
 * export target's last export time (the timestamps the export paths persist).
 */
import { bindFloatResize, mountFloatChrome } from './desktopFloatChrome.js';
import { raiseDesktopElement } from './desktopStack.js';
import { escapeAttr, escapeHTML } from './domEscape.js';
import { ACTION_ICONS, CARD_ICONS } from './icons.js';
import {
    formatExportTimestamp,
    readLastCloudExportAt,
    readLastLocalExportAt,
    readLastLocalTxtExportAt,
    readLastMediaMetaExportAt,
    readLastMediaZipExportAt
} from './backup.js';
import { bindCheckpointPartsUi, renderCheckpointPartsHtml } from './checkpointPartsUi.js';
import { showAppToast } from './toast.js';

const PANEL_STORAGE_KEY = 'matrix_backup_panel';
const DEFAULT_W = 380;
const MIN_W = 320;
const MIN_H = 240;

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
 *
 * `label` is the terse tile caption (kept for the aria-label); `hint` is
 * the sentence that only shows up as the tooltip/aria description.
 */
export const BACKUP_SECTIONS = Object.freeze([
    Object.freeze({
        id: 'cloud',
        title: 'Cloud',
        kind: 'actions',
        status: 'cloud',
        actions: Object.freeze([
            Object.freeze({ id: 'cloud-open', label: 'Cloud', hint: 'Connect or manage a cloud drive', icon: 'cloud' }),
            Object.freeze({ id: 'cloud-export', label: 'Upload', hint: 'Upload a checkpoint to the cloud now', icon: 'cloudExport' }),
            Object.freeze({ id: 'cloud-import', label: 'Restore', hint: 'Restore from a cloud checkpoint', icon: 'cloudImport' })
        ])
    }),
    Object.freeze({
        id: 'export',
        title: 'Export',
        kind: 'actions',
        actions: Object.freeze([
            Object.freeze({ id: 'export-db', label: 'Backup', hint: 'Download a JSON backup of the whole library', icon: 'export' }),
            Object.freeze({ id: 'export-all', label: 'Everything', hint: 'Workspace plus media archive (ZIP)', icon: 'archive' }),
            Object.freeze({ id: 'export-txt', label: 'Text', hint: 'Export every note as plain text', icon: 'exportTxt' })
        ])
    }),
    Object.freeze({
        id: 'schedule',
        title: 'Schedule',
        kind: 'schedule',
        status: 'scheduler'
    }),
    Object.freeze({
        id: 'import',
        title: 'Import',
        kind: 'actions',
        actions: Object.freeze([
            Object.freeze({ id: 'import-db', label: 'Backup', hint: 'Replace the library from a JSON backup', icon: 'importBackup' }),
            Object.freeze({ id: 'import-all', label: 'Everything', hint: 'Restore a full ZIP archive', icon: 'importAll' }),
            Object.freeze({ id: 'import-note', label: 'Note', hint: 'Add a single-note package', icon: 'importNote' })
        ])
    }),
    Object.freeze({
        id: 'history',
        title: 'History',
        kind: 'history'
    })
]);

const CLOUD_GATED_ACTIONS = new Set(['cloud-export', 'cloud-import']);

/**
 * Export targets with the readers that already record "last exported" for
 * them (js/backup.js writes the timestamps; the sidebar stats show them).
 * The History group lists each with the time it was last exported.
 */
export const BACKUP_EXPORT_HISTORY = Object.freeze([
    Object.freeze({
        id: 'local-json',
        label: 'JSON backup',
        hint: 'Whole-library JSON backup (notes, links, media meta)',
        readLastExportAt: readLastLocalExportAt
    }),
    Object.freeze({
        id: 'local-txt',
        label: 'TXT export',
        hint: 'Every note as plain text',
        readLastExportAt: readLastLocalTxtExportAt
    }),
    Object.freeze({
        id: 'media-meta',
        label: 'Media meta',
        hint: 'Media library metadata as JSON',
        readLastExportAt: readLastMediaMetaExportAt
    }),
    Object.freeze({
        id: 'media-zip',
        label: 'Media ZIP',
        hint: 'Media binaries as a ZIP archive',
        readLastExportAt: readLastMediaZipExportAt
    }),
    Object.freeze({
        id: 'cloud',
        label: 'Cloud checkpoint',
        hint: 'Checkpoint uploaded to the cloud',
        readLastExportAt: readLastCloudExportAt
    })
]);

/** "Last exported" label for one history entry ("Never" before the first). */
export function formatBackupHistoryAt(entry) {
    const ts = entry?.readLastExportAt?.();
    return ts ? formatExportTimestamp(ts) : 'Never';
}

let panel = null;
let appApi = null;
let deps = null;
let depsPromise = null;
let floatChromeBound = false;
let chromeRendered = false;
let statusTimerId = null;

function clamp(n, min, max) {
    return Math.min(max, Math.max(min, n));
}

/** Compact duration for the group state line ("2h 05m", "4m 12s", "9s"). */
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
 * Human label for the cloud group header — the only place cloud state is shown.
 * @param {{ configured?: boolean, connected?: boolean, provider?: string|null }|null} status
 */
export function formatCloudStatus(status) {
    if (!status || !status.configured) return 'Not connected';
    const provider = PROVIDER_LABELS[status.provider] || 'Cloud';
    return status.connected ? `${provider} · connected` : `${provider} · offline`;
}

/**
 * Human label for the schedule group header (next run / paused / running).
 * @param {{ enabled?: boolean, paused?: boolean, running?: boolean, remainingMs?: number }|null} status
 */
export function formatSchedulerStatus(status) {
    if (!status || !status.enabled) return 'Off';
    if (status.paused) return `Paused · ${formatDuration(status.remainingMs)} left`;
    if (status.running) return 'Backing up…';
    return `Next in ${formatDuration(status.remainingMs)}`;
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
    const maxW = Math.max(MIN_W, window.innerWidth - 16);
    const maxH = Math.max(MIN_H, window.innerHeight - 16);
    const width = clamp(Number.isFinite(saved.w) ? saved.w : DEFAULT_W, MIN_W, maxW);
    // No stored height -> let the compact layout size itself; a resize (or a
    // previous session) stores an explicit height and that wins.
    const height = Number.isFinite(saved.h) ? clamp(saved.h, MIN_H, maxH) : null;
    const fallbackX = Math.max(16, (window.innerWidth - width) / 2);
    const fallbackY = Math.max(16, (window.innerHeight - (height ?? MIN_H)) / 5);
    const pos = clampPanelPos(
        Number.isFinite(saved.x) ? saved.x : fallbackX,
        Number.isFinite(saved.y) ? saved.y : fallbackY,
        width,
        height ?? MIN_H
    );
    panel.style.width = `${width}px`;
    if (height === null) panel.style.removeProperty('height');
    else panel.style.height = `${height}px`;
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
    '.backup-panel__tile',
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

function tileHtml(action) {
    const icon = ACTION_ICONS[action.icon] || ACTION_ICONS.export;
    const label = `${action.label} — ${action.hint}`;
    return `<button type="button" class="backup-panel__tile" data-backup-action="${escapeAttr(action.id)}"
                title="${escapeAttr(action.hint)}" aria-label="${escapeAttr(label)}">
                <span class="backup-panel__tile-icon" aria-hidden="true">${icon}</span>
            </button>`;
}

function groupHeadHtml(section) {
    const stateHook = section.status
        ? `\n                <span class="backup-panel__group-state" data-backup-${escapeAttr(section.status)}-state></span>`
        : '';
    return `<div class="backup-panel__group-head">
                <h3 class="backup-panel__group-title">${escapeHTML(section.title)}</h3>${stateHook}
            </div>`;
}

/**
 * The Schedule group owns its controls: interval, transport (start/pause/stop)
 * and the checkpoint parts, so the timer is configured on this page.
 */
function scheduleGroupHtml(section) {
    return `<section class="backup-panel__group backup-panel__group--schedule" data-backup-group="${escapeAttr(section.id)}">
                ${groupHeadHtml(section)}
                <div class="backup-panel__schedule">
                    <label class="backup-panel__every" title="Interval between automatic checkpoints">
                        <span class="backup-panel__every-label">every</span>
                        <input type="number" class="backup-panel__amount" data-schedule-amount
                            min="1" max="99" step="1" inputmode="numeric" aria-label="Interval amount">
                        <select class="backup-panel__unit" data-schedule-unit aria-label="Interval unit">
                            <option value="minutes">min</option>
                            <option value="hours">hours</option>
                        </select>
                    </label>
                    <div class="backup-panel__mini-row">
                        <button type="button" class="backup-panel__mini" data-backup-schedule-action="toggle"
                            title="Start automatic backup" aria-label="Start automatic backup"></button>
                        <button type="button" class="backup-panel__mini" data-backup-schedule-action="stop"
                            title="Stop automatic backup" aria-label="Stop automatic backup"></button>
                        <button type="button" class="backup-panel__mini" data-backup-parts-toggle
                            title="What goes into a checkpoint" aria-label="What goes into a checkpoint"
                            aria-expanded="false"></button>
                    </div>
                </div>
                <div class="backup-panel__parts is-hidden" data-backup-parts></div>
            </section>`;
}

/** One History row: the export target's label plus its last export time. */
function backupHistoryRowHtml(entry) {
    const lastAt = formatBackupHistoryAt(entry);
    return `<div class="backup-panel__history-row" title="${escapeAttr(entry.hint)}">
                    <span class="backup-panel__history-label">${escapeHTML(entry.label)}</span>
                    <span class="backup-panel__history-last">Last: ${escapeHTML(lastAt)}</span>
                </div>`;
}

/**
 * The History group: one row per export target with its last export time —
 * the info the export paths already persisted (see BACKUP_EXPORT_HISTORY).
 */
function historySectionHtml(section) {
    const rows = BACKUP_EXPORT_HISTORY.map((entry) => backupHistoryRowHtml(entry)).join('');
    return `<section class="backup-panel__group" data-backup-group="${escapeAttr(section.id)}">
                ${groupHeadHtml(section)}
                <div class="backup-panel__history">${rows}</div>
            </section>`;
}

function sectionHtml(section) {
    if (section.kind === 'schedule') return scheduleGroupHtml(section);
    if (section.kind === 'history') return historySectionHtml(section);
    const tiles = section.actions.map((action) => tileHtml(action)).join('');
    return `<section class="backup-panel__group" data-backup-group="${escapeAttr(section.id)}">
                ${groupHeadHtml(section)}
                <div class="backup-panel__tiles">${tiles}</div>
            </section>`;
}

/**
 * Repaint state only — never rebuilds markup, so a half-typed interval or an
 * expanded parts section survives every status tick.
 * @param {{ cloud?: object|null, scheduler?: object|null }} [status]
 */
function applyStatus(status = readStatus()) {
    if (!panel) return;

    const cloudState = panel.querySelector('[data-backup-cloud-state]');
    if (cloudState) cloudState.textContent = formatCloudStatus(status.cloud);
    const scheduleState = panel.querySelector('[data-backup-scheduler-state]');
    if (scheduleState) scheduleState.textContent = formatSchedulerStatus(status.scheduler);

    const scheduler = status.scheduler || {};
    const amountInput = panel.querySelector('[data-schedule-amount]');
    if (amountInput && document.activeElement !== amountInput && Number.isFinite(Number(scheduler.amount))) {
        const next = String(scheduler.amount);
        if (amountInput.value !== next) amountInput.value = next;
    }
    const unitSelect = panel.querySelector('[data-schedule-unit]');
    if (unitSelect && scheduler.unit && unitSelect.value !== scheduler.unit) {
        unitSelect.value = scheduler.unit;
    }

    const enabled = !!scheduler.enabled;
    const paused = enabled && !!scheduler.paused;
    const toggleBtn = panel.querySelector('[data-backup-schedule-action="toggle"]');
    if (toggleBtn) {
        const title = !enabled
            ? 'Start automatic backup'
            : (paused ? 'Resume automatic backup' : 'Pause automatic backup');
        if (toggleBtn.dataset.title !== title) {
            toggleBtn.innerHTML = !enabled || paused ? ACTION_ICONS.play : ACTION_ICONS.pause;
            toggleBtn.dataset.title = title;
        }
        toggleBtn.title = title;
        toggleBtn.setAttribute('aria-label', title);
        toggleBtn.setAttribute('aria-pressed', enabled && !paused ? 'true' : 'false');
        toggleBtn.classList.toggle('is-active', enabled && !paused);
    }
    const stopBtn = panel.querySelector('[data-backup-schedule-action="stop"]');
    if (stopBtn) {
        stopBtn.disabled = !enabled;
        stopBtn.classList.toggle('is-disabled', !enabled);
    }

    // Export history can move while the panel sits open (manual export, cloud
    // upload, scheduled checkpoint) — refresh the last-export times.
    const historyHost = panel.querySelector('.backup-panel__history');
    if (historyHost) {
        historyHost.innerHTML = BACKUP_EXPORT_HISTORY.map((entry) => backupHistoryRowHtml(entry)).join('');
    }

    panel.querySelectorAll('[data-backup-action]').forEach((tile) => {
        const gated = isActionGated(tile.dataset.backupAction, status);
        tile.disabled = gated;
        tile.classList.toggle('is-disabled', gated);
    });
}

function renderChrome() {
    if (!panel || chromeRendered) return;
    const header = panel.querySelector('[data-backup-header]');
    if (header) {
        header.innerHTML = '<h2 class="backup-panel__title">Backup</h2>';
    }
    const body = panel.querySelector('[data-backup-body]');
    if (body) {
        body.innerHTML = BACKUP_SECTIONS.map((section) => sectionHtml(section)).join('');
    }
    const drag = panel.querySelector('[data-backup-drag]');
    if (drag) drag.innerHTML = CARD_ICONS.drag;
    const closeBtn = panel.querySelector('[data-backup-close]');
    if (closeBtn) closeBtn.innerHTML = CARD_ICONS.close;
    const stopBtn = panel.querySelector('[data-backup-schedule-action="stop"]');
    if (stopBtn) stopBtn.innerHTML = ACTION_ICONS.stop;
    const partsBtn = panel.querySelector('[data-backup-parts-toggle]');
    if (partsBtn) partsBtn.innerHTML = ACTION_ICONS.sliders;
    chromeRendered = true;
    applyStatus();
}

function partsRoot() {
    return panel?.querySelector('[data-backup-parts]') || null;
}

/** Render the NOTES/BOARD/CANVAS/MEDIA + tag controls inside the schedule group. */
function renderParts() {
    const host = partsRoot();
    const scheduler = deps?.ScheduledBackup;
    if (!host || !scheduler) return;
    host.innerHTML = `${renderCheckpointPartsHtml(scheduler.getConfig(), {
        includeTag: true,
        checkpointHint: ''
    })}<p class="backup-panel__parts-hint">Restore checkpoints oldest → newest.</p>`;
    bindCheckpointPartsUi(host, {
        readConfig: () => scheduler.getConfig(),
        writeConfig: (config) => scheduler.saveConfig(config),
        onRerender: () => renderParts()
    });
}

/** Re-render the parts only while they are on screen (fingerprints moved). */
function syncParts() {
    const host = partsRoot();
    if (!host || host.classList.contains('is-hidden')) return;
    renderParts();
}

function toggleParts(btn) {
    const host = partsRoot();
    if (!host) return;
    const hidden = host.classList.toggle('is-hidden');
    btn.setAttribute('aria-expanded', hidden ? 'false' : 'true');
    if (!hidden) renderParts();
}

/** Cloud popovers are fixed at z-index 343; a raised panel could outrank them. */
function raiseCloudPopover() {
    const popover = document.querySelector('.cloud-popover');
    if (popover && !popover.classList.contains('is-hidden')) raiseDesktopElement(popover);
}

async function runScheduleAction(action) {
    const loaded = await loadDeps();
    const scheduler = loaded?.ScheduledBackup;
    if (!scheduler) return;
    if (action === 'toggle') {
        const state = scheduler.getStatus();
        if (!state.enabled) scheduler.start(panel);
        else if (state.paused) scheduler.resume();
        else scheduler.pause();
    } else if (action === 'stop') {
        scheduler.stop();
    }
    applyStatus(readStatus());
    syncParts();
}

async function saveInterval(patch) {
    const loaded = await loadDeps();
    if (!loaded?.ScheduledBackup) return;
    loaded.ScheduledBackup.setIntervalConfig(patch);
    applyStatus(readStatus());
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
    const { CloudBackup } = loaded;

    switch (actionId) {
        case 'cloud-open':
            CloudBackup.handleCloudClick(anchor);
            raiseCloudPopover();
            break;
        case 'cloud-export':
            await CloudBackup.exportCheckpoint(anchor);
            break;
        case 'cloud-import':
            CloudBackup.handleImportClick(anchor);
            raiseCloudPopover();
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
            // Let the cloud popover opened from this panel close first.
            if (e.target?.closest?.('.cloud-popover')) return;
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
        // the group headers show the real state without a full re-render.
        void loadDeps().then(() => {
            if (!panel) return;
            applyStatus(readStatus());
            syncParts();
        });
    },

    bindChrome() {
        if (!panel) return;
        panel.querySelector('[data-backup-close]')?.addEventListener('click', () => this.close());
        const body = panel.querySelector('[data-backup-body]');
        body?.addEventListener('click', (e) => {
            const tile = e.target.closest?.('[data-backup-action]');
            if (tile && panel.contains(tile) && !tile.disabled) {
                e.preventDefault();
                void runAction(tile.dataset.backupAction, tile);
                return;
            }
            const scheduled = e.target.closest?.('[data-backup-schedule-action]');
            if (scheduled && panel.contains(scheduled) && !scheduled.disabled) {
                e.preventDefault();
                void runScheduleAction(scheduled.dataset.backupScheduleAction);
                return;
            }
            const partsToggle = e.target.closest?.('[data-backup-parts-toggle]');
            if (partsToggle && panel.contains(partsToggle)) {
                e.preventDefault();
                toggleParts(partsToggle);
            }
        });
        body?.addEventListener('change', (e) => {
            const target = e.target;
            if (target?.matches?.('[data-schedule-amount]')) {
                void saveInterval({ amount: target.value });
            } else if (target?.matches?.('[data-schedule-unit]')) {
                void saveInterval({ unit: target.value });
            }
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
        applyStatus(readStatus());
        syncParts();
    },

    /** Keep the group headers honest while the panel sits open. */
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

