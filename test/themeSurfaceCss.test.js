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
        assert.match(css, /\[data-magic-focus-shell\]\[data-card-surface\]:not\(\[data-card-surface="none"\]\)/);
    });

    it('lets one note opt out of the app-wide material', () => {
        assert.match(css, /\[data-card-surface="none"\]\s*\{\s*background-image:\s*none !important;/);
    });

    it('carries text tokens for opaque materials', () => {
        assert.match(css, /color:\s*var\(--card-surface-fg, var\(--card-fg, inherit\)\) !important/);
        assert.match(css, /color:\s*var\(--card-surface-muted, var\(--card-muted, inherit\)\) !important/);
    });
});

describe('theme surface css · material ambience', () => {
    // Ambience (animated star/glow layers) is the same contract as texture: the
    // material owns it. When it lived on the theme, borrowing e.g. Night Sky from
    // any other theme gave you the gradient but a perfectly still sky.
    it('animates the starry-sky layers from the night-sky material', () => {
        assert.match(css, /html\[data-desktop-surface="night-sky"\] #app-canvas::before/);
        assert.match(css, /html\[data-desktop-surface="night-sky"\] #app-canvas::after/);
        assert.match(css, /animation:\s*night-sky-twinkle-slow/);
        assert.match(css, /animation:\s*night-sky-twinkle-fast/);
    });

    it('animates the glow layers from the nebula material', () => {
        assert.match(css, /html\[data-desktop-surface="nebula"\] #app-canvas::before/);
        assert.match(css, /html\[data-desktop-surface="nebula"\] #app-canvas::after/);
        assert.match(css, /animation:\s*nebula-glow-slow/);
        assert.match(css, /animation:\s*nebula-glow-fast/);
    });

    it('keeps animated layers out of theme-keyed selectors', () => {
        assert.equal(
            /html\[data-app-theme="[^"]+"\][^{]*#app-canvas::(before|after)/.test(css),
            false,
            'an animated #app-canvas layer is still keyed on data-app-theme'
        );
    });

    it('bakes the matrix scanlines into the material image instead of a pseudo-element', () => {
        // Only one desktop material is active at a time, so a scanline ::after
        // would collide with the animated layers. A repeating gradient can't.
        assert.match(css, /html\[data-desktop-surface="matrix"\]\s*\{[^}]*--desktop-surface-image:[^}]*repeating-linear-gradient\(/);
        assert.equal(/html\[data-desktop-surface="matrix"\][^{]*::(before|after)/.test(css), false);
    });

    it('declares every ambience keyframe in the MOTION section', () => {
        const motion = themesCss.indexOf('MOTION — surface ambience');
        assert.ok(motion > 0, 'missing MOTION section header');
        for (const name of ['night-sky-twinkle-slow', 'night-sky-twinkle-fast', 'nebula-glow-slow', 'nebula-glow-fast']) {
            assert.ok(themesCss.indexOf(`@keyframes ${name}`) > motion, `${name} is declared outside the MOTION section`);
        }
    });

    it('freezes ambience for reduced motion and for the in-app toggle alike', () => {
        // Both gates must freeze without hiding: opacity falls back to the
        // material's static value so the texture still reads.
        assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*#app-canvas::before,\s*#app-canvas::after \{\s*animation: none !important;\s*opacity: var\(--desktop-surface-static-opacity/);
        assert.match(css, /html\[data-bg-animations="0"\] #app-canvas::before,\s*html\[data-bg-animations="0"\] #app-canvas::after \{\s*animation: none !important;\s*opacity: var\(--desktop-surface-static-opacity/);
    });
});

describe('theme surface css · cabinet garnish', () => {
    // The push-pin / LED dots on filed chips were keyed on the theme too, so a
    // material borrowed from another theme lost its garnish.
    it('keys every chip ornament on the drawer surface', () => {
        for (const material of SURFACE_MATERIALS.filter((m) => m.kinds.includes('drawer'))) {
            assert.match(
                css,
                new RegExp(`html\\[data-drawer-surface="${material.id}"\\] \\.file-cabinet-filed-chip::after`),
                `missing chip ornament for drawer material: ${material.id}`
            );
        }
    });

    it('leaves no theme-keyed chip ornament behind', () => {
        assert.equal(
            /html\[data-app-theme="[^"]+"\][^{]*\.file-cabinet-filed-chip::after/.test(css),
            false,
            'a chip ornament is still keyed on data-app-theme'
        );
    });
});

describe('theme surface css · folder materials', () => {
    it('are no longer locked away from fancy themes', () => {
        assert.equal(fileCabinetCss.includes('html:not([data-theme-skin="1"])'), false);
        assert.match(fileCabinetCss, /html:root\[data-file-cabinet-bg="striped"\]/);
    });

describe('theme surface css · per-desktop picture', () => {
    // js/desktopAppearance.js sets html[data-has-desktop-image="1"] for the active
    // desktop only. The picture has to beat the material, the gradient and the
    // zoom grid — css/board.css ships all three on #app-canvas.
    it('paints the picture over material, gradient and zoom grid alike', () => {
        assert.match(
            css,
            /html\[data-has-desktop-image="1"\] #app-canvas,[^{]*\{[^}]*background-image:\s*var\(--desktop-image\)/
        );
        assert.match(css, /html\[data-has-desktop-image="1"\] #app-canvas\.file-cabinet-bottom,/);
        assert.match(css, /html\[data-has-desktop-image="1"\]\[data-desktop-gradient="1"\] #app-canvas\.view-grid,/);
        assert.match(css, /html\[data-has-desktop-image="1"\] #workspace-main\.desktop-zoom-expanded #app-canvas\.view-grid/);
    });

    it('takes size and repeat from the fit variables', () => {
        assert.match(css, /background-size:\s*var\(--desktop-image-size,\s*cover\)/);
        assert.match(css, /background-repeat:\s*var\(--desktop-image-repeat,\s*no-repeat\)/);
    });

    it('wins by selector weight, not by !important', () => {
        const block = css.match(/html\[data-has-desktop-image="1"\][\s\S]*?\}/);
        assert.ok(block, 'missing the per-desktop picture rule');
        assert.equal(block[0].includes('!important'), false, 'surface swaps must stay overridable');
    });

    it('leaves the card layer alone', () => {
        assert.equal(/html\[data-has-desktop-image="1"\][^{]*\[data-card-surface/.test(css), false);
    });
});

});
