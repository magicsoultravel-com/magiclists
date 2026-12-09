// test/displayOptionsSurfaces.test.js
// Display Options gained three surface pickers (desktop / note / cabinet) and
// lost the "fancy theme locks the drawer background to None" rule. Both halves
// are easy to regress silently, so they are pinned here.
// Run with: npm test
import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();

function installEnv() {
    store.clear();
    globalThis.localStorage = {
        getItem: (key) => (store.has(key) ? store.get(key) : null),
        setItem: (key, value) => { store.set(key, String(value)); },
        removeItem: (key) => { store.delete(key); },
        clear: () => { store.clear(); }
    };
    globalThis.window = globalThis;
    globalThis.document = {
        documentElement: {
            dataset: {},
            style: { setProperty() {}, removeProperty() {} }
        },
        body: {
            classList: { add() {}, remove() {}, contains() { return false; } },
            dataset: {},
            appendChild() {}
        },
        head: { appendChild() {}, querySelector: () => null },
        querySelector: () => null,
        querySelectorAll: () => [],
        getElementById: () => null,
        createElement: () => ({
            dataset: {},
            style: {},
            classList: { add() {}, remove() {} },
            setAttribute() {},
            appendChild() {}
        }),
        addEventListener() {}
    };
    globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
    globalThis.CustomEvent = class CustomEvent {
        constructor(type, init = {}) {
            this.type = type;
            this.detail = init.detail;
        }
    };
    globalThis.window.dispatchEvent = () => true;
    globalThis.window.addEventListener = () => {};
}

installEnv();

const { DisplayOptions, applyDisplayOptions, readDisplayOptions } = await import('../js/displayOptions.js');
const { DesktopManager } = await import('../js/desktopManager.js');

/** The <select> tag for one surface kind, from the rendered modal markup. */
function surfaceSelectTag(html, kind) {
    const match = html.match(new RegExp(`<select[^>]*id="display-opt-${kind}-surface"[^>]*>[\\s\\S]*?</select>`));
    assert.ok(match, `missing ${kind} surface picker`);
    return match[0];
}

describe('display options · surface pickers', () => {
    beforeEach(installEnv);

    it('renders one picker per surface kind', () => {
        const html = DisplayOptions.buildModalHtml();
        for (const kind of ['desktop', 'card', 'drawer']) {
            const tag = surfaceSelectTag(html, kind);
            assert.match(tag, /class="file-cabinet-bg-select display-options-surface-select"/);
            assert.match(tag, /data-surface-kind="(desktop|card|drawer)"/);
        }
    });

    it('offers theme default, none and the materials for that kind', () => {
        const html = DisplayOptions.buildModalHtml();

        const card = surfaceSelectTag(html, 'card');
        assert.match(card, /<option value="theme" selected>Theme default<\/option>/);
        assert.match(card, /<option value="none">None<\/option>/);
        assert.match(card, /<option value="wood">Wooden desk<\/option>/);
        assert.equal(card.includes('value="neon"'), false, 'neon has no card material');

        const drawer = surfaceSelectTag(html, 'drawer');
        assert.ok(drawer.includes('value="neon"'), 'the drawer does have a neon texture');
    });

    it('shows the theme default when nothing has been picked', () => {
        const html = DisplayOptions.buildModalHtml();
        assert.match(surfaceSelectTag(html, 'desktop'), /value="theme" selected/);
        assert.match(surfaceSelectTag(html, 'drawer'), /value="theme" selected/);
    });

    it('shows a stored pick as the selected option', () => {
        store.set('matrix_theme_surfaces', JSON.stringify({ desktop: 'wood', card: 'parchment', drawer: 'slate' }));
        const html = DisplayOptions.buildModalHtml();
        assert.match(surfaceSelectTag(html, 'desktop'), /value="wood" selected/);
        assert.match(surfaceSelectTag(html, 'card'), /value="parchment" selected/);
        assert.match(surfaceSelectTag(html, 'drawer'), /value="slate" selected/);
    });
});

describe('display options · background animations toggle', () => {
    beforeEach(installEnv);

    it('defaults to on and writes data-bg-animations="1"', () => {
        const root = document.documentElement;
        root.dataset = {};
        assert.equal(readDisplayOptions().backgroundAnimations, true);
        applyDisplayOptions(readDisplayOptions());
        assert.equal(root.dataset.bgAnimations, '1');
    });

    it('renders the toggle checked by default and unchecked once switched off', () => {
        DisplayOptions.options = readDisplayOptions();
        assert.match(DisplayOptions.buildModalHtml(), /id="display-opt-bg-animations" checked/);

        store.set('matrix_display_options', JSON.stringify({ backgroundAnimations: false }));
        const stored = readDisplayOptions();
        assert.equal(stored.backgroundAnimations, false);
        DisplayOptions.options = stored;
        assert.equal(/id="display-opt-bg-animations" checked/.test(DisplayOptions.buildModalHtml()), false);
    });

    it('freezes ambience through the root attribute when turned off', () => {
        const root = document.documentElement;
        root.dataset = {};
        applyDisplayOptions({ ...readDisplayOptions(), backgroundAnimations: false });
        assert.equal(root.dataset.bgAnimations, '0');
    });
});

describe('display options · drawer background no longer locked by fancy themes', () => {
    beforeEach(installEnv);

    it('paints the chosen folder material under a fancy skin', () => {
        const root = document.documentElement;
        root.dataset = { themeSkin: '1' };
        applyDisplayOptions({ ...readDisplayOptions(), fileCabinetBg: 'striped' });
        assert.equal(root.dataset.fileCabinetBg, 'striped', 'the skin no longer forces None');
    });

    it('keeps the drawer select enabled and labelled neutrally', () => {
        const root = document.documentElement;
        root.dataset = { themeSkin: '1' };
        const html = DisplayOptions.buildModalHtml();
        const match = html.match(/<select[^>]*id="display-opt-fc-bg"[^>]*>/);
        assert.ok(match, 'drawer background select is rendered');
        assert.equal(match[0].includes('disabled'), false, 'no runtime lock');
        assert.equal(html.includes('Locked to None while a fancy theme is active.'), false);
    });
});
describe('display options · desktop tiles carry the per-desktop background tray', () => {
    beforeEach(installEnv);

    it('gives every tile a background button beside the colour button', () => {
        const html = DisplayOptions.desktopsTilesHtml();

        assert.equal((html.match(/data-desktop-style="/g) || []).length, 9, 'one per desktop slot');
        assert.equal((html.match(/data-desktop-color="/g) || []).length, 9);
        assert.match(html, /class="display-opt-desktop-style-btn" data-desktop-style="1"[^>]*aria-haspopup="dialog"/);
        assert.equal(html.includes('data-desktop-appearance-slot'), false, 'the single inline block is gone');
        assert.equal(html.includes('display-opt-desktop-appearance'), false);
    });

    it('accents the button of a desktop that has its own background', () => {
        DesktopManager.setDesktopAppearance(2, { color: '#123456' });
        const html = DisplayOptions.desktopsTilesHtml();

        assert.match(html, /class="display-opt-desktop-style-btn is-customized" data-desktop-style="2"/);
        assert.match(html, /data-desktop-style="2"[^>]*title="Desktop 2 background — customized"/);
        assert.match(html, /class="display-opt-desktop-style-btn" data-desktop-style="1"/, 'untouched tiles stay plain');
    });
});

