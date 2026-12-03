// test/themeSurfaceCss.test.js
// The CSS half of the surface contract. js/themeSurfaces.js decides *which*
// material id is active; css/themes.css owns the values and the consumers. If a
// material id loses its block (or the values creep back into a theme block) the
// picker would silently paint nothing — this is the guard for that.
// Run with: npm test
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const themesCss = fs.readFileSync(path.join(ROOT, 'css/themes.css'), 'utf8');
const fileCabinetCss = fs.readFileSync(path.join(ROOT, 'css/shell-filecabinet.css'), 'utf8');

const { SURFACE_MATERIALS } = await import('../js/themeSurfaces.js');

/** Strip comments so a commented-out selector cannot satisfy an assertion. */
const css = themesCss.replace(/\/\*[\s\S]*?\*\//g, '');

function hasBlock(selector) {
    return new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{`).test(css);
}

describe('theme surface css · material registry', () => {
    it('defines a desktop block for every material with a desktop surface', () => {
        for (const material of SURFACE_MATERIALS.filter((m) => m.kinds.includes('desktop'))) {
            assert.ok(hasBlock(`html[data-desktop-surface="${material.id}"]`), `missing desktop material: ${material.id}`);
        }
    });

    it('defines a card block for every material with a card surface', () => {
        for (const material of SURFACE_MATERIALS.filter((m) => m.kinds.includes('card'))) {
            assert.ok(hasBlock(`[data-card-surface="${material.id}"]`), `missing card material: ${material.id}`);
        }
    });

    it('defines a drawer block for every material with a drawer surface', () => {
        for (const material of SURFACE_MATERIALS.filter((m) => m.kinds.includes('drawer'))) {
            assert.ok(hasBlock(`html[data-drawer-surface="${material.id}"]`), `missing drawer material: ${material.id}`);
        }
    });

    it('never defines a card material for a kind the material does not have', () => {
        assert.equal(hasBlock('[data-card-surface="neon"]'), false, 'neon is desktop/drawer only');
    });
});

describe('theme surface css · decoupling', () => {
    it('keeps surface declarations out of the theme blocks', () => {
        // Everything surface-* now lives in the material registry; a theme block
        // that still sets them would paint its texture even when the user picked
        // "None", which is exactly the bug this refactor removed.
        const themeBlocks = css.match(/html\[data-app-theme="[^"]+"\]\s*\{[^}]*\}/g) || [];
        for (const block of themeBlocks) {
            assert.equal(/--desktop-surface-image\s*:/.test(block), false, `desktop surface baked into ${block.slice(0, 40)}`);
            assert.equal(/--card-surface-image\s*:/.test(block), false, `card surface baked into ${block.slice(0, 40)}`);
            assert.equal(/--file-cabinet-(chip-)?surface-image\s*:/.test(block), false, `drawer surface baked into ${block.slice(0, 40)}`);
        }
    });

    it('still lets a theme own its chrome texture', () => {
        // Chrome is deliberately NOT decoupled — it belongs to the palette.
        assert.match(css, /html\[data-app-theme="wood"\]\s*\{[^}]*--chrome-surface-image\s*:/);
    });

    it('gates the consumers on the surface attributes, not on data-theme-skin', () => {
        assert.match(css, /html\[data-has-desktop-surface="1"\][^{]*\{\s*background-image:\s*var\(--desktop-surface-image/);
        assert.match(css, /html\[data-has-card-surface="1"\][^{]*\{\s*background-image:\s*var\(--card-surface-image/);
        assert.match(css, /html\[data-has-drawer-surface="1"\] \.file-cabinet\s*\{\s*background-image:\s*var\(--file-cabinet-surface-image/);
    });

    it('paints a per-note override straight from the card element', () => {
        assert.match(css, /\.mini-card\[data-card-surface\]:not\(\[data-card-surface="none"\]\)/);
        assert.match(css, /#editor-overlay \.editor-note-shell\[data-card-surface\]:not\(\[data-card-surface="none"\]\)/);
    });

    it('lets one note opt out of the app-wide material', () => {
        assert.match(css, /\[data-card-surface="none"\]\s*\{\s*background-image:\s*none !important;/);
    });

    it('carries text tokens for opaque materials', () => {
        assert.match(css, /color:\s*var\(--card-surface-fg, var\(--card-fg, inherit\)\) !important/);
        assert.match(css, /color:\s*var\(--card-surface-muted, var\(--card-muted, inherit\)\) !important/);
    });
});

describe('theme surface css · folder materials', () => {
    it('are no longer locked away from fancy themes', () => {
        assert.equal(fileCabinetCss.includes('html:not([data-theme-skin="1"])'), false);
        assert.match(fileCabinetCss, /html:root\[data-file-cabinet-bg="striped"\]/);
    });
});
