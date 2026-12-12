// test/sidebarPrefs.test.js
// Sidebar presentation prefs: Links tile/list view normalization + persistence.
//
// Run with: npm test  (node --test)
import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import {
    LINKS_SIDEBAR_EXPANDED_KEY,
    LINKS_SIDEBAR_VIEW_KEY,
    LINKS_VIEW_LIST,
    LINKS_VIEW_TILES,
    MODULE_DOCKS_KEY,
    SIDEBAR_BACKUP_KEYS,
    normalizeLinksSidebarView,
    readLinksSidebarExpanded,
    readLinksSidebarView,
    readModuleDock,
    readSidebarPrefs,
    writeLinksSidebarExpanded,
    writeLinksSidebarView,
    writeModuleDock
} from '../js/sidebarPrefs.js';
import { clampUndockSize, UNDOCK_MIN_H, UNDOCK_MIN_W } from '../js/sidebarUndock.js';

const memory = new Map();
globalThis.localStorage = {
    getItem: (key) => (memory.has(key) ? memory.get(key) : null),
    setItem: (key, value) => void memory.set(key, String(value)),
    removeItem: (key) => void memory.delete(key),
    clear: () => memory.clear(),
    key: (index) => [...memory.keys()][index] ?? null,
    get length() {
        return memory.size;
    }
};

describe('sidebarPrefs · Links view', () => {
    beforeEach(() => {
        memory.clear();
    });

    it('defaults to tiles when no preference is stored', () => {
        assert.equal(readLinksSidebarView(), LINKS_VIEW_TILES);
    });

    it('normalizes known and unknown view values', () => {
        assert.equal(normalizeLinksSidebarView(LINKS_VIEW_TILES), LINKS_VIEW_TILES);
        assert.equal(normalizeLinksSidebarView(LINKS_VIEW_LIST), LINKS_VIEW_LIST);
        assert.equal(normalizeLinksSidebarView('carousel'), LINKS_VIEW_TILES);
        assert.equal(normalizeLinksSidebarView(null), LINKS_VIEW_TILES);
    });

    it('persists and reads list view', () => {
        writeLinksSidebarView(LINKS_VIEW_LIST);
        assert.equal(localStorage.getItem(LINKS_SIDEBAR_VIEW_KEY), LINKS_VIEW_LIST);
        assert.equal(readLinksSidebarView(), LINKS_VIEW_LIST);
        assert.equal(readSidebarPrefs().linksView, LINKS_VIEW_LIST);
    });

    it('normalizes a malformed stored value back to tiles', () => {
        localStorage.setItem(LINKS_SIDEBAR_VIEW_KEY, 'grid');
        assert.equal(readLinksSidebarView(), LINKS_VIEW_TILES);

        writeLinksSidebarView('carousel');
        assert.equal(localStorage.getItem(LINKS_SIDEBAR_VIEW_KEY), LINKS_VIEW_TILES);
    });

    it('falls back to tiles when storage access throws', () => {
        const original = localStorage.getItem;
        localStorage.getItem = () => {
            throw new Error('storage blocked');
        };
        try {
            assert.equal(readLinksSidebarView(), LINKS_VIEW_TILES);
        } finally {
            localStorage.getItem = original;
        }
    });
});

describe('sidebarPrefs · module dock size (undocked resize)', () => {
    beforeEach(() => {
        memory.clear();
    });

    it('defaults w/h to null (auto) and keeps the dock record backup-covered', () => {
        const dock = readModuleDock('links');
        assert.equal(dock.w, null);
        assert.equal(dock.h, null);
        assert.equal(SIDEBAR_BACKUP_KEYS.includes(MODULE_DOCKS_KEY), true);
    });

    it('round-trips a saved undocked size and merges patches', () => {
        writeModuleDock('links', { docked: false, x: 40, y: 50, w: 320, h: 240 });
        const dock = readModuleDock('links');
        assert.equal(dock.w, 320);
        assert.equal(dock.h, 240);
        assert.equal(dock.x, 40);
        writeModuleDock('links', { w: 280 });
        const next = readModuleDock('links');
        assert.equal(next.w, 280);
        assert.equal(next.h, 240);
    });

    it('normalizes invalid sizes back to null', () => {
        localStorage.setItem(MODULE_DOCKS_KEY, JSON.stringify({
            links: { docked: false, x: 1, y: 2, w: -5, h: 'tall' },
            stats: { docked: false, x: 1, y: 2, w: 0, h: null }
        }));
        assert.equal(readModuleDock('links').w, null);
        assert.equal(readModuleDock('links').h, null);
        assert.equal(readModuleDock('stats').w, null);
        assert.equal(readModuleDock('stats').h, null);
    });

    it('clamps sizes to module minimums and the viewport', () => {
        globalThis.window = { innerWidth: 1000, innerHeight: 800 };
        assert.deepEqual(clampUndockSize(50, 50, { minW: 180, minH: 140 }), { w: 180, h: 140 });
        assert.deepEqual(clampUndockSize(300, 200, null), { w: 300, h: 200 });
        assert.deepEqual(clampUndockSize(null, null, null), { w: null, h: null });
        assert.equal(clampUndockSize(99999, 10, null).w, 1000 - 16);
        assert.equal(clampUndockSize(10, 99999, null).h, 800 - 16);
        assert.ok(UNDOCK_MIN_W > 0 && UNDOCK_MIN_H > 0);
    });
});

describe('sidebarPrefs · expanded Links folders', () => {
    beforeEach(() => {
        memory.clear();
    });

    it('defaults to no expanded folders and sanitizes stored ids', () => {
        assert.deepEqual(readLinksSidebarExpanded(), []);
        localStorage.setItem(LINKS_SIDEBAR_EXPANDED_KEY, JSON.stringify(['folder_a', 'folder_a', '', 4, 'folder_b']));
        assert.deepEqual(readLinksSidebarExpanded(), ['folder_a', 'folder_b']);
    });

    it('persists expansion locally and removes the key when empty', () => {
        writeLinksSidebarExpanded(new Set(['folder_a', 'folder_b', 'folder_a']));
        assert.deepEqual(JSON.parse(localStorage.getItem(LINKS_SIDEBAR_EXPANDED_KEY)), ['folder_a', 'folder_b']);
        assert.equal(SIDEBAR_BACKUP_KEYS.includes(LINKS_SIDEBAR_EXPANDED_KEY), false);
        writeLinksSidebarExpanded([]);
        assert.equal(localStorage.getItem(LINKS_SIDEBAR_EXPANDED_KEY), null);
    });

    it('falls back safely when the stored value is malformed', () => {
        localStorage.setItem(LINKS_SIDEBAR_EXPANDED_KEY, '{not json');
        assert.deepEqual(readLinksSidebarExpanded(), []);
        localStorage.setItem(LINKS_SIDEBAR_EXPANDED_KEY, '{"folder_a":true}');
        assert.deepEqual(readLinksSidebarExpanded(), []);
    });
});
