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
