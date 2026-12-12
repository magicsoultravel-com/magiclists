// test/themeSurfaces.test.js
// js/themeSurfaces.js is the single writer of data-{desktop,card,drawer}-surface.
// The CSS side of the contract (material values + consumers) lives in
// test/themeSurfaceCss.test.js; this file covers resolution, storage and DOM
// application — the parts a fancy theme preset depends on.
// Run with: npm test
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
const listeners = [];

function installEnv() {
    store.clear();
    listeners.length = 0;
    globalThis.localStorage = {
        getItem: (key) => (store.has(key) ? store.get(key) : null),
        setItem: (key, value) => { store.set(key, String(value)); },
        removeItem: (key) => { store.delete(key); },
        clear: () => { store.clear(); }
    };
    globalThis.CustomEvent = class CustomEvent {
        constructor(type, init = {}) {
            this.type = type;
            this.detail = init.detail;
        }
    };
    globalThis.window = {
        dispatchEvent: (event) => {
            listeners.push(event);
            return true;
        }
    };
    const styleProps = new Map();
    globalThis.document = {
        documentElement: {
            dataset: {},
            style: {
                setProperty: (key, value) => styleProps.set(key, value),
                removeProperty: (key) => styleProps.delete(key),
                getPropertyValue: (key) => styleProps.get(key) || ''
            }
        }
    };
}

installEnv();

const surfaces = await import('../js/themeSurfaces.js');
const {
    SURFACE_CHANGED_EVENT,
    SURFACE_MATERIALS,
    SURFACE_NONE,
    SURFACE_THEME,
    applyStoredSurfaces,
    applyThemeSurfacePreset,
    getSurfaceMaterial,
    isSurfaceMaterial,
    normalizeCardSurface,
    normalizeSurfaceValue,
    readSurfacePrefs,
    resolveCardSurface,
    resolveSurface,
    setSurface,
    surfaceOptions,
    writeSurfacePrefs
} = surfaces;

const root = () => document.documentElement;

function setTheme(id) {
    root().dataset.appTheme = id;
}

function storedPrefs() {
    return JSON.parse(store.get('matrix_theme_surfaces') || '{}');
}

describe('theme surfaces · resolution', () => {
    it('resolves "theme" to the material of the active theme', () => {
        assert.equal(resolveSurface('desktop', SURFACE_THEME, 'wood'), 'wood');
        assert.equal(resolveSurface('card', SURFACE_THEME, 'corkboard'), 'corkboard');
        assert.equal(resolveSurface('drawer', SURFACE_THEME, 'nebula'), 'nebula');
    });

    it('resolves "theme" to none for themes without that material', () => {
        // A regular theme never had a surface.
        assert.equal(resolveSurface('desktop', SURFACE_THEME, 'dark'), SURFACE_NONE);
        // `neon` has a desktop + drawer texture but no card texture.
        assert.equal(resolveSurface('card', SURFACE_THEME, 'neon'), SURFACE_NONE);
        assert.equal(resolveSurface('drawer', SURFACE_THEME, 'neon'), 'neon');
        // Monochrome is effect-only: no surfaces at all.
        assert.equal(resolveSurface('desktop', SURFACE_THEME, 'monochrome'), SURFACE_NONE);
        // Matrix keeps its scanlines, now as an ordinary desktop material.
        assert.equal(resolveSurface('desktop', SURFACE_THEME, 'matrix'), 'matrix');
    });

    it('keeps explicit ids and drops ones the surface kind does not have', () => {
        assert.equal(resolveSurface('desktop', 'parchment', 'dark'), 'parchment');
        assert.equal(resolveSurface('desktop', SURFACE_NONE, 'wood'), SURFACE_NONE);
        // neon has no card material, so the stored value falls back to the theme.
        assert.equal(normalizeSurfaceValue('card', 'neon'), SURFACE_THEME);
        assert.equal(resolveSurface('card', 'neon', 'dark'), SURFACE_NONE);
        assert.equal(normalizeSurfaceValue('desktop', 'not-real'), SURFACE_THEME);
    });

    it('treats every fancy theme id as a material for the kinds it shipped', () => {
        const wood = SURFACE_MATERIALS.find((m) => m.id === 'wood');
        assert.deepEqual(wood.kinds, ['desktop', 'card', 'drawer']);
        assert.equal(isSurfaceMaterial('card', 'neon'), false);
        assert.equal(isSurfaceMaterial('drawer', 'neon'), true);
    });
});

describe('theme surfaces · storage', () => {
    beforeEach(installEnv);

    it('defaults every kind to "theme" when nothing is stored', () => {
        assert.deepEqual(readSurfacePrefs(), { desktop: 'theme', card: 'theme', drawer: 'theme' });
    });

    it('persists a pick and normalizes garbage on read', () => {
        setSurface('desktop', 'wood', { silent: true });
        assert.deepEqual(storedPrefs(), { desktop: 'wood', card: 'theme', drawer: 'theme' });

        store.set('matrix_theme_surfaces', JSON.stringify({ desktop: 'nope', card: 'corkboard' }));
        assert.deepEqual(readSurfacePrefs(), { desktop: 'theme', card: 'corkboard', drawer: 'theme' });
    });

    it('writeSurfacePrefs normalizes every kind at once', () => {
        const stored = writeSurfacePrefs({ desktop: 'wood', card: 'neon', drawer: 'stone' });
        assert.deepEqual(stored, { desktop: 'wood', card: 'theme', drawer: 'theme' });
    });

    it('stays usable when storage throws', () => {
        const original = globalThis.localStorage.setItem;
        globalThis.localStorage.setItem = () => { throw new Error('quota'); };
        assert.doesNotThrow(() => setSurface('card', 'wood', { silent: true }));
        globalThis.localStorage.setItem = original;
    });
});

describe('theme surfaces · DOM contract', () => {
    beforeEach(() => {
        installEnv();
        root().dataset = {};
    });

    it('paints a fancy theme through its own material id', () => {
        setTheme('wood');
        writeSurfacePrefs({});
        const resolved = applyStoredSurfaces();

        assert.deepEqual(resolved, { desktop: 'wood', card: 'wood', drawer: 'wood' });
        assert.equal(root().dataset.desktopSurface, 'wood');
        assert.equal(root().dataset.cardSurface, 'wood');
        assert.equal(root().dataset.drawerSurface, 'wood');
        assert.equal(root().dataset.hasDesktopSurface, '1');
        assert.equal(root().dataset.hasCardSurface, '1');
        assert.equal(root().dataset.hasDrawerSurface, '1');
    });

    it('leaves a regular theme flat until a material is picked', () => {
        setTheme('dark');
        writeSurfacePrefs({});
        applyStoredSurfaces();

        assert.equal(root().dataset.desktopSurface, undefined);
        assert.equal(root().dataset.hasDesktopSurface, undefined);
        assert.equal(root().dataset.hasCardSurface, undefined);

        setSurface('card', 'parchment', { silent: true });
        assert.equal(root().dataset.cardSurface, 'parchment');
        assert.equal(root().dataset.hasCardSurface, '1');
        assert.equal(root().dataset.hasDesktopSurface, undefined, 'desktop stays untouched');
    });

    it('removes the attributes for "none"', () => {
        setTheme('wood');
        writeSurfacePrefs({ desktop: 'none', card: 'none', drawer: 'none' });
        applyStoredSurfaces();

        assert.equal(root().dataset.desktopSurface, undefined);
        assert.equal(root().dataset.hasDesktopSurface, undefined);
        assert.equal(root().dataset.hasCardSurface, undefined);
        assert.equal(root().dataset.hasDrawerSurface, undefined);
    });

    it('ships text tokens only for the opaque card material', () => {
        setTheme('dark');
        setSurface('card', 'spaceship', { silent: true });
        assert.equal(root().style.getPropertyValue('--card-surface-fg'), '#d0dae8');
        assert.equal(root().style.getPropertyValue('--card-surface-muted'), '#7a8898');

        setSurface('card', 'wood', { silent: true });
        assert.equal(root().style.getPropertyValue('--card-surface-fg'), '');
        assert.equal(root().style.getPropertyValue('--card-surface-muted'), '');
    });

    it('resets to the theme preset on a theme switch', () => {
        setTheme('dark');
        setSurface('desktop', 'corkboard', { silent: true });
        setSurface('card', 'corkboard', { silent: true });

        const resolved = applyThemeSurfacePreset('library', { silent: true });
        assert.deepEqual(storedPrefs(), { desktop: 'theme', card: 'theme', drawer: 'theme' });
        assert.deepEqual(resolved, { desktop: 'library', card: 'library', drawer: 'library' });
        assert.equal(root().dataset.desktopSurface, 'library');
    });

    it('announces changes so open pickers can re-sync', () => {
        setTheme('dark');
        listeners.length = 0;
        setSurface('drawer', 'slate');
        const event = listeners.find((e) => e.type === SURFACE_CHANGED_EVENT);
        assert.ok(event, 'a change event is dispatched');
        assert.equal(event.detail.prefs.drawer, 'slate');
        assert.equal(event.detail.resolved.drawer, 'slate');
    });

    it('offers theme/none before the materials of that kind', () => {
        const cardOptions = surfaceOptions('card').map((o) => o.id);
        assert.equal(cardOptions[0], SURFACE_THEME);
        assert.equal(cardOptions[1], SURFACE_NONE);
        assert.ok(cardOptions.includes('wood'));
        assert.equal(cardOptions.includes('neon'), false, 'neon has no card material');

        const drawerOptions = surfaceOptions('drawer').map((o) => o.id);
        assert.ok(drawerOptions.includes('neon'));
    });
});

describe('theme surfaces · ambient materials', () => {
    // matrix has no card/drawer texture — it is the scanline overlay the matrix
    // theme used to apply through a pseudo-element, now a pickable desktop
    // material so any theme can borrow the look.
    it('ships the matrix scanlines as a desktop-only material', () => {
        assert.equal(isSurfaceMaterial('desktop', 'matrix'), true);
        assert.equal(isSurfaceMaterial('card', 'matrix'), false);
        assert.equal(isSurfaceMaterial('drawer', 'matrix'), false);
        assert.equal(getSurfaceMaterial('matrix').label, 'Console scanlines');
    });

    it('offers matrix in the desktop picker only', () => {
        assert.ok(surfaceOptions('desktop').some((o) => o.id === 'matrix'));
        assert.equal(surfaceOptions('card').some((o) => o.id === 'matrix'), false);
        assert.equal(surfaceOptions('drawer').some((o) => o.id === 'matrix'), false);
    });
});

describe('theme surfaces · per-note overrides', () => {
    it('keeps an unset override empty so the note inherits the app default', () => {
        assert.equal(normalizeCardSurface(''), '');
        assert.equal(normalizeCardSurface(undefined), '');
        assert.equal(normalizeCardSurface('not-real'), '');
        assert.equal(resolveCardSurface('', { globalSurface: 'wood' }), 'wood');
        assert.equal(resolveCardSurface('', { globalSurface: SURFACE_NONE }), SURFACE_NONE);
    });

    it('honours an explicit override, including "none"', () => {
        assert.equal(normalizeCardSurface('Corkboard'), 'corkboard');
        assert.equal(resolveCardSurface('corkboard', { globalSurface: 'wood' }), 'corkboard');
        assert.equal(resolveCardSurface('none', { globalSurface: 'wood' }), SURFACE_NONE);
    });

    it('falls back to the stored app default when no global surface is passed', () => {
        installEnv();
        setTheme('dark');
        setSurface('card', 'parchment', { silent: true });
        assert.equal(resolveCardSurface(''), 'parchment');
    });

    it('normalizeItemForSave always emits the canonical override so a clear sticks', async () => {
        // The picker used to `delete it.cardSurface`; save merges
        // ({...stored, ...payload} / Object.assign) never remove an absent
        // key, so the old material resurrected after a hard refresh.
        const { normalizeItemForSave, createDefaultNote } = await import('../js/noteModel.js');
        const base = { id: 'n1', title: 'T', content: 'body', steps: [] };

        assert.equal(normalizeItemForSave({ ...base, cardSurface: 'casual' }).cardSurface, 'casual');
        assert.equal(normalizeItemForSave({ ...base, cardSurface: 'none' }).cardSurface, 'none');
        assert.equal('cardSurface' in normalizeItemForSave({ ...base, cardSurface: 'wood' }), true);
        assert.equal(normalizeItemForSave({ ...base }).cardSurface, '');
        assert.equal(normalizeItemForSave({ ...base, cardSurface: 'not-real' }).cardSurface, '');
        assert.equal('cardSurface' in createDefaultNote(), true);
        assert.equal(createDefaultNote().cardSurface, '');
    });
});
