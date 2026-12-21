// test/exportImportPanelCss.test.js
// The export panel stylesheet regressed once: `.backup-panel__group-title {`
// was never closed, so every rule after it (tiles, minis, schedule, parts)
// was swallowed and the panel rendered as an unstyled text list. This guards
// the group-title rule and the export history row styles.
// Run with: npm test
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const css = fs.readFileSync(path.join(ROOT, 'css/export-import-panel.css'), 'utf8');

describe('export panel css · group-title rule is closed', () => {
    it('closes .backup-panel__group-title before .backup-panel__tiles', () => {
        const titleIdx = css.indexOf('.backup-panel__group-title {');
        const tilesIdx = css.indexOf('.backup-panel__tiles {');
        assert.ok(titleIdx !== -1, 'missing .backup-panel__group-title rule');
        assert.ok(tilesIdx > titleIdx, 'missing .backup-panel__tiles rule');
        const between = css.slice(titleIdx, tilesIdx);
        assert.ok(between.includes('}'), 'the group-title rule must be closed before the tiles');
    });
});

describe('export panel css · icon-only tiles', () => {
    it('no longer styles a tile label span', () => {
        assert.doesNotMatch(css, /backup-panel__tile-label/, 'tile labels were removed');
    });
});

describe('export panel css · export history rows', () => {
    it('styles the history list and rows', () => {
        for (const sel of ['.backup-panel__history', '.backup-panel__history-row', '.backup-panel__history-label', '.backup-panel__history-last']) {
            assert.ok(css.includes(sel), `missing ${sel}`);
        }
    });
});
