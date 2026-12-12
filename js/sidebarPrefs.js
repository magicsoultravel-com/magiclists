export const PANEL_COLLAPSED_KEY = 'matrix_panel_collapsed';
export const SIDEBAR_SECTIONS_KEY = 'matrix_sidebar_sections';
export const NOTES_LIST_SORT_KEY = 'matrix_notes_list_sort';
export const BOARD_SORT_KEY = 'matrix_board_sort';
export const MODULE_DOCKS_KEY = 'matrix_sidebar_module_docks';
export const SIDEBAR_WIDTH_KEY = 'matrix_sidebar_width';
export const SIDEBAR_DETACHED_KEY = 'matrix_sidebar_detached';
export const LINKS_SIDEBAR_VIEW_KEY = 'matrix_links_sidebar_view';
export const LINKS_SIDEBAR_EXPANDED_KEY = 'matrix_links_sidebar_expanded';
export const LINKS_VIEW_TILES = 'tiles';
export const LINKS_VIEW_LIST = 'list';

/** @deprecated migration read only */
const LEGACY_QUICK_ACTIONS_DOCK_KEY = 'matrix_quick_actions_dock';
/** @deprecated migration read only */
const LEGACY_TOOLS_DOCK_KEY = 'matrix_tools_dock';

export const SIDEBAR_DEFAULT_WIDTH = 220;
/** 33% below prior 160px floor — narrower drag allowed */
export const SIDEBAR_MIN_WIDTH = Math.round(160 * (1 - 1 / 3));

export const SIDEBAR_BACKUP_KEYS = [
    PANEL_COLLAPSED_KEY,
    SIDEBAR_SECTIONS_KEY,
    NOTES_LIST_SORT_KEY,
    BOARD_SORT_KEY,
    MODULE_DOCKS_KEY,
    SIDEBAR_WIDTH_KEY,
    SIDEBAR_DETACHED_KEY
];

const DEFAULT_NOTES_LIST_SORT = { field: 'date', dir: 'desc' };
const DEFAULT_BOARD_SORT = { direction: 'horizontal', field: 'date', dir: 'desc', alignSize: false };

const DEFAULT_DOCK = { docked: true, x: null, y: null, scale: null, w: null, h: null };

const LEGACY_MODULE_DOCK_KEYS = {
    'quick-actions': LEGACY_QUICK_ACTIONS_DOCK_KEY,
    tools: LEGACY_TOOLS_DOCK_KEY
};

const LEGACY_PLAYER_STATE_KEYS = {
    radio: 'matrix_radio_state',
    tv: 'matrix_tv_state'
};

function normalizeDock(raw) {
    if (!raw || typeof raw !== 'object') return { ...DEFAULT_DOCK };
    const positive = (value) => (Number.isFinite(value) && value > 0 ? value : null);
    return {
        docked: raw.docked !== false,
        x: Number.isFinite(raw.x) ? raw.x : null,
        y: Number.isFinite(raw.y) ? raw.y : null,
        scale: Number.isFinite(raw.scale) ? raw.scale : null,
        /* Undocked size in px; null = auto (current undock behavior). */
        w: positive(raw.w),
        h: positive(raw.h)
    };
}

function readAllModuleDocks() {
    try {
        const raw = JSON.parse(localStorage.getItem(MODULE_DOCKS_KEY) || '{}');
        return raw && typeof raw === 'object' ? raw : {};
    } catch {
        return {};
    }
}

function writeAllModuleDocks(map) {
    localStorage.setItem(MODULE_DOCKS_KEY, JSON.stringify(map));
}

function readLegacyModuleDock(moduleId) {
    const legacyKey = LEGACY_MODULE_DOCK_KEYS[moduleId];
    if (!legacyKey) return null;
    try {
        const raw = JSON.parse(localStorage.getItem(legacyKey) || 'null');
        if (!raw || typeof raw !== 'object') return null;
        return normalizeDock(raw);
    } catch {
        return null;
    }
}

function readLegacyPlayerModuleDock(moduleId) {
    const stateKey = LEGACY_PLAYER_STATE_KEYS[moduleId];
    if (!stateKey) return null;
    try {
        const raw = JSON.parse(localStorage.getItem(stateKey) || '{}');
        if (!raw || typeof raw !== 'object') return null;
        const docked = raw.miniPlayerDocked !== undefined
            ? raw.miniPlayerDocked !== false
            : raw.panelDocked !== false;
        const x = Number.isFinite(raw.miniPlayerX) ? raw.miniPlayerX
            : (Number.isFinite(raw.panelX) ? raw.panelX : null);
        const y = Number.isFinite(raw.miniPlayerY) ? raw.miniPlayerY
            : (Number.isFinite(raw.panelY) ? raw.panelY : null);
        return { docked, x, y };
    } catch {
        return null;
    }
}

export function readModuleDock(moduleId) {
    const map = readAllModuleDocks();
    if (Object.prototype.hasOwnProperty.call(map, moduleId)) {
        return normalizeDock(map[moduleId]);
    }

    const legacy = readLegacyModuleDock(moduleId)
        || readLegacyPlayerModuleDock(moduleId);
    if (legacy) {
        writeModuleDock(moduleId, legacy);
        return legacy;
    }

    return { ...DEFAULT_DOCK };
}

export function writeModuleDock(moduleId, patch) {
    const map = readAllModuleDocks();
    const next = { ...normalizeDock(map[moduleId]), ...patch };
    map[moduleId] = next;
    writeAllModuleDocks(map);
}

export function readPanelCollapsed() {
    const stored = localStorage.getItem(PANEL_COLLAPSED_KEY);
    // First-time users default to the sidebar EXPANDED; only a persisted
    // explicit choice keeps it collapsed.
    return stored === null ? false : stored === 'true';
}

export function writePanelCollapsed(collapsed) {
    localStorage.setItem(PANEL_COLLAPSED_KEY, collapsed ? 'true' : 'false');
}

export function readSidebarSections() {
    try {
        return JSON.parse(localStorage.getItem(SIDEBAR_SECTIONS_KEY) || '{}');
    } catch {
        return {};
    }
}

export function writeSidebarSection(sectionId, collapsed) {
    const map = readSidebarSections();
    if (collapsed) map[sectionId] = true;
    else delete map[sectionId];
    localStorage.setItem(SIDEBAR_SECTIONS_KEY, JSON.stringify(map));
}

export function readNotesListSort() {
    try {
        const stored = JSON.parse(localStorage.getItem(NOTES_LIST_SORT_KEY) || 'null');
        if (stored?.field === 'title' || stored?.field === 'date') {
            return {
                field: stored.field,
                dir: stored.dir === 'asc' ? 'asc' : 'desc'
            };
        }
    } catch {
        /* ignore */
    }
    return { ...DEFAULT_NOTES_LIST_SORT };
}

export function writeNotesListSort(sort) {
    localStorage.setItem(NOTES_LIST_SORT_KEY, JSON.stringify(sort));
}

export function readBoardSort() {
    try {
        const stored = JSON.parse(localStorage.getItem(BOARD_SORT_KEY) || 'null');
        if (!stored || typeof stored !== 'object') return { ...DEFAULT_BOARD_SORT };
        const direction = stored.direction === 'vertical' ? 'vertical' : 'horizontal';
        const field = ['date', 'name', 'category', 'edited'].includes(stored.field)
            ? stored.field
            : DEFAULT_BOARD_SORT.field;
        const dir = stored.dir === 'asc' ? 'asc' : 'desc';
        return { direction, field, dir, alignSize: stored.alignSize === true };
    } catch {
        return { ...DEFAULT_BOARD_SORT };
    }
}

export function writeBoardSort(sort) {
    localStorage.setItem(BOARD_SORT_KEY, JSON.stringify(sort));
}

export function isBoardSortCustomized(sort = readBoardSort()) {
    return sort.direction !== DEFAULT_BOARD_SORT.direction
        || sort.field !== DEFAULT_BOARD_SORT.field
        || sort.dir !== DEFAULT_BOARD_SORT.dir
        || sort.alignSize !== DEFAULT_BOARD_SORT.alignSize;
}

export function readSidebarWidth() {
    const raw = parseFloat(localStorage.getItem(SIDEBAR_WIDTH_KEY));
    return Number.isFinite(raw) && raw > 0 ? raw : null;
}

export function writeSidebarWidth(width) {
    if (!Number.isFinite(width) || width <= 0) {
        localStorage.removeItem(SIDEBAR_WIDTH_KEY);
        return;
    }
    localStorage.setItem(SIDEBAR_WIDTH_KEY, String(Math.round(width)));
}

export function normalizeLinksSidebarView(value) {
    return value === LINKS_VIEW_LIST ? LINKS_VIEW_LIST : LINKS_VIEW_TILES;
}

/**
 * Detached-sidebar geometry overrides. All-null means "auto": default width,
 * content height, positioned at the top-left of the board surface.
 * @param {unknown} raw
 */
export function normalizeDetachedGeometry(raw) {
    const source = raw && typeof raw === 'object' ? raw : {};
    const positive = (value) => (Number.isFinite(value) && value > 0 ? value : null);
    return {
        width: positive(source.width),
        height: positive(source.height),
        x: Number.isFinite(source.x) ? source.x : null,
        y: Number.isFinite(source.y) ? source.y : null
    };
}

/** @returns {{ detached: boolean, geometry: { width: number|null, height: number|null, x: number|null, y: number|null } }} */
export function readSidebarDetach() {
    try {
        const raw = JSON.parse(localStorage.getItem(SIDEBAR_DETACHED_KEY) || 'null');
        if (!raw || typeof raw !== 'object') {
            return { detached: false, geometry: normalizeDetachedGeometry(null) };
        }
        return {
            detached: raw.detached === true,
            geometry: normalizeDetachedGeometry(raw.geometry)
        };
    } catch {
        return { detached: false, geometry: normalizeDetachedGeometry(null) };
    }
}

/**
 * Persist detached mode + geometry. Reattaching removes the key entirely so the
 * next detach starts from the 220px auto-height default (and so a persisted
 * detach can never resurrect stale overrides).
 *
 * Storage writes are best-effort: a QuotaExceededError here must not escape the
 * click handler (the panel is already floating by then) — the next boot asks
 * the user to free space instead.
 */
export function writeSidebarDetach(detached, geometry = null) {
    try {
        if (!detached) {
            localStorage.removeItem(SIDEBAR_DETACHED_KEY);
            return;
        }
        localStorage.setItem(SIDEBAR_DETACHED_KEY, JSON.stringify({
            detached: true,
            geometry: normalizeDetachedGeometry(geometry)
        }));
    } catch (error) {
        console.warn('[sidebarPrefs] could not persist detach state', error);
    }
}

export function readLinksSidebarView() {
    try {
        return normalizeLinksSidebarView(localStorage.getItem(LINKS_SIDEBAR_VIEW_KEY));
    } catch {
        return LINKS_VIEW_TILES;
    }
}

export function writeLinksSidebarView(view) {
    localStorage.setItem(LINKS_SIDEBAR_VIEW_KEY, normalizeLinksSidebarView(view));
}

/** Device-local expanded folder ids for the sidebar Links module. */
export function readLinksSidebarExpanded() {
    try {
        const parsed = JSON.parse(localStorage.getItem(LINKS_SIDEBAR_EXPANDED_KEY) || '[]');
        if (!Array.isArray(parsed)) return [];
        const seen = new Set();
        const ids = [];
        for (const value of parsed) {
            if (typeof value !== 'string' || !value || seen.has(value)) continue;
            seen.add(value);
            ids.push(value);
        }
        return ids;
    } catch {
        return [];
    }
}

export function writeLinksSidebarExpanded(ids) {
    try {
        const seen = new Set();
        const values = [];
        for (const value of ids || []) {
            if (typeof value !== 'string' || !value || seen.has(value)) continue;
            seen.add(value);
            values.push(value);
        }
        if (!values.length) {
            localStorage.removeItem(LINKS_SIDEBAR_EXPANDED_KEY);
            return;
        }
        localStorage.setItem(LINKS_SIDEBAR_EXPANDED_KEY, JSON.stringify(values));
    } catch (error) {
        console.warn('[sidebarPrefs] could not persist expanded links folders', error);
    }
}

export function readSidebarPrefs() {
    return {
        panelCollapsed: readPanelCollapsed(),
        sections: readSidebarSections(),
        notesListSort: readNotesListSort(),
        boardSort: readBoardSort(),
        moduleDocks: readAllModuleDocks(),
        sidebarWidth: readSidebarWidth(),
        sidebarDetach: readSidebarDetach(),
        linksView: readLinksSidebarView()
    };
}
