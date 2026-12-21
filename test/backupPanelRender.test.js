// test/backupPanelRender.test.js
// Renders the real "Backup & transfer" panel shell against a tiny DOM stub.
// The layout regressions this guards: the ten actions are icon tiles (not a text
// list), the schedule settings live inside the panel, and the cloud/schedule
// state is rendered once per group instead of in a header summary + footer chips.
// Run with: npm test
import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';

import { BACKUP_SECTIONS, BACKUP_EXPORT_HISTORY } from '../js/exportImportOverlay.js';

/** Minimal element stub for the panel shell + chrome mount. */
function makeEl(extra = {}) {
    return {
        classList: {
            _set: new Set(),
            add(...n) { n.forEach((c) => this._set.add(c)); },
            remove(...n) { n.forEach((c) => this._set.delete(c)); },
            contains(c) { return this._set.has(c); },
            toggle(c, force) {
                const on = force === undefined ? !this._set.has(c) : !!force;
                if (on) this._set.add(c); else this._set.delete(c);
                return on;
            }
        },
        style: {
            _props: {},
            setProperty(name, value) { this._props[name] = String(value); },
            removeProperty(name) { delete this._props[name]; }
        },
        dataset: {},
        title: '',
        innerHTML: '',
        disabled: false,
        attrs: {},
        children: [],
        parentNode: null,
        offsetLeft: 40,
        offsetTop: 40,
        offsetWidth: 380,
        offsetHeight: 240,
        appendChild(child) { this.children.push(child); child.parentNode = this; return child; },
        insertBefore(child) { this.children.push(child); child.parentNode = this; return child; },
        insertAdjacentHTML() {},
        addEventListener() {},
        removeEventListener() {},
        setAttribute(k, v) { this.attrs[k] = String(v); },
        getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; },
        removeAttribute(k) { delete this.attrs[k]; },
        querySelector() { return null; },
        querySelectorAll() { return []; },
        matches() { return false; },
        closest() { return null; },
        contains() { return false; },
        getBoundingClientRect() { return { top: 0, left: 0, width: 0, height: 0, right: 0, bottom: 0 }; },
        ...extra
    };
}

const PANEL_HOOKS = [
    '[data-backup-header]',
    '[data-backup-body]',
    '[data-backup-drag]',
    '[data-backup-close]',
    '[data-backup-schedule-action="stop"]',
    '[data-backup-parts-toggle]'
];

function makePanel() {
    const nodes = new Map();
    const panel = makeEl();
    panel.querySelector = (selector) => {
        if (!PANEL_HOOKS.includes(selector)) return null;
        if (!nodes.has(selector)) nodes.set(selector, makeEl());
        return nodes.get(selector);
    };
    panel.nodes = nodes;
    // index.html ships the panel hidden; mirror that so isOpen() starts false.
    panel.classList.add('backup-panel', 'is-hidden');
    return panel;
}


describe('backup manager · rendered shell', () => {
    let panel;
    let overlay;

    before(async () => {
        panel = makePanel();
        const storage = new Map();
        globalThis.localStorage = {
            getItem: (key) => (storage.has(key) ? storage.get(key) : null),
            setItem: (key, value) => storage.set(key, String(value)),
            removeItem: (key) => storage.delete(key)
        };
        globalThis.document = {
            activeElement: null,
            getElementById: (id) => (id === 'backup-panel' ? panel : null),
            querySelector: () => null,
            querySelectorAll: () => [],
            createElement: () => makeEl(),
            addEventListener() {},
            removeEventListener() {},
            body: makeEl()
        };
        globalThis.window = {
            innerWidth: 1280,
            innerHeight: 800,
            addEventListener() {},
            removeEventListener() {},
            dispatchEvent() { return true; },
            setInterval: () => 1,
            clearInterval() {},
            setTimeout: () => 1,
            clearTimeout() {}
        };
        globalThis.CustomEvent = class CustomEvent {
            constructor(type, init) {
                this.type = type;
                this.detail = init?.detail;
            }
        };

        const module = await import('../js/exportImportOverlay.js');
        overlay = module.ExportImportOverlay;
        overlay.init({});
    });

    it('starts closed and hidden', () => {
        assert.equal(overlay.isOpen(), false);
        assert.equal(panel.classList.contains('is-hidden'), true);
    });

    it('titles the panel with one short word', () => {
        const header = panel.nodes.get('[data-backup-header]');
        assert.match(header.innerHTML, /backup-panel__title">Backup</);
        assert.doesNotMatch(header.innerHTML, /summary/, 'no duplicated state line in the header');
    });

    it('renders every group, schedule included', () => {
        const body = panel.nodes.get('[data-backup-body]').innerHTML;
        const groups = [...body.matchAll(/data-backup-group="([^"]+)"/g)].map((m) => m[1]);
        assert.deepEqual(groups, ['cloud', 'export', 'schedule', 'import', 'history']);
    });

    it('renders the export history group with one row per export target', () => {
        const body = panel.nodes.get('[data-backup-body]').innerHTML;
        assert.match(body, /data-backup-group="history"/);
        for (const entry of BACKUP_EXPORT_HISTORY) {
            assert.ok(body.includes(`>${entry.label}<`), `history row for ${entry.id}`);
            assert.ok(body.includes('Last: Never'), 'no export yet -> Never');
        }
    });

    it('renders one icon tile per action, hint on hover only', () => {
        const body = panel.nodes.get('[data-backup-body]').innerHTML;
        for (const section of BACKUP_SECTIONS) {
            for (const action of section.actions || []) {
                const tile = body.match(new RegExp(`<button[^>]*data-backup-action="${action.id}"[^>]*>`));
                assert.ok(tile, `missing tile for ${action.id}`);
                assert.match(tile[0], /class="backup-panel__tile"/);
                assert.ok(tile[0].includes(`title="${action.hint}"`), `${action.id} keeps the hint as a tooltip`);
                assert.ok(tile[0].includes(`aria-label="${action.label} — ${action.hint}"`));
            }
        }
        assert.doesNotMatch(body, /backup-panel__row-hint/);
        assert.doesNotMatch(body, /backup-panel__group-desc/);
        assert.doesNotMatch(body, /backup-panel__tile-label/, 'tiles are icon-only; the hint rides on hover/aria');
    });

    it('renders the schedule controls inline (interval, transport, parts)', () => {
        const body = panel.nodes.get('[data-backup-body]').innerHTML;
        assert.match(body, /data-schedule-amount/);
        assert.match(body, /data-schedule-unit/);
        assert.match(body, /data-backup-schedule-action="toggle"/);
        assert.match(body, /data-backup-schedule-action="stop"/);
        assert.match(body, /data-backup-parts-toggle/);
        assert.match(body, /data-backup-parts/);
    });

    it('renders each state line exactly once', () => {
        const body = panel.nodes.get('[data-backup-body]').innerHTML;
        assert.equal(body.match(/data-backup-cloud-state/g).length, 1);
        assert.equal(body.match(/data-backup-scheduler-state/g).length, 1);
        assert.doesNotMatch(body, /backup-panel__chip/);
    });

    it('mounts the resize chrome onto the panel', () => {
        // mountFloatChrome creates the layer and assigns className directly.
        assert.ok(panel.children.some((child) => child.className === 'ff-resize-layer'));
    });
});
