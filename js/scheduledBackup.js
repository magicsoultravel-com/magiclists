/** @module {"owns":"scheduled JSON/TXT/board/canvas/media auto-export timer (settings UI lives in exportImportOverlay.js)", "related":["backup.js","mediaBackup.js","app.js","exportImportOverlay.js","scheduleRingButton.js"]} */
import { syncScheduleRingButton } from './scheduleRingButton.js';
import {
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
import { readCheckpointPartsFromUi } from './checkpointPartsUi.js';

const STORAGE_KEY = 'matrix_scheduled_export';
const DEFAULT_TITLE = 'Scheduled backup';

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

export const ScheduledBackup = {
    getItems: () => [],
    getLoggedIn: () => true,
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

    /**
     * Interval amount shown by the backup manager's Schedule group.
     * @param {Element|null} [scope] element hosting the `[data-schedule-amount]` input
     * @returns {number|null} null when the surface does not render the input
     */
    readAmountFromUi(scope = null) {
        const input = scope?.querySelector?.('[data-schedule-amount]');
        return input ? clampAmount(input.value, { allowZero: false }) : null;
    },

    /**
     * Fold the part toggles (NOTES/BOARD/CANVAS/MEDIA/tag) of `scope` into a
     * config. Missing checkboxes are left untouched, so a compact surface that
     * does not render them never clobbers the stored selection.
     * @param {object} config
     * @param {Element|null} [scope]
     */
    persistUiTargets(config, scope = null) {
        return readCheckpointPartsFromUi(scope || document, config);
    },

    /**
     * Start (or restart) the timer, reading interval + parts from `scope` (the
     * backup manager panel that hosts the controls).
     * @param {Element|null} [scope]
     */
    start(scope = null) {
        const config = this.persistUiTargets(readConfig(), scope);
        if (!config.notes.enabled && !config.media.enabled && !config.board.enabled && !config.canvas.enabled) {
            return;
        }
        config.enabled = true;
        config.paused = false;
        const amount = this.readAmountFromUi(scope);
        if (amount !== null) config.amount = amount;
        const unitEl = scope?.querySelector?.('[data-schedule-unit]');
        if (unitEl) config.unit = unitEl.value === 'hours' ? 'hours' : 'minutes';
        config.remainingMsWhenPaused = null;
        config.nextDueAt = Date.now() + intervalMs(config);
        writeConfig(config);
        this.startTick();
        this.syncButton();
    },

    pause() {
        const config = readConfig();
        if (!config.enabled || config.paused) return;
        config.paused = true;
        config.remainingMsWhenPaused = this.getRemainingMs(config);
        writeConfig(config);
        this.stopTick();
        this.syncButton();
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
     * Read-only snapshot for the backup manager Schedule group.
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

    /**
     * Normalized config for surfaces that render the same settings (the backup
     * manager's Schedule group). Read-only snapshot — do not mutate.
     * @returns {object}
     */
    getConfig() {
        return readConfig();
    },

    /**
     * Persist a whole config (validated/normalized) and repaint observers.
     * Used by the checkpoint-parts toggles rendered outside the popover.
     * @param {object} config
     */
    saveConfig(config) {
        writeConfig(config);
        this.syncButton();
        return readConfig();
    },

    /**
     * Update just the interval from an external surface, re-arming the
     * countdown when the timer is running so the change takes effect now.
     * @param {{ amount?: number|string, unit?: string }} [patch]
     */
    setIntervalConfig({ amount, unit } = {}) {
        const next = readConfig();
        if (amount !== undefined) next.amount = clampAmount(amount, { allowZero: false });
        if (unit === 'hours' || unit === 'minutes') next.unit = unit;
        if (next.enabled && !next.paused) next.nextDueAt = Date.now() + intervalMs(next);
        writeConfig(next);
        this.syncButton();
        return readConfig();
    },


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
            return;
        }
        if (Number.isFinite(config.nextDueAt) && Date.now() >= config.nextDueAt) {
            // A fresh claim means another tab is mid-export — stand down until it
            // finalizes (nextDueAt already advanced) or its lease expires.
            if (isClaimActive(config.runningClaim)) {
                this.syncButton();
                return;
            }
            this.claimAndFire(config);
            return;
        }
        this.syncButton();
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

    /**
     * Paint the tray button that carries the schedule state.
     *
     * Two hosts, same ring: the legacy standalone `#btn-schedule-export` still
     * owns its markup, and the current `#btn-backup-manager` (one button for the
     * whole backup cluster) gets the ring layered over the manager glyph while
     * a schedule is armed — the icon keeps the old at-a-glance countdown.
     */
    syncButton() {
        const config = readConfig();
        // Observers (backup manager footer/group) need this even with no ring.
        this.notifyStatus(config);

        const legacy = document.getElementById('btn-schedule-export');
        const btn = legacy || document.getElementById('btn-backup-manager');
        if (!btn) return;

        const armed = !!config.enabled;
        const paused = armed && !!config.paused;
        const running = armed && !paused && isClaimActive(config.runningClaim);
        const remaining = this.getRemainingMs(config);
        const total = intervalMs(config);
        const progress = armed && total > 0 ? Math.min(1, Math.max(0, remaining / total)) : 0;
        const remainingLabel = formatRemaining(remaining);
        const stateLabel = paused
            ? `paused · ${remainingLabel} left`
            : (running ? 'backing up…' : `auto in ${remainingLabel}`);

        if (legacy) {
            const title = armed ? `${DEFAULT_TITLE} ${stateLabel}` : DEFAULT_TITLE;
            syncScheduleRingButton(btn, { armed, paused, progress, title, ariaLabel: title }, { variant: 'icon' });
            return;
        }

        const title = armed ? `Backup & transfer · ${stateLabel}` : 'Backup & transfer';
        const ariaLabel = armed ? `Backup and transfer · ${stateLabel}` : 'Backup and transfer';
        syncScheduleRingButton(btn, { armed, paused, progress, title, ariaLabel }, { variant: 'manager' });
    }
};
