/** @module {"owns":"theme surface materials — which desktop / note card / drawer texture is painted, independent of the colour theme", "related":["appTheme.js","themeSkins.js","displayOptions.js","cardTheme.js"]} */

/**
 * Theme surfaces decouple the *material* of a surface from the *palette* of the
 * active theme.
 *
 * Before this module the desktop/card/drawer textures were hard-coded inside the
 * fancy theme blocks (`html[data-app-theme="wood"] { --desktop-surface-image: … }`)
 * and only ever painted because `data-theme-skin="1"` happened to be on, which
 * meant a standard theme could never look like a desk, and a fancy theme could
 * never drop its texture while keeping its palette.
 *
 * Now the values live in `css/themes.css` under material-keyed selectors
 * (`html[data-desktop-surface="wood"]`, `[data-card-surface="wood"]`,
 * `html[data-drawer-surface="wood"]`) and this module is the only writer of the
 * attributes. A fancy theme is therefore nothing more than a palette plus a
 * preset: it resolves through `theme` (see `resolveSurface`) to the material
 * that carries the theme's own id.
 *
 * Per-note overrides use the very same `data-card-surface` attribute on the card
 * element, so the material definition is shared and never duplicated.
 */

import { broadcastStateChange } from './sync.js';

export const SURFACE_STORAGE_KEY = 'matrix_theme_surfaces';
export const SURFACE_CHANGED_EVENT = 'theme:surfaces_changed';

/** Stored value meaning "follow the active app theme". */
export const SURFACE_THEME = 'theme';
/** Stored value meaning "paint nothing". */
export const SURFACE_NONE = 'none';

export const SURFACE_KINDS = ['desktop', 'card', 'drawer'];

export const SURFACE_KIND_LABELS = {
    desktop: 'Desktop',
    card: 'Note background',
    drawer: 'Cabinet texture'
};

/**
 * Every material is addressable from any theme. `kinds` mirrors what the old
 * fancy theme actually provided — a theme without a card texture gets no card
 * entry, so choosing it can never invent a look the theme never had.
 */
export const SURFACE_MATERIALS = [
    // Console scanlines: the matrix theme's desktop overlay, portable now.
    { id: 'matrix', label: 'Console scanlines', kinds: ['desktop'] },
    { id: 'casual', label: 'Ruled paper', kinds: ['desktop', 'card'] },
    { id: 'casual-dark', label: 'Ruled paper (dark)', kinds: ['desktop', 'card'] },
    { id: 'wood', label: 'Wooden desk', kinds: ['desktop', 'card', 'drawer'] },
    { id: 'corkboard', label: 'Corkboard', kinds: ['desktop', 'card', 'drawer'] },
    { id: 'slate', label: 'Chalkboard', kinds: ['desktop', 'card', 'drawer'] },
    { id: 'library', label: 'Library desk', kinds: ['desktop', 'card', 'drawer'] },
    { id: 'parchment', label: 'Aged parchment', kinds: ['desktop', 'card', 'drawer'] },
    { id: 'neon', label: 'Neon grid', kinds: ['desktop', 'drawer'] },
    { id: 'miami', label: 'Miami sunset', kinds: ['desktop', 'card', 'drawer'] },
    {
        id: 'spaceship',
        label: 'Cockpit panels',
        kinds: ['desktop', 'card', 'drawer'],
        // The only opaque card material: it replaces the card fill, so the text
        // tokens have to travel with it.
        fg: '#d0dae8',
        muted: '#7a8898'
    },
    { id: 'night-sky', label: 'Starry sky', kinds: ['desktop', 'card', 'drawer'] },
    { id: 'nebula', label: 'Cosmic nebula', kinds: ['desktop', 'card', 'drawer'] }
];

const MATERIAL_BY_ID = new Map(SURFACE_MATERIALS.map((m) => [m.id, m]));

export function getSurfaceMaterial(id) {
    return MATERIAL_BY_ID.get(String(id || '').toLowerCase()) || null;
}

export function isSurfaceMaterial(kind, id) {
    const material = getSurfaceMaterial(id);
    return Boolean(material && material.kinds.includes(kind));
}

/** Options for a picker: theme default, none, then every material for the kind. */
export function surfaceOptions(kind) {
    return [
        { id: SURFACE_THEME, label: 'Theme default' },
        { id: SURFACE_NONE, label: 'None' },
        ...SURFACE_MATERIALS
            .filter((material) => material.kinds.includes(kind))
            .map((material) => ({ id: material.id, label: material.label }))
    ];
}

export function surfaceLabel(kind, id) {
    const option = surfaceOptions(kind).find((entry) => entry.id === id);
    return option ? option.label : id;
}

/* ------------------------------------------------------------------ storage */

function readRawPrefs() {
    try {
        const stored = localStorage.getItem(SURFACE_STORAGE_KEY);
        if (stored) {
            const parsed = JSON.parse(stored);
            if (parsed && typeof parsed === 'object') return parsed;
        }
    } catch {
        /* ignore unreadable storage */
    }
    return {};
}

/** Normalize a stored/argument value for one kind, keeping `theme` and `none`. */
export function normalizeSurfaceValue(kind, value) {
    const raw = typeof value === 'string' ? value.trim().toLowerCase() : '';
    if (!raw) return SURFACE_THEME;
    if (raw === SURFACE_THEME || raw === SURFACE_NONE) return raw;
    return isSurfaceMaterial(kind, raw) ? raw : SURFACE_THEME;
}

export function readSurfacePrefs() {
    const raw = readRawPrefs();
    return SURFACE_KINDS.reduce((prefs, kind) => {
        prefs[kind] = normalizeSurfaceValue(kind, raw[kind]);
        return prefs;
    }, {});
}

export function writeSurfacePrefs(prefs) {
    const normalized = SURFACE_KINDS.reduce((out, kind) => {
        out[kind] = normalizeSurfaceValue(kind, prefs?.[kind]);
        return out;
    }, {});
    try {
        localStorage.setItem(SURFACE_STORAGE_KEY, JSON.stringify(normalized));
        // Cross-tab sync: other windows repaint through the 'theme' visual scope.
        broadcastStateChange('theme', { key: SURFACE_STORAGE_KEY });
    } catch {
        /* storage full / private mode — the DOM state below still applies */
    }
    return normalized;
}

export function getSurfaceSelection(kind) {
    return readSurfacePrefs()[kind];
}

export function isSurfaceCustomized(kind) {
    return getSurfaceSelection(kind) !== SURFACE_THEME;
}

export function isAnySurfaceCustomized() {
    return SURFACE_KINDS.some(isSurfaceCustomized);
}

/* -------------------------------------------------------------- resolution */

function currentThemeId(root = document.documentElement) {
    return root?.dataset?.appTheme || 'dark';
}

/**
 * Turn a stored value into the material that actually gets painted.
 * `theme` resolves to the active theme's own material — a fancy theme's id *is*
 * its material id, so Wood keeps looking like Wood with no preset table.
 */
export function resolveSurface(kind, value, themeId = currentThemeId()) {
    const normalized = normalizeSurfaceValue(kind, value);
    if (normalized === SURFACE_NONE) return SURFACE_NONE;
    if (normalized !== SURFACE_THEME) return normalized;
    const theme = String(themeId || '').toLowerCase();
    return isSurfaceMaterial(kind, theme) ? theme : SURFACE_NONE;
}

/* --------------------------------------------------------------------- DOM */

const DATASET_KEY = {
    desktop: 'desktopSurface',
    card: 'cardSurface',
    drawer: 'drawerSurface'
};

const HAS_DATASET_KEY = {
    desktop: 'hasDesktopSurface',
    card: 'hasCardSurface',
    drawer: 'hasDrawerSurface'
};

function applyKind(kind, materialId, root) {
    if (materialId === SURFACE_NONE) {
        delete root.dataset[DATASET_KEY[kind]];
        delete root.dataset[HAS_DATASET_KEY[kind]];
    } else {
        root.dataset[DATASET_KEY[kind]] = materialId;
        root.dataset[HAS_DATASET_KEY[kind]] = '1';
    }
    if (kind !== 'card') return;

    // An opaque card material ships its own text tokens; every other material is
    // a translucent wash, so the theme's card colours stay in charge.
    const material = materialId === SURFACE_NONE ? null : getSurfaceMaterial(materialId);
    if (material?.fg) {
        root.style.setProperty('--card-surface-fg', material.fg);
        root.style.setProperty('--card-surface-muted', material.muted || material.fg);
    } else {
        root.style.removeProperty('--card-surface-fg');
        root.style.removeProperty('--card-surface-muted');
    }
}

function resolvedSurfaces(prefs, themeId = currentThemeId()) {
    return SURFACE_KINDS.reduce((out, kind) => {
        out[kind] = resolveSurface(kind, prefs[kind], themeId);
        return out;
    }, {});
}

function dispatchSurfacesChanged(prefs, resolved) {
    window.dispatchEvent(new CustomEvent(SURFACE_CHANGED_EVENT, {
        detail: { prefs, resolved }
    }));
}

/** Paint every surface from the stored prefs. Safe to call on every boot. */
export function applyStoredSurfaces({ silent = true } = {}) {
    const root = document.documentElement;
    const prefs = readSurfacePrefs();
    const resolved = resolvedSurfaces(prefs, currentThemeId(root));
    SURFACE_KINDS.forEach((kind) => applyKind(kind, resolved[kind], root));
    if (!silent) dispatchSurfacesChanged(prefs, resolved);
    return resolved;
}

/**
 * Paint one surface kind from an already-resolved material id. Per-desktop
 * overrides (js/desktopAppearance.js) repaint the desktop kind on their own, so
 * giving one desktop a different look never has to rewrite the global preference.
 *
 * @param {'desktop'|'card'|'drawer'|string[]} kinds
 * @param {string} materialId resolved id, SURFACE_NONE to clear
 */
export function paintSurface(kinds, materialId, root = document.documentElement) {
    const list = Array.isArray(kinds) ? kinds : [kinds];
    list.forEach((kind) => {
        if (SURFACE_KINDS.includes(kind)) applyKind(kind, materialId, root);
    });
}

export function setSurface(kind, value, { silent = false } = {}) {
    if (!SURFACE_KINDS.includes(kind)) return readSurfacePrefs();
    const prefs = readSurfacePrefs();
    prefs[kind] = normalizeSurfaceValue(kind, value);
    const stored = writeSurfacePrefs(prefs);
    applyKind(kind, resolveSurface(kind, stored[kind]), document.documentElement);
    if (!silent) dispatchSurfacesChanged(stored, resolvedSurfaces(stored));
    return stored;
}

export function resetSurfaces({ silent = false } = {}) {
    const stored = writeSurfacePrefs({});
    const resolved = applyStoredSurfaces({ silent: true });
    if (!silent) dispatchSurfacesChanged(stored, resolved);
    return stored;
}

/**
 * Theme switch: every surface falls back to the new theme's own material, the
 * same way applying a preset theme overwrites the colour tokens. Users who want
 * a hand-built combination pick it *after* choosing their palette.
 */
export function applyThemeSurfacePreset(themeId, { silent = false } = {}) {
    const stored = writeSurfacePrefs({});
    const root = document.documentElement;
    const resolved = resolvedSurfaces(stored, themeId);
    SURFACE_KINDS.forEach((kind) => applyKind(kind, resolved[kind], root));
    if (!silent) dispatchSurfacesChanged(stored, resolved);
    return resolved;
}

/* -------------------------------------------------- per-note card surfaces */

/**
 * A note may pin its own material. `''` means "inherit the app default", while
 * `none` is a real choice: it strips the surface from that single note even when
 * the app-wide default paints one.
 */
export function normalizeCardSurface(value) {
    const raw = typeof value === 'string' ? value.trim().toLowerCase() : '';
    if (!raw) return '';
    if (raw === SURFACE_NONE) return SURFACE_NONE;
    return isSurfaceMaterial('card', raw) ? raw : '';
}

/** The material a single note paints; `''` falls through to the app default. */
export function resolveCardSurface(value, { globalSurface = null, themeId = currentThemeId() } = {}) {
    const own = normalizeCardSurface(value);
    if (own) return own;
    if (globalSurface) return globalSurface;
    return resolveSurface('card', getSurfaceSelection('card'), themeId);
}

export const ThemeSurfaces = {
    init() {
        return applyStoredSurfaces();
    },
    applyStored: applyStoredSurfaces,
    applyThemePreset: applyThemeSurfacePreset,
    set: setSurface,
    reset: resetSurfaces,
    read: readSurfacePrefs,
    selection: getSurfaceSelection,
    resolve: resolveSurface,
    options: surfaceOptions,
    label: surfaceLabel,
    isCustomized: isAnySurfaceCustomized,
    isSurfaceCustomized,
    materials: SURFACE_MATERIALS,
    kinds: SURFACE_KINDS
};
