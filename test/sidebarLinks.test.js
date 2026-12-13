// test/sidebarLinks.test.js
// Sidebar Links folder grouping: folder-first markup, persisted expansion and
// the root-level render cap that must ignore links living inside folders.
//
// Run with: npm test  (node --test)
import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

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

globalThis.CustomEvent = class FakeCustomEvent {
    constructor(type, options = {}) {
        this.type = type;
        this.detail = options.detail;
    }
};

let list = null;
let more = null;
let quick = null;
let root = null;

function makeRoot() {
    list = {
        innerHTML: '',
        querySelectorAll: () => []
    };
    more = { innerHTML: '' };
    quick = { innerHTML: '' };
    const viewToggle = {
        title: '',
        setAttribute(name, value) {
            this[name] = value;
        }
    };
    root = {
        dataset: {},
        querySelector(selector) {
            if (selector === '[data-links-list]') return list;
            if (selector === '[data-links-more]') return more;
            if (selector === '[data-links-quick]') return quick;
            if (selector === '[data-links-view-toggle]') return viewToggle;
            return null;
        },
        addEventListener() {}
    };
    globalThis.document = {
        getElementById: (id) => (id === 'sidebar-links' ? root : null)
    };
}

globalThis.window = {
    addEventListener() {},
    dispatchEvent: () => true
};

const { writeLinksPayload, setLinkPinned, readPinnedLinkIds, removeLink, writeLinkQuickMono, LINKS_QUICK_MONO_KEY } = await import('../js/linksStore.js');
const { SidebarLinks } = await import('../js/sidebarLinks.js');

function makeLinks(count, prefix, folderId = null) {
    return Array.from({ length: count }, (_, index) => ({
        id: `link_${prefix}_${index}`,
        url: `https://example.com/${prefix}/${index}`,
        title: `${prefix} ${index}`,
        folderId
    }));
}

describe('sidebarLinks · folders', () => {
    beforeEach(() => {
        memory.clear();
        makeRoot();
    });

    it('renders folders before root links in one grid without pinning tile folders', () => {
        writeLinksPayload({
            version: 2,
            updatedAt: 1,
            folders: [{ id: 'folder_work', name: 'Work' }],
            links: [
                { id: 'link_folder', url: 'https://example.com/folder', title: 'Inside', folderId: 'folder_work' },
                { id: 'link_root', url: 'https://example.com/root', title: 'At root' }
            ]
        });

        SidebarLinks.init();
        assert.equal(root.dataset.linksEmpty, 'false');
        assert.match(list.innerHTML, /sidebar-links__folder-group/);
        assert.equal(list.innerHTML.includes('is-expanded'), false);
        assert.equal(list.innerHTML.includes('aria-expanded'), false);
        assert.match(list.innerHTML, /data-folder-count="1"/);
        assert.match(list.innerHTML, /sidebar-links__folder-name">Work</);
        assert.match(list.innerHTML, /sidebar-links__folder-icon/);
        assert.match(list.innerHTML, /Inside/);
        assert.match(list.innerHTML, /At root/);
        assert.ok(list.innerHTML.indexOf('sidebar-links__folder-group') < list.innerHTML.indexOf('At root'));
    });

    it('shows a folder-only sidebar instead of the empty message state', () => {
        writeLinksPayload({
            version: 2,
            updatedAt: 1,
            folders: [{ id: 'folder_empty', name: 'Empty folder' }],
            links: []
        });

        SidebarLinks.init();
        assert.equal(root.dataset.linksEmpty, 'false');
        assert.match(list.innerHTML, /Empty folder/);
        assert.match(list.innerHTML, /No links in this folder/);
    });

    it('renders list-mode folder rows without fetching thumbnails', () => {
        localStorage.setItem('matrix_links_sidebar_view', 'list');
        localStorage.setItem('matrix_links_sidebar_expanded', JSON.stringify(['folder_work']));
        writeLinksPayload({
            version: 2,
            updatedAt: 1,
            folders: [{ id: 'folder_work', name: 'Work' }],
            links: [
                { id: 'link_folder', url: 'https://example.com/folder', title: 'Inside', folderId: 'folder_work' },
                { id: 'link_root', url: 'https://example.com/root', title: 'At root' }
            ]
        });

        SidebarLinks.init();
        assert.match(list.innerHTML, /sidebar-links__folder-group is-expanded/);
        assert.match(list.innerHTML, /sidebar-links__folder-name">Work</);
        assert.match(list.innerHTML, /aria-expanded="true"/);
        assert.equal(list.innerHTML.includes('sidebar-links__folder-icon'), false);
        assert.equal(list.innerHTML.includes('class="link-thumb'), false);
    });

    it('anchors the tile folder popover to the hovered folder', () => {
        writeLinksPayload({
            version: 2,
            updatedAt: 1,
            folders: [{ id: 'folder_work', name: 'Work' }],
            links: makeLinks(2, 'folder', 'folder_work')
        });

        const vars = {};
        const group = {
            dataset: { folderCount: '2' },
            getBoundingClientRect: () => ({ left: 8, width: 44 }),
            style: {
                setProperty(name, value) {
                    vars[name] = value;
                }
            }
        };
        list.clientWidth = 204;
        list.offsetWidth = 204;
        list.getBoundingClientRect = () => ({ left: 0, width: 204 });
        list.querySelectorAll = (selector) => (
            selector === '.sidebar-links__folder-group' ? [group] : []
        );

        SidebarLinks.init();
        assert.equal(vars['--folder-drawer-cols'], '2');
        assert.equal(vars['--folder-drawer-left'], '0px');
    });

    it('sizes and clamps the tile folder popover inside the sidebar width', () => {
        writeLinksPayload({
            version: 2,
            updatedAt: 1,
            folders: [{ id: 'folder_work', name: 'Work' }],
            links: makeLinks(5, 'folder', 'folder_work')
        });

        const vars = {};
        const group = {
            dataset: { folderCount: '5' },
            getBoundingClientRect: () => ({ left: 150, width: 44 }),
            style: {
                setProperty(name, value) {
                    vars[name] = value;
                }
            }
        };
        list.clientWidth = 204;
        list.offsetWidth = 204;
        list.getBoundingClientRect = () => ({ left: 0, width: 204 });
        list.querySelectorAll = (selector) => (
            selector === '.sidebar-links__folder-group' ? [group] : []
        );

        SidebarLinks.init();
        assert.equal(vars['--folder-drawer-cols'], '3');
        assert.equal(vars['--folder-drawer-cell'], '44px');
        assert.equal(vars['--folder-drawer-left'], '-100.6px');
    });

    it('caps only root links, never folder contents', () => {
        writeLinksPayload({
            version: 2,
            updatedAt: 1,
            folders: [{ id: 'folder_big', name: 'Big' }],
            links: [
                ...makeLinks(60, 'root'),
                ...makeLinks(5, 'folder', 'folder_big')
            ]
        });

        SidebarLinks.init();
        assert.equal(more.innerHTML, '');
        assert.match(list.innerHTML, /sidebar-links__folder-group/);
        assert.match(list.innerHTML, /folder 4/);

        writeLinksPayload({
            version: 2,
            updatedAt: 2,
            folders: [{ id: 'folder_big', name: 'Big' }],
            links: [
                ...makeLinks(61, 'root2'),
                ...makeLinks(5, 'folder2', 'folder_big')
            ]
        });
        SidebarLinks.refresh();
        assert.match(more.innerHTML, /\+1 more at top level/);
    });

    it('renders pinned links into the collapsed-header quick slots', () => {
        writeLinksPayload({
            version: 2,
            updatedAt: 1,
            folders: [],
            links: makeLinks(3, 'pin')
        });
        assert.equal(setLinkPinned('link_pin_1', true).ok, true);
        assert.equal(setLinkPinned('link_pin_0', true).ok, true);
        assert.deepEqual(readPinnedLinkIds(), ['link_pin_1', 'link_pin_0']);

        SidebarLinks.init();
        assert.match(quick.innerHTML, /sidebar-links__quick-link/);
        assert.match(quick.innerHTML, /data-link-quick-id="link_pin_1"/);
        assert.ok(quick.innerHTML.indexOf('link_pin_1') < quick.innerHTML.indexOf('link_pin_0'));
        assert.equal(quick.innerHTML.includes('link_pin_2'), false);
    });

    it('caps quick slots at four and prunes deleted links', () => {
        writeLinksPayload({
            version: 2,
            updatedAt: 1,
            folders: [],
            links: makeLinks(5, 'cap')
        });
        for (const id of ['link_cap_0', 'link_cap_1', 'link_cap_2', 'link_cap_3']) {
            assert.equal(setLinkPinned(id, true).ok, true);
        }
        const fifth = setLinkPinned('link_cap_4', true);
        assert.equal(fifth.ok, false);

        SidebarLinks.init();
        removeLink('link_cap_1');
        SidebarLinks.refresh();
        assert.equal(quick.innerHTML.includes('link_cap_1'), false);
        assert.match(quick.innerHTML, /link_cap_0/);
    });

    it('reflects the quick-icon mono pref on the root dataset', () => {
        writeLinksPayload({
            version: 2,
            updatedAt: 1,
            folders: [],
            links: makeLinks(2, 'qm')
        });
        assert.equal(setLinkPinned('link_qm_0', true).ok, true);

        SidebarLinks.init();
        assert.equal(root.dataset.linksQuickMono, 'false');

        assert.equal(writeLinkQuickMono(true), true);
        SidebarLinks.refreshQuick();
        assert.equal(root.dataset.linksQuickMono, 'true');
        assert.match(quick.innerHTML, /sidebar-links__quick-link/);

        localStorage.setItem(LINKS_QUICK_MONO_KEY, 'false');
        SidebarLinks.refreshQuick();
        assert.equal(root.dataset.linksQuickMono, 'false');
    });
});
