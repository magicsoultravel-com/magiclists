/** @module {"owns":"scheduled JSON/TXT/board/canvas/media auto-export timer and popover", "related":["backup.js","mediaBackup.js","app.js","noteQuickActions.js"]} */
import { ACTION_ICONS, CARD_ICONS } from './icons.js';
import { positionPopoverBelowAnchor } from './popoverPosition.js';
import {
    readLastLocalExportAt,
    readLastLocalTxtExportAt,
    readLastMediaMetaExportAt,
    readLastMediaZipExportAt,
    txtExportFilename,
    writeLastLocalExportAt,
    writeLastLocalTxtExportAt,
    writeLastMediaMetaExportAt,
    writeLastMediaZipExportAt,
    buildNotesExportPayload
} from './backup.js';
import { buildCheckpointExportPayload } from './checkpointBundle.js';
import { itemToTxtExportText, sortItemsForTxtExport } from './noteBodyConversion.js';
import { SidebarStats } from './sidebarStats.js';
import {
    CLAIM_JITTER_MAX_MS,
    CLAIM_SETTLE_MS,
    createClaim,
    finalizeClaim,
    isClaimActive,
    mayCommit,
    normalizeClaim,
    scheduleNextDue
} from './backupClaim.js';
import {
    clampAmount,
    normalizeConfig
} from './scheduledBackupConfig.js';
import {
    bindCheckpointPartsUi,
    readCheckpointPartsFromUi,
    renderCheckpointPartsHtml
} from './checkpointPartsUi.js';

const STORAGE_KEY = 'matrix_scheduled_export';
const DEFAULT_TITLE = 'Scheduled backup';
const RING_CIRCUMFERENCE = 2 * Math.PI * 11;

// Last {enabled,paused} pair broadcast to observers, so the 500ms tick does not
// spam the backup manager panel while the countdown runs.
let lastStatusSignature = null;

function readConfig() {
    try {
        return normalizeConfig(JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null'));
    } catch {
        return normalizeConfig(null);
    }
}

function writeConfig(config) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(normalizeConfig(config)));
}

function intervalMs(config) {
    const amount = clampAmount(config.amount, { allowZero: false });
    return amount * (config.unit === 'hours' ? 3600000 : 60000);
}

function formatRemaining(ms) {
    const totalSec = Math.max(0, Math.ceil(ms / 1000));
    const hours = Math.floor(totalSec / 3600);
    const minutes = Math.floor((totalSec % 3600) / 60);
    const seconds = totalSec % 60;
    if (hours > 0) {
        return `${hours}h ${String(minutes).padStart(2, '0')}m ${String(seconds).padStart(2, '0')}s`;
    }
    if (minutes > 0) {
        return `${minutes}m ${String(seconds).padStart(2, '0')}s`;
    }
    return `${seconds}s`;
}

function buildTxtContent(items) {
    const sortedItems = sortItemsForTxtExport([...(items || [])]);
    const sections = [];
    let currentCategory = null;

    sortedItems.forEach((item) => {
        const categories = Array.isArray(item?.categories) ? item.categories.filter(Boolean) : [];
        const itemCategory = categories.length > 0 ? categories[0] : 'Uncategorized';

        if (itemCategory !== currentCategory) {
            if (currentCategory !== null) sections.push('\n\n---\n\n');
            currentCategory = itemCategory;
        }

        const itemText = itemToTxtExportText(item);
        if (itemText) sections.push(itemText);
    });

    return sections.join('\n\n');
}

/** Persist the per-stream "last export" markers after a bundle download. */
function applyCheckpointMarkers(config, patches) {
    if (!patches) return;
    if (patches.notes) {
        if (config.notes.format === 'txt') {
            writeLastLocalTxtExportAt(patches.notes.lastExportAt);
        } else {
            writeLastLocalExportAt(patches.notes.lastExportAt);
        }
    }
    if (patches.media?.lastMetaExportAt != null) {
        writeLastMediaMetaExportAt(patches.media.lastMetaExportAt);
    }
    if (patches.media?.lastZipExportAt != null) {
        writeLastMediaZipExportAt(patches.media.lastZipExportAt);
    }
}

function downloadBlob(blob, filename) {
    const virtualLink = document.createElement('a');
    virtualLink.href = URL.createObjectURL(blob);
    virtualLink.download = filename;
    virtualLink.click();
    URL.revokeObjectURL(virtualLink.href);
}

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function escapeAttr(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/</g, '&lt;');
}

export const ScheduledBackup = {
    getItems: () => [],
    getLoggedIn: () => true,
    panel: null,
    anchor: null,
    tickId: null,
    busy: false,

    init({ getItems, getLoggedIn } = {}) {
        if (typeof getItems === 'function') this.getItems = getItems;
        if (typeof getLoggedIn === 'function') this.getLoggedIn = getLoggedIn;
        // Other tabs update their ring/labels the moment a claim or finalize
        // lands, instead of waiting up to 500ms for their own tick.
        window.addEventListener('storage', (event) => {
            if (event.key === STORAGE_KEY) {
                this.syncButton();
                this.refreshOpenStatus();
            }
        });
        this.resumeFromStorage();
        this.syncButton();
    },

    resumeFromStorage() {
        const config = readConfig();
        if (!config.enabled) {
            this.stopTick();
            this.syncButton();
            return;
        }
        if (config.paused) {
            this.stopTick();
            this.syncButton();
            return;
        }
        if (!Number.isFinite(config.nextDueAt)) {
            config.nextDueAt = Date.now() + intervalMs(config);
            writeConfig(config);
        }
        this.startTick();
        this.syncButton();
    },

    handleClick(anchor) {
        const btn = anchor || document.getElementById('btn-schedule-export');
        if (!btn) return;
        if (this.panel && !this.panel.classList.contains('is-hidden') && this.anchor === btn) {
            this.close();
            return;
        }
        this.open(btn);
    },

    ensurePanel() {
        if (this.panel) return this.panel;
        const panel = document.createElement('div');
        panel.className = 'schedule-export-popover clock-style-popover is-hidden';
        panel.setAttribute('role', 'dialog');
        panel.setAttribute('aria-label', 'Scheduled backup');
        panel.innerHTML = `
            <div class="schedule-export-popover__header">
                <span class="schedule-export-popover__title">Scheduled backup</span>
                <button type="button" class="card-act schedule-export-popover__close" data-schedule-close title="Close" aria-label="Close">${CARD_ICONS.close}</button>
            </div>
            <div class="schedule-export-popover__body" data-schedule-body></div>
        `;
        document.body.appendChild(panel);
        panel.querySelector('[data-schedule-close]')?.addEventListener('click', (e) => {
            e.stopPropagation();
            this.close();
        });
        this.panel = panel;
        return panel;
    },

    open(anchor) {
        this.anchor = anchor;
        const panel = this.ensurePanel();
        this.renderBody();
        panel.classList.remove('is-hidden');
        positionPopoverBelowAnchor(panel, anchor);
        this.bindDismiss();
        anchor.setAttribute('aria-expanded', 'true');
    },

    close() {
        if (this.panel) this.panel.classList.add('is-hidden');
        this.unbindDismiss();
        this.anchor?.setAttribute('aria-expanded', 'false');
        this.anchor = null;
    },

    bindDismiss() {
        this.unbindDismiss();
        this.outsideHandler = (e) => {
            if (!this.panel || this.panel.classList.contains('is-hidden')) return;
            if (this.panel.contains(e.target)) return;
            if (this.anchor?.contains(e.target)) return;
            this.close();
        };
        this.keyHandler = (e) => {
            if (e.key === 'Escape') this.close();
        };
        document.addEventListener('mousedown', this.outsideHandler);
        document.addEventListener('keydown', this.keyHandler);
    },

    unbindDismiss() {
        if (this.outsideHandler) {
            document.removeEventListener('mousedown', this.outsideHandler);
            this.outsideHandler = null;
        }
        if (this.keyHandler) {
            document.removeEventListener('keydown', this.keyHandler);
            this.keyHandler = null;
        }
    },

    renderBody() {
        const body = this.panel?.querySelector('[data-schedule-body]');
        if (!body) return;
        const config = readConfig();
        const remaining = this.getRemainingMs(config);
        const statusLine = config.enabled
            ? (config.paused
                ? `Paused · ${formatRemaining(remaining)} left`
                : `Running · ${formatRemaining(remaining)} left`)
            : 'Off';

        const jsonLast = readLastLocalExportAt();
        const txtLast = readLastLocalTxtExportAt();
        const metaLast = readLastMediaMetaExportAt();
        const zipLast = readLastMediaZipExportAt();

        body.innerHTML = `
            <div class="schedule-export-popover__field">
                <span class="schedule-export-popover__label">Interval</span>
                <div class="schedule-export-popover__interval">
                    <input type="range" min="0" max="99" value="${escapeAttr(config.amount)}" data-schedule-amount aria-label="Interval amount">
                    <span class="schedule-export-popover__amount" data-schedule-amount-label>${escapeAttr(config.amount)}</span>
                    <select class="schedule-export-popover__unit" data-schedule-unit aria-label="Interval unit">
                        <option value="minutes"${config.unit === 'minutes' ? ' selected' : ''}>minutes</option>
                        <option value="hours"${config.unit === 'hours' ? ' selected' : ''}>hours</option>
                    </select>
                </div>
            </div>
            <p class="schedule-export-popover__meta" data-schedule-status>${escapeAttr(statusLine)}</p>
            ${renderCheckpointPartsHtml(config, {
                jsonLast,
                txtLast,
                metaLast,
                zipLast,
                includeTag: true
            })}
            <div class="schedule-export-popover__actions">
                ${config.enabled
                    ? `
                        <button type="button" class="btn btn--compact" data-schedule-toggle-pause>${config.paused ? 'Resume' : 'Pause'}</button>
                        <button type="button" class="btn btn--compact" data-schedule-stop>Stop</button>
                    `
                    : `<button type="button" class="btn btn--compact" data-schedule-start>Start</button>`}
            </div>
        `;

        bindCheckpointPartsUi(body, {
            readConfig,
            writeConfig,
            onRerender: () => this.renderBody(),
            includeTag: true
        });

        const amountInput = body.querySelector('[data-schedule-amount]');
        const amountLabel = body.querySelector('[data-schedule-amount-label]');
        amountInput?.addEventListener('input', () => {
            const display = clampAmount(amountInput.value, { allowZero: true });
            if (amountLabel) amountLabel.textContent = String(display);
            const next = readConfig();
            next.amount = display;
            if (next.enabled && !next.paused) {
                next.amount = clampAmount(display, { allowZero: false });
                next.nextDueAt = Date.now() + intervalMs(next);
                if (amountLabel) amountLabel.textContent = String(next.amount);
                if (amountInput) amountInput.value = String(next.amount);
            }
            writeConfig(next);
            this.syncButton();
        });

        body.querySelector('[data-schedule-unit]')?.addEventListener('change', (e) => {
            const next = readConfig();
            next.unit = e.target.value === 'hours' ? 'hours' : 'minutes';
            if (next.enabled && !next.paused) {
                next.nextDueAt = Date.now() + intervalMs(next);
            }
            writeConfig(next);
            this.syncButton();
            this.renderBody();
        });

        body.querySelector('[data-schedule-start]')?.addEventListener('click', () => this.start());
        body.querySelector('[data-schedule-toggle-pause]')?.addEventListener('click', () => {
            const cfg = readConfig();
            if (cfg.paused) this.resume();
            else this.pause();
        });
        body.querySelector('[data-schedule-stop]')?.addEventListener('click', () => this.stop());
    },

    readAmountFromUi() {
        const input = this.panel?.querySelector('[data-schedule-amount]');
        return clampAmount(input?.value, { allowZero: false });
    },

    persistUiTargets(config) {
        return readCheckpointPartsFromUi(this.panel || document, config);
    },

    start() {
        const config = this.persistUiTargets(readConfig());
        if (!config.notes.enabled && !config.media.enabled && !config.board.enabled && !config.canvas.enabled) {
            return;
        }
        config.enabled = true;
        config.paused = false;
        config.amount = this.readAmountFromUi();
        const unitEl = this.panel?.querySelector('[data-schedule-unit]');
        if (unitEl) config.unit = unitEl.value === 'hours' ? 'hours' : 'minutes';
        config.remainingMsWhenPaused = null;
        config.nextDueAt = Date.now() + intervalMs(config);
        writeConfig(config);
        this.startTick();
        this.syncButton();
        this.renderBody();
    },

    pause() {
        const config = readConfig();
        if (!config.enabled || config.paused) return;
        config.paused = true;
        config.remainingMsWhenPaused = this.getRemainingMs(config);
        writeConfig(config);
        this.stopTick();
        this.syncButton();
        this.renderBody();
    },

    resume() {
        const config = readConfig();
        if (!config.enabled || !config.paused) return;
        const remaining = Number.isFinite(config.remainingMsWhenPaused)
            ? Math.max(0, config.remainingMsWhenPaused)
            : intervalMs(config);
        config.paused = false;
        config.remainingMsWhenPaused = null;
        config.nextDueAt = Date.now() + remaining;
        writeConfig(config);
        this.startTick();
        this.syncButton();
        this.renderBody();
    },

    stop() {
        const config = readConfig();
        config.enabled = false;
        config.paused = false;
        config.nextDueAt = null;
        config.remainingMsWhenPaused = null;
        writeConfig(config);
        this.stopTick();
        this.syncButton();
        this.renderBody();
    },

    getRemainingMs(config = readConfig()) {
        if (!config.enabled) return 0;
        if (config.paused) {
            return Math.max(0, Number(config.remainingMsWhenPaused) || 0);
        }
        if (!Number.isFinite(config.nextDueAt)) return intervalMs(config);
        return Math.max(0, config.nextDueAt - Date.now());
    },

    /**
     * Read-only snapshot for the backup manager panel footer chip.
     * @returns {{ enabled: boolean, paused: boolean, running: boolean, remainingMs: number, amount: number, unit: string }}
     */
    getStatus() {
        const config = readConfig();
        const enabled = !!config.enabled;
        const paused = enabled && !!config.paused;
        return {
            enabled,
            paused,
            running: enabled && !paused && isClaimActive(config.runningClaim),
            remainingMs: enabled ? this.getRemainingMs(config) : 0,
            amount: config.amount,
            unit: config.unit
        };
    },

    /** Broadcast the armed/paused state, but only when it actually changes. */
    notifyStatus(config = readConfig()) {
        const signature = `${config.enabled ? 1 : 0}:${config.paused ? 1 : 0}`;
        if (signature === lastStatusSignature) return;
        lastStatusSignature = signature;
        try {
            window.dispatchEvent(new CustomEvent('scheduled:status-changed', { detail: this.getStatus() }));
        } catch {
            /* CustomEvent unavailable — the panel falls back to its poll timer */
        }
    },

    startTick() {
        this.stopTick();
        this.tickId = window.setInterval(() => this.onTick(), 500);
        this.onTick();
    },

    stopTick() {
        if (this.tickId) {
            window.clearInterval(this.tickId);
            this.tickId = null;
        }
    },

    onTick() {
        const config = readConfig();
        if (!config.enabled || config.paused || !this.getLoggedIn()) {
            this.syncButton();
            this.refreshOpenStatus();
            return;
        }
        if (Number.isFinite(config.nextDueAt) && Date.now() >= config.nextDueAt) {
            // A fresh claim means another tab is mid-export — stand down until it
            // finalizes (nextDueAt already advanced) or its lease expires.
            if (isClaimActive(config.runningClaim)) {
                this.syncButton();
                this.refreshOpenStatus();
                return;
            }
            this.claimAndFire(config);
            return;
        }
        this.syncButton();
        this.refreshOpenStatus();
    },

    refreshOpenStatus() {
        if (!this.panel || this.panel.classList.contains('is-hidden')) return;
        const status = this.panel.querySelector('[data-schedule-status]');
        if (!status) return;
        const config = readConfig();
        const remaining = this.getRemainingMs(config);
        status.textContent = config.enabled
            ? (config.paused
                ? `Paused · ${formatRemaining(remaining)} left`
                : `Running · ${formatRemaining(remaining)} left`)
            : 'Off';
    },

    /**
     * Two-phase single-writer commit. Called by onTick when the schedule is due
     * and no other tab holds a live claim.
     */
    async claimAndFire(config) {
        if (this.busy) return;
        const claim = createClaim();

        // Consume the due slot BEFORE exporting so no other tab sees "due" while
        // this export is in flight (even if this tab crashes mid-export).
        config.nextDueAt = Date.now() + intervalMs(config);
        config.runningClaim = claim;
        writeConfig(config);

        // Settle: simultaneous bids across tabs resolve by last-write-wins.
        // The jitter staggers identical tick timings so one bid clearly
        // survives; the winner is the tab whose token is still stored.
        const jitter = Math.random() * CLAIM_JITTER_MAX_MS;
        await sleep(CLAIM_SETTLE_MS + jitter);

        const latest = readConfig();
        if (!mayCommit(claim, latest)) {
            // Another tab won the slot — stand down without exporting. The
            // winner already advanced nextDueAt, so we wait for the next interval.
            this.syncButton();
            return;
        }
        await this.fireExport(latest, claim.token);
    },

    /**
     * Run the actual exports as the confirmed claim holder, then finalize by
     * merging results onto the freshest config (claim-scoped).
     * @param {object} config
     * @param {string} claimToken
     */
    async fireExport(config, claimToken) {
        if (this.busy) return;
        this.busy = true;
        let statsDirty = false;
        try {
            // One bundle per tick. The builder still gates every part by its
            // own fingerprint/snapshot, so a quiet tick downloads nothing and
            // a note-only tick ships a tiny ZIP with just the notes part.
            const result = await this.exportCheckpoint(config);
            statsDirty = result.changed || statsDirty;
            this.finalizeExport(claimToken, result.patches || {
                notes: null, media: null, board: null, canvas: null
            });
            if (statsDirty) SidebarStats.update();
        } catch (err) {
            console.warn('[ScheduledBackup] export failed', err);
            this.finalizeExport(claimToken, null);
        } finally {
            this.busy = false;
            this.syncButton();
            if (this.panel && !this.panel.classList.contains('is-hidden')) {
                this.renderBody();
            }
        }
    },

    /**
     * Merge export results (fingerprints / timestamps / zip snapshot) onto the
     * FRESH config, clear our claim, and re-arm nextDueAt only when the
     * schedule is still enabled and not paused. This is what prevents a Stop or
     * Pause clicked in another tab mid-export from being resurrected, and what
     * lets a losing tab's finalize be a clean no-op.
     */
    finalizeExport(claimToken, results) {
        const merged = finalizeClaim(claimToken, readConfig(), results || {});
        if (!merged) return; // claim lost/expired — another window owns the slot.
        writeConfig(scheduleNextDue(merged, intervalMs(merged)));
    },

    /**
     * Build + download ONE checkpoint bundle ZIP carrying whatever changed
     * since the last checkpoint (notes part, board, canvas, media meta and/or
     * only-the-changed media files). Nothing changed → no download.
     * Returns the per-stream patches for finalizeClaim.
     */
    async exportCheckpoint(config) {
        const extras = {};
        if (config.notes.enabled && config.notes.format === 'txt') {
            extras.notesTxtPayload = await this.buildNotesPayload(config.notes);
        }
        const payload = await buildCheckpointExportPayload(config, extras);
        if (payload.skipped) return { changed: false, patches: null };

        downloadBlob(payload.blob, payload.filename);
        applyCheckpointMarkers(config, payload.patches);
        return { changed: true, patches: payload.patches };
    },

    /**
     * @param {{ format?: string, incremental?: boolean, patchSnapshot?: object }} notesConfig
     */
    async buildNotesPayload(notesConfig = {}) {
        const format = notesConfig.format === 'txt' ? 'txt' : 'json';
        if (format === 'txt') {
            const text = buildTxtContent(this.getItems());
            return {
                skipped: false,
                isIncremental: false,
                nextSnapshot: null,
                text,
                textForFingerprint: text,
                blob: new Blob([text], { type: 'text/plain' }),
                filename: txtExportFilename(),
                timestamp: Math.floor(Date.now() / 1000)
            };
        }

        return buildNotesExportPayload({
            incremental: !!notesConfig.incremental,
            snapshot: notesConfig.patchSnapshot
        });
    },

    syncButton() {
        const config = readConfig();
        // Observers (backup manager chip) need this even with no sidebar ring.
        this.notifyStatus(config);

        const btn = document.getElementById('btn-schedule-export');
        if (!btn) return;

        const armed = !!config.enabled;
        const paused = armed && !!config.paused;
        const remaining = this.getRemainingMs(config);
        const total = intervalMs(config);
        const progress = armed && total > 0 ? Math.min(1, Math.max(0, remaining / total)) : 0;

        btn.classList.toggle('is-armed', armed);
        btn.classList.toggle('is-paused', paused);
        btn.style.setProperty('--schedule-progress', String(progress));

        if (!btn.querySelector('.schedule-export-btn__ring')) {
            btn.innerHTML = `
                <svg class="schedule-export-btn__ring" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                    <circle class="schedule-export-btn__ring-track" cx="12" cy="12" r="11" fill="none" stroke-width="2"/>
                    <circle class="schedule-export-btn__ring-progress" cx="12" cy="12" r="11" fill="none" stroke-width="2"
                        stroke-dasharray="${RING_CIRCUMFERENCE}" stroke-dashoffset="0" transform="rotate(-90 12 12)"/>
                </svg>
                <span class="schedule-export-btn__icon">${ACTION_ICONS.scheduleExport}</span>
            `;
        }

        const progressCircle = btn.querySelector('.schedule-export-btn__ring-progress');
        if (progressCircle) {
            const offset = RING_CIRCUMFERENCE * (1 - progress);
            progressCircle.setAttribute('stroke-dashoffset', String(offset));
            progressCircle.style.opacity = armed ? '1' : '0';
        }

        if (armed) {
            const backingUp = isClaimActive(config.runningClaim);
            const label = paused
                ? `Scheduled backup paused · ${formatRemaining(remaining)} left`
                : (backingUp
                    ? 'Scheduled backup running…'
                    : `Auto backup in ${formatRemaining(remaining)}`);
            btn.title = label;
            btn.setAttribute('aria-label', label);
        } else {
            btn.title = DEFAULT_TITLE;
            btn.setAttribute('aria-label', DEFAULT_TITLE);
        }
    }
};
