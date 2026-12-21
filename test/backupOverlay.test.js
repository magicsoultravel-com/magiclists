// test/backupOverlay.test.js
// Guard for the "Backup & transfer" manager's pure model: the tile catalogue the
// panel renders/routes, and the status formatters that replaced the ten sidebar
// buttons' inline labels. No DOM here — the ring painter is covered by
// test/scheduleRingButton.test.js.
// Run with: npm test
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
    BACKUP_SECTIONS,
    BACKUP_EXPORT_HISTORY,
    formatBackupHistoryAt,
    formatCloudStatus,
    formatSchedulerStatus
} from '../js/exportImportOverlay.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const overlaySrc = fs.readFileSync(path.join(ROOT, 'js/exportImportOverlay.js'), 'utf8');
const scheduledSrc = fs.readFileSync(path.join(ROOT, 'js/scheduledBackup.js'), 'utf8');
const quickActionsSrc = fs.readFileSync(path.join(ROOT, 'js/noteQuickActions.js'), 'utf8');
const toolsManagerSrc = fs.readFileSync(path.join(ROOT, 'js/toolsManager.js'), 'utf8');

const EXPECTED_ACTIONS = [
    'cloud-open',
    'cloud-export',
    'cloud-import',
    'export-db',
    'export-all',
    'export-txt',
    'import-db',
    'import-all',
    'import-note'
];

function allActions() {
    return BACKUP_SECTIONS.flatMap((section) => section.actions || []);
}

describe('backup manager · action catalogue', () => {
    it('keeps every retired sidebar control as exactly one tile', () => {
        const ids = allActions().map((action) => action.id).sort();
        assert.deepEqual(ids, [...EXPECTED_ACTIONS].sort());
    });

    it('keeps action ids unique so the click router cannot double-fire', () => {
        const ids = allActions().map((action) => action.id);
        assert.equal(new Set(ids).size, ids.length);
    });

    it('gives every tile a short label, a hover hint and an icon name', () => {
        for (const action of allActions()) {
            assert.ok(action.label, `missing label for ${action.id}`);
            assert.ok(action.hint, `missing hint for ${action.id}`);
            assert.ok(action.icon, `missing icon for ${action.id}`);
            // The panel is an icon grid — long captions are the thing we removed.
            assert.ok(action.label.length <= 12, `${action.id} label is not terse: ${action.label}`);
            assert.ok(action.hint.length > action.label.length, `${action.id} hint must explain more than the label`);
        }
    });

    it('exposes cloud, export, schedule, import and history groups in that order', () => {
        assert.deepEqual(BACKUP_SECTIONS.map((s) => s.id), ['cloud', 'export', 'schedule', 'import', 'history']);
    });

    it('keeps one history row per export target with a last-export time', () => {
        assert.equal(BACKUP_EXPORT_HISTORY.length, 5);
        for (const entry of BACKUP_EXPORT_HISTORY) {
            assert.ok(entry.label, `missing label for ${entry.id}`);
            assert.ok(entry.hint, `missing hint for ${entry.id}`);
            assert.equal(typeof entry.readLastExportAt, 'function');
            // No export yet in a fresh storage -> "Never".
            assert.equal(formatBackupHistoryAt(entry), 'Never');
        }
    });

    it('gives the schedule its own group with no tile of its own', () => {
        const schedule = BACKUP_SECTIONS.find((section) => section.id === 'schedule');
        assert.equal(schedule.kind, 'schedule');
        assert.equal(schedule.actions, undefined);
    });

    it('renders each group state once (no duplicated header/footer echo)', () => {
        const stateHooks = BACKUP_SECTIONS
            .map((section) => section.status)
            .filter(Boolean)
            .sort();
        assert.deepEqual(stateHooks, ['cloud', 'scheduler']);
        assert.doesNotMatch(overlaySrc, /data-backup-summary/, 'header summary was removed');
        assert.doesNotMatch(indexHtml, /data-backup-footer/, 'footer chip row was removed');
    });
});

describe('backup manager · cloud status', () => {
    it('reads Not connected without a saved config', () => {
        assert.equal(formatCloudStatus(null), 'Not connected');
        assert.equal(formatCloudStatus({ configured: false }), 'Not connected');
    });

    it('names the provider when configured', () => {
        assert.equal(formatCloudStatus({ configured: true, connected: true, provider: 'mega' }), 'MEGA · connected');
        assert.equal(formatCloudStatus({ configured: true, connected: false, provider: 'local' }), 'Local folder · offline');
    });

    it('falls back to a generic provider label', () => {
        assert.equal(formatCloudStatus({ configured: true, connected: true, provider: 'dropbox' }), 'Cloud · connected');
    });
});

describe('backup manager · scheduler status', () => {
    it('reads Off while the timer is disarmed', () => {
        assert.equal(formatSchedulerStatus(null), 'Off');
        assert.equal(formatSchedulerStatus({ enabled: false, remainingMs: 0 }), 'Off');
    });

    it('counts down when armed', () => {
        assert.equal(formatSchedulerStatus({ enabled: true, remainingMs: 65_000 }), 'Next in 1m 05s');
    });

    it('shows the frozen remainder while paused', () => {
        assert.equal(formatSchedulerStatus({ enabled: true, paused: true, remainingMs: 3_600_000 }), 'Paused · 1h 00m left');
    });

    it('flags an in-flight export', () => {
        assert.equal(formatSchedulerStatus({ enabled: true, running: true, remainingMs: 1_000 }), 'Backing up…');
    });
});

describe('backup manager · DOM contract', () => {
    it('index.html ships the panel shell the module queries', () => {
        const hooks = [
            'id="backup-panel"',
            'data-backup-header',
            'data-backup-body',
            'data-backup-drag',
            'data-backup-close'
        ];
        for (const hook of hooks) {
            assert.ok(indexHtml.includes(hook), `index.html is missing ${hook}`);
        }
    });

    it('index.html loads the panel stylesheet', () => {
        assert.match(indexHtml, /css\/export-import-panel\.css/);
    });

    it('the schedule group renders its settings inline, not in a popover', () => {
        for (const hook of ['data-schedule-amount', 'data-schedule-unit', 'data-backup-parts', 'data-backup-schedule-action']) {
            assert.ok(overlaySrc.includes(hook), `panel is missing ${hook}`);
        }
        assert.match(overlaySrc, /renderCheckpointPartsHtml/, 'parts must render inside the panel');
        assert.match(overlaySrc, /ScheduledBackup\.start|scheduler\.start/, 'transport must call the scheduler directly');
    });

    it('the sidebar manager button carries the scheduled-backup ring', () => {
        // The ring module needs the icon wrapper, and the tray button needs the
        // class that positions the ring on top of the glyph.
        assert.match(toolsManagerSrc, /id="btn-backup-manager"|btn-backup-manager/);
        assert.match(toolsManagerSrc, /schedule-export-btn/);
        assert.match(toolsManagerSrc, /schedule-export-btn__icon/);
        assert.match(scheduledSrc, /btn-backup-manager/);
        assert.match(scheduledSrc, /syncScheduleRingButton/);
        assert.doesNotMatch(quickActionsSrc, /btn-backup-manager/, 'backup launcher moved out of Actions');
    });

    it('manager launcher buttons are plain click targets (no open-state pressed state)', () => {
        assert.doesNotMatch(toolsManagerSrc, /managerIsOpen/, 'the open-state probe was removed');
        assert.doesNotMatch(toolsManagerSrc, /classList\.add\('active'\)/, 'launcher buttons no longer get an active class');
        assert.doesNotMatch(toolsManagerSrc, /aria-pressed=\"true"/, 'launcher buttons no longer report pressed state');
    });
});
