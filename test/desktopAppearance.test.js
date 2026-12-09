// test/desktopAppearance.test.js
// Per-desktop backgrounds let one desktop override the app-wide desktop material
// with its own material, colour or media-library picture. The two rules that are
// easy to break silently are pinned here: an unset desktop must keep inheriting
// the app default, and the precedence must stay image > colour > material.
// Run with: npm test
import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
let events = [];

/** Minimal CSSStyleDeclaration: remembers what the code sets. */
function makeStyle() {
    const props = new Map();
    return {
        props,
        setProperty(key, value) { props.set(key, String(value)); },
        removeProperty(key) { props.delete(key); },
        getPropertyValue(key) { return props.get(key) || ''; }
    };
}

function installEnv() {
    store.clear();
    events = [];
    globalThis.localStorage = {
        getItem: (key) => (store.has(key) ? store.get(key) : null),
        setItem: (key, value) => { store.set(key, String(value)); },
        removeItem: (key) => { store.delete(key); },
        clear: () => { store.clear(); }
    };
    globalThis.window = globalThis;
    globalThis.document = {
        documentElement: { dataset: {}, style: makeStyle() },
        body: { style: makeStyle(), classList: { add() {}, remove() {}, contains() { return false; } } },
        documentElementStyle: null,
        querySelector: () => null,
        querySelectorAll: () => [],
        getElementById: () => null,
        addEventListener() {}
    };
    globalThis.CustomEvent = class CustomEvent {
        constructor(type, init = {}) {
            this.type = type;
            this.detail = init.detail;
        }
    };
    globalThis.window.dispatchEvent = (event) => { events.push(event); return true; };
    globalThis.window.addEventListener = () => {};
    globalThis.window.removeEventListener = () => {};
}

installEnv();

const { DesktopManager, normalizeDesktopAppearance, DESKTOP_IMAGE_FITS } = await import('../js/desktopManager.js');
const { resolveDesktopAppearance, repaint, DESKTOP_IMAGE_FIT_CSS } = await import('../js/desktopAppearance.js');
const { writeSurfacePrefs } = await import('../js/themeSurfaces.js');
const { THEME_DEFAULT_COLOR } = await import('../js/colorPicker.js');
const { desktopAppearanceMenuHtml } = await import('../js/desktopAppearanceMenu.js');
const { surfaceOptions } = await import('../js/themeSurfaces.js');

/** The manager keeps its state in memory, so every test starts from "inherit". */
function clearAllAppearances() {
    for (let id = 1; id <= 9; id += 1) DesktopManager.clearDesktopAppearance(id);
    DesktopManager.setActiveDesktop(1);
    events = [];
}

function storedConfig() {
    return JSON.parse(store.get('magicnotes_desktops_config') || '{}');
}

describe('desktop appearance · normalization', () => {
    beforeEach(() => { installEnv(); clearAllAppearances(); });

    it('treats "nothing set" as no override at all', () => {
        assert.equal(normalizeDesktopAppearance(null), null);
        assert.equal(normalizeDesktopAppearance(undefined), null);
        assert.equal(normalizeDesktopAppearance({}), null);
        assert.equal(normalizeDesktopAppearance({ surface: '', color: '', imageId: '   ' }), null);
    });

    it('keeps a colour, a desktop material and an image id', () => {
        assert.deepEqual(normalizeDesktopAppearance({ color: '#AABBCC' }), {
            surface: null, color: '#aabbcc', imageId: null, imageFit: 'fill'
        });
        assert.equal(normalizeDesktopAppearance({ surface: 'neon' }).surface, 'neon');
        assert.equal(normalizeDesktopAppearance({ imageId: ' media_1 ' }).imageId, 'media_1');
    });

    it('rejects a material that has no desktop variant', () => {
        /* 'wood' is fine, a made-up id is not — it must not survive as garbage. */
        assert.equal(normalizeDesktopAppearance({ surface: 'not-a-material' }), null);
        assert.equal(normalizeDesktopAppearance({ surface: 'theme' }).surface, 'theme');
    });

    it('falls back to fill for an unknown fit', () => {
        assert.deepEqual(DESKTOP_IMAGE_FITS, ['fill', 'fit', 'stretch', 'tile']);
        assert.equal(normalizeDesktopAppearance({ imageId: 'media_1', imageFit: 'bogus' }).imageFit, 'fill');
        assert.equal(normalizeDesktopAppearance({ imageId: 'media_1', imageFit: 'stretch' }).imageFit, 'stretch');
    });

    it('migrates the old cover / contain / repeat vocabulary', () => {
        /* Saves made while only three fits existed must keep their look instead of
           snapping back to Fill. */
        assert.equal(normalizeDesktopAppearance({ imageId: 'media_1', imageFit: 'cover' }).imageFit, 'fill');
        assert.equal(normalizeDesktopAppearance({ imageId: 'media_1', imageFit: 'contain' }).imageFit, 'fit');
        assert.equal(normalizeDesktopAppearance({ imageId: 'media_1', imageFit: 'repeat' }).imageFit, 'tile');
    });
});

describe('desktop appearance · manager storage', () => {
    beforeEach(() => { installEnv(); clearAllAppearances(); });

    it('stores the override in the existing desktop config key', () => {
        DesktopManager.setDesktopAppearance(2, { color: '#123456' });

        const config = storedConfig();
        assert.equal(config.appearances.length, 9, 'parallel to colors: one slot per desktop');
        assert.equal(config.appearances[0], null, 'desktop 1 keeps inheriting');
        assert.equal(config.appearances[1].color, '#123456');
        /* No new storage key, so an existing backup/restore keeps working. */
        assert.equal(store.has('magicnotes_desktop_appearance'), false);
    });

    it('merges patches instead of replacing the record', () => {
        DesktopManager.setDesktopAppearance(4, { surface: 'slate' });
        DesktopManager.setDesktopAppearance(4, { color: '#00ff00' });
        assert.deepEqual(DesktopManager.getDesktopAppearance(4), {
            surface: 'slate', color: '#00ff00', imageId: null, imageFit: 'fill'
        });
    });

    it('clears a desktop back to the app default', () => {
        DesktopManager.setDesktopAppearance(5, { imageId: 'media_9' });
        assert.equal(DesktopManager.hasDesktopAppearances(), true);

        DesktopManager.clearDesktopAppearance(5);

        assert.equal(DesktopManager.getDesktopAppearance(5), null);
        assert.equal(DesktopManager.hasDesktopAppearances(), false);
        assert.equal(storedConfig().appearances[4], null);
    });

    it('announces every change so the canvas can repaint', () => {
        DesktopManager.setDesktopAppearance(3, { surface: 'wood' });
        const changed = events.filter((e) => e.type === 'desktop:appearance_changed').pop();
        assert.equal(changed.detail.desktopId, 3);
        assert.equal(changed.detail.appearance.surface, 'wood');

        DesktopManager.resetAppearances();
        const reset = events.filter((e) => e.type === 'desktop:appearance_changed').pop();
        assert.equal(reset.detail.reset, true);
        assert.equal(DesktopManager.hasDesktopAppearances(), false);
    });

    it('resets overrides together with the other desktop defaults', () => {
        DesktopManager.setDesktopAppearance(2, { color: '#abcdef' });
        DesktopManager.resetDesktopsToDefaults([]);
        assert.equal(DesktopManager.hasDesktopAppearances(), false);
        assert.ok(events.some((e) => e.type === 'desktop:appearance_changed' && e.detail.reset));
    });
});

describe('desktop appearance · resolution', () => {
    beforeEach(() => {
        installEnv();
        clearAllAppearances();
        writeSurfacePrefs({ desktop: 'wood', card: 'theme', drawer: 'theme' });
        events = [];
    });

    it('inherits the app-wide material when the desktop has no override', () => {
        assert.deepEqual(resolveDesktopAppearance(2, null), {
            surface: 'wood', color: null, imageId: null, imageFit: 'fill', inherited: true
        });
    });

    it('reads the stored override when no record is passed in', () => {
        DesktopManager.setDesktopAppearance(2, { surface: 'slate' });
        assert.equal(resolveDesktopAppearance(2).surface, 'slate');
        assert.equal(resolveDesktopAppearance(3).surface, 'wood');
    });

    it('lets an image swallow the material', () => {
        assert.equal(resolveDesktopAppearance(2, { surface: 'slate', imageId: 'media_1' }).surface, 'none');
    });

    it('keeps a colour alongside the inherited material', () => {
        const resolved = resolveDesktopAppearance(2, { color: '#ff0000' });
        assert.equal(resolved.surface, 'wood');
        assert.equal(resolved.color, '#ff0000');
        assert.equal(resolved.inherited, false);
    });

    it('resolves `theme` to the active theme material', () => {
        document.documentElement.dataset.appTheme = 'wood';
        assert.equal(resolveDesktopAppearance(2, { surface: 'theme' }).surface, 'wood');
        document.documentElement.dataset.appTheme = 'dark';
        assert.equal(resolveDesktopAppearance(2, { surface: 'theme' }).surface, 'none');
    });
});

describe('desktop appearance · painting', () => {
    beforeEach(() => {
        installEnv();
        clearAllAppearances();
        writeSurfacePrefs({ desktop: 'wood', card: 'theme', drawer: 'theme' });
        events = [];
    });

    it('paints the override and puts the app default back on the next desktop', () => {
        const root = document.documentElement;

        DesktopManager.setDesktopAppearance(1, { surface: 'slate', color: '#101010' });
        repaint();
        assert.equal(root.dataset.desktopSurface, 'slate');
        assert.equal(root.style.props.get('--desktop-bg'), '#101010');

        DesktopManager.setActiveDesktop(2);
        repaint();
        assert.equal(root.dataset.desktopSurface, 'wood');
        assert.equal(root.style.props.get('--desktop-bg'), THEME_DEFAULT_COLOR);
        DesktopManager.setActiveDesktop(1);
    });

    it('drops a stale image layer', () => {
        const root = document.documentElement;
        root.dataset.hasDesktopImage = '1';
        root.style.setProperty('--desktop-image', 'url("blob:gone")');

        repaint();

        assert.equal(root.dataset.hasDesktopImage, undefined);
        assert.equal(root.style.props.has('--desktop-image'), false);
        assert.equal(root.style.props.has('--desktop-image-size'), false);
    });

    it('maps every fit to its standard background-size / repeat pair', () => {
        assert.deepEqual(DESKTOP_IMAGE_FIT_CSS, {
            fill: { size: 'cover', repeat: 'no-repeat' },
            fit: { size: 'contain', repeat: 'no-repeat' },
            stretch: { size: '100% 100%', repeat: 'no-repeat' },
            tile: { size: 'auto', repeat: 'repeat' }
        });
        /* Same order the tray renders, so a new fit cannot be half added. */
        assert.deepEqual(Object.keys(DESKTOP_IMAGE_FIT_CSS), DESKTOP_IMAGE_FITS);
    });
});

describe('desktop appearance · per-tile tray', () => {
    beforeEach(() => {
        installEnv();
        clearAllAppearances();
        writeSurfacePrefs({ desktop: 'wood', card: 'theme', drawer: 'theme' });
    });

    it('leads with the app default and lists every material for that desktop', () => {
        const html = desktopAppearanceMenuHtml(2);

        assert.match(html, /Desktop 2 · background/, 'the tray names the desktop it edits');
        /* Nothing stored: "App default" is the checked row and shows what it inherits. */
        assert.match(html, /is-selected"\s+role="menuitemradio"\s+aria-checked="true"\s+data-appearance-inherit/);
        assert.match(html, /App default<\/span>\s+<span class="display-options-row-hint">Wooden desk<\/span>/);
        const materials = html.match(/data-appearance-surface="/g) || [];
        assert.equal(materials.length, surfaceOptions('desktop').length);
        assert.equal(html.includes('data-appearance-fit'), false, 'no fit chips without a picture');
        assert.equal(html.includes('data-appearance-color-clear'), false, 'no colour reset while inheriting');
        assert.equal(html.includes('data-appearance-image-clear'), false, 'no picture to remove');
    });

    it('checks the stored material and nothing else', () => {
        DesktopManager.setDesktopAppearance(3, { surface: 'slate' });
        const html = desktopAppearanceMenuHtml(3);

        assert.match(html, /is-selected"\s+role="menuitemradio"\s+aria-checked="true"\s+data-appearance-surface="slate"/);
        assert.equal((html.match(/is-selected/g) || []).length, 1, 'one checked row per dimension');
        assert.equal(/data-appearance-inherit/.test(html), true, 'the way back stays in the list');
    });

    it('shows a stored colour with a way back to the theme colour', () => {
        DesktopManager.setDesktopAppearance(1, { color: '#123456' });
        const html = desktopAppearanceMenuHtml(1);

        assert.match(html, /--tile:#123456/, 'the row shows the picked colour');
        assert.match(html, /data-appearance-color-clear/);
    });

    it('marks the picture, its fit, and disables the materials it outranks', () => {
        DesktopManager.setDesktopAppearance(1, { imageId: 'media_1', imageFit: 'fit' });
        const html = desktopAppearanceMenuHtml(1);

        /* image > colour > material: the picture wins, but silently dropping a
           stored material behind the user's back would not be obvious. */
        assert.match(html, /data-appearance-surface="[a-z]+"\s+disabled>/);
        assert.equal((html.match(/is-selected/g) || []).length, 0, 'no material reads as active');
        assert.match(html, /data-appearance-image-clear/, 'a picture can be removed');
        assert.equal((html.match(/data-appearance-fit="/g) || []).length, 4, 'Fill / Fit / Stretch / Tile');
        assert.match(html, /data-appearance-fit="fit"\s+aria-pressed="true"/);
        assert.match(html, /Picture<\/span>\s+<span class="display-options-row-hint">Fit<\/span>/);
    });
});
