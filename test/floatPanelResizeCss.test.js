// test/floatPanelResizeCss.test.js
// The floating managers mount `.ff-resize-layer` from js/desktopFloatChrome.js and
// bind drag/resize from JS. The handles only work if the panel's stylesheet gives
// each edge/corner a hit area and a cursor — the Links manager shipped with the
// JS wiring but no CSS, so every corner silently did nothing. This asserts the
// full eight-direction block for each panel that calls mountFloatChrome({resizable:true}).
// Run with: npm test
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');

const PANELS = [
    { name: 'categories', file: 'css/categories-panel.css', selector: '.categories-panel' },
    { name: 'links', file: 'css/links-library.css', selector: '.links-panel' },
    { name: 'media library', file: 'css/media-library.css', selector: '.media-lib-panel' },
    { name: 'backup manager', file: 'css/export-import-panel.css', selector: '.backup-panel' },
    { name: 'sidebar undocked modules', file: 'css/shell-sidebar.css', selector: '.sidebar-module--undocked' }
];

const DIRECTIONS = [
    ['n', 'n-resize'],
    ['s', 's-resize'],
    ['e', 'e-resize'],
    ['w', 'w-resize'],
    ['nw', 'nw-resize'],
    ['ne', 'ne-resize'],
    ['sw', 'sw-resize'],
    ['se', 'se-resize']
];

function escapeRe(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function readCss(relPath) {
    return fs.readFileSync(path.join(ROOT, relPath), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
}

function hasRule(css, pattern) {
    return new RegExp(pattern, 's').test(css);
}

describe('float panel resize css · hit layers', () => {
    for (const panel of PANELS) {
        it(`${panel.name} panel mounts a pointer-transparent resize layer`, () => {
            const css = readCss(panel.file);
            const layerRule = `${escapeRe(panel.selector)}\\s+\\.ff-resize-layer\\s*\\{[^}]*pointer-events:\\s*none`;
            assert.ok(hasRule(css, layerRule), `${panel.file} is missing ${panel.selector} .ff-resize-layer`);
            const handleRule = `${escapeRe(panel.selector)}\\s+\\.ff-resize\\s*\\{[^}]*pointer-events:\\s*auto`;
            assert.ok(hasRule(css, handleRule), `${panel.file} is missing ${panel.selector} .ff-resize pointer-events`);
        });
    }
});

describe('float panel resize css · eight directions', () => {
    for (const panel of PANELS) {
        it(`${panel.name} panel declares every edge and corner cursor`, () => {
            const css = readCss(panel.file);
            for (const [dir, cursor] of DIRECTIONS) {
                const pattern = `${escapeRe(panel.selector)}\\s+\\.ff-resize-${dir}\\s*\\{[^}]*cursor:\\s*${cursor}`;
                assert.ok(
                    hasRule(css, pattern),
                    `${panel.file} is missing the ${panel.selector} .ff-resize-${dir} { cursor: ${cursor} } rule`
                );
            }
        });
    }
});
