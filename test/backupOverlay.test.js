// test/backupOverlay.test.js
// Guard for the "Backup & transfer" manager's pure model: the action list the
// panel renders/routes, and the status formatters that replaced the ten sidebar
// buttons' inline labels. No DOM here — the panel itself is smoke-tested by
// test/noteQuickActionsBind.test.js.
// Run with: npm test
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
    BACKUP_SECTIONS,
    buildBackupSummary,
    formatCloudStatus,
    formatSchedulerStatus
} from '../js/exportImportOverlay.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

const EXPECTED_ACTIONS = [
    'cloud-open',
    'cloud-export',
    'cloud-import',
    'export-db',
    'export-all',
    'export-txt',
    'schedule',
    'import-db',
    'import-all',
    'import-note'
];

function allActions() {
    return BACKUP_SECTIONS.flatMap((section) => section.actions);
}

describe('backup manager · action catalogue', () => {
    it('groups every retired sidebar control exactly once', () => {
        const ids = allActions().map((action) => action.id).sort();
        assert.deepEqual(ids, [...EXPECTED_ACTIONS].sort());
    });

    it('keeps action ids unique so the click router cannot double-fire', () => {
        const ids = allActions().map((action) => action.id);
        assert.equal(new Set(ids).size, ids.length);
    });

    it('gives every action a label, hint and icon name', () => {
        for (const action of allActions()) {
            assert.ok(action.label, `missing label for ${action.id}`);
            assert.ok(action.hint, `missing hint for ${action.id}`);
            assert.ok(action.icon, `missing icon for ${action.id}`);
        }
    });

    it('exposes cloud, export and import sections in that order', () => {
        assert.deepEqual(BACKUP_SECTIONS.map((s) => s.id), ['cloud', 'export', 'import']);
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

describe('backup manager · header summary', () => {
    it('joins both halves', () => {
        assert.equal(
            buildBackupSummary({
                cloud: { configured: true, connected: true, provider: 'mega' },
                scheduler: { enabled: true, remainingMs: 30_000 }
            }),
            'MEGA · connected · Next in 30s'
        );
    });

    it('degrades to a readable empty state', () => {
        assert.equal(buildBackupSummary(), 'Not connected · Off');
    });
});


describe('backup manager · DOM contract', () => {
    it('index.html ships the panel shell the module queries', () => {
        const hooks = [
            'id="backup-panel"',
            'data-backup-header',
            'data-backup-body',
            'data-backup-footer',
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
});
