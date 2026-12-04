// test/noteMediaToggles.test.js
// Regression guard for the canvas/planner tray toggles.
//
// Both toggles save through NoteSurface.mutateItem({ skipRerender: true }), so no
// card tray is rebuilt. The handler used to patch only the button that was
// clicked: toggling the canvas from the editor modal left the board card pencil
// stale (inactive), and because the card action strip is only held visible while
// a toggle is `is-active` (css/cards.css:206-231) the canvas toggle disappeared
// from the card even though the note still had a canvas. These tests drive the
// real handler across two mounted surfaces and assert both trays agree.
import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';

/** Minimal element stub: enough for querySelector/closest/addEventListener. */
function makeEl(tag = 'div', dataset = {}) {
    return {
        tagName: String(tag).toUpperCase(),
        dataset: { ...dataset },
        classList: {
            _set: new Set(),
            add(...n) { n.forEach((c) => this._set.add(c)); },
            remove(...n) { n.forEach((c) => this._set.delete(c)); },
            toggle(c, force) {
                const on = force === undefined ? !this._set.has(c) : !!force;
                if (on) this._set.add(c); else this._set.delete(c);
                return on;
            },
            contains(c) { return this._set.has(c); }
        },
        children: [],
        attrs: {},
        style: { setProperty() {}, removeProperty() {} },
        _listeners: {},
        appendChild(c) { this.children.push(c); return c; },
        removeChild(c) { this.children = this.children.filter((x) => x !== c); return c; },
        remove() {},
        setAttribute(k, v) { this.attrs[k] = String(v); },
        getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; },
        removeAttribute(k) { delete this.attrs[k]; },
        toggleAttribute(k, force) {
            if (force) this.setAttribute(k, ''); else this.removeAttribute(k);
        },
        addEventListener(type, fn) { (this._listeners[type] ||= []).push(fn); },
        removeEventListener() {},
        dispatchEvent() { return true; },
        focus() {},
        blur() {},
        querySelector() { return null; },
        querySelectorAll() { return []; },
        closest() { return null; },
        contains() { return false; },
        matches() { return false; },
        getBoundingClientRect() { return { top: 0, left: 0, width: 0, height: 0, right: 0, bottom: 0 }; }
    };
}

/**
 * One mounted tray (board card or modal header) with the two media toggles.
 * Buttons carry `data-note-id` exactly like js/noteSurfaceHtml/quickActions.js.
 */
function makeTray(itemId) {
    const actions = makeEl('div', { actions: '1' });
    const drawBtn = makeEl('button', { noteId: itemId });
    const plannerBtn = makeEl('button', { noteId: itemId });
    drawBtn.matches = (s) => s === '.card-act--draw';
    drawBtn.closest = (s) => (s === '.card-act--draw' ? drawBtn : null);
    plannerBtn.matches = (s) => s === '.card-act--planner';
    plannerBtn.closest = (s) => (s === '.card-act--planner' ? plannerBtn : null);
    actions.children.push(drawBtn, plannerBtn);
    const byClass = {
        '.card-act--draw': drawBtn,
        '.card-act--planner': plannerBtn
    };
    actions.querySelector = (sel) => byClass[sel] || null;
    actions.closest = () => null;
    actions.querySelectorAll = () => [];

    const mount = makeEl('div', { id: itemId });
    mount.querySelector = (sel) => {
        if (sel === '.card-actions') return actions;
        if (sel === '.editor-note-shell') return mount;
        return null;
    };
    mount.querySelectorAll = () => [];
    mount.contains = () => true;
    return { mount, actions, drawBtn, plannerBtn };
}

/** Install document/window/localStorage stubs the tray sweep reads. */
function installGlobals(drawButtons = [], plannerButtons = []) {
    globalThis.document = {
        getElementById: () => null,
        querySelector: () => null,
        querySelectorAll: (sel) => {
            if (sel === '.card-act--draw') return drawButtons;
            if (sel === '.card-act--planner') return plannerButtons;
            return [];
        }
    };
    globalThis.window = {
        addEventListener() {},
        removeEventListener() {},
        dispatchEvent() { return true; },
        devicePixelRatio: 1
    };
    globalThis.localStorage = {
        getItem: () => null,
        setItem() {},
        removeItem() {}
    };
    if (typeof globalThis.CustomEvent !== 'function') {
        globalThis.CustomEvent = class CustomEvent {
            constructor(type, init = {}) {
                this.type = type;
                this.detail = init.detail;
            }
        };
    }
}

/** Fire the click listener the commit-then-act wrapper attached to a button. */
function click(btn) {
    const listeners = btn._listeners.click || [];
    assert.ok(listeners.length > 0, 'expected a click listener on the tray button');
    for (const fn of [...listeners]) fn({ stopPropagation() {}, preventDefault() {} });
}

afterEach(() => {
    delete globalThis.document;
    delete globalThis.window;
    delete globalThis.localStorage;
});


describe('note media tray toggles', () => {
    it('repaints every mounted surface from item state', async () => {
        const board = makeTray('note-1');
        const modal = makeTray('note-1');
        const otherNote = makeEl('button', { noteId: 'note-2' });
        installGlobals([board.drawBtn, modal.drawBtn, otherNote], []);

        const { syncNoteMediaToggles } = await import('../js/noteQuickActions.js');
        syncNoteMediaToggles({ id: 'note-1', canvas: { pages: [] }, canvasHidden: false });

        for (const [label, btn] of [['board', board.drawBtn], ['modal', modal.drawBtn]]) {
            assert.equal(btn.classList.contains('is-active'), true, `${label} toggle is active`);
            assert.equal(btn.attrs.title, 'Hide note canvas');
            assert.equal(btn.attrs['aria-pressed'], 'true');
            assert.equal(btn.attrs['aria-label'], 'Hide note canvas');
        }
        // Other notes' trays are untouched by the sweep.
        assert.equal(otherNote.classList.contains('is-active'), false);
        assert.equal(otherNote.attrs.title, undefined);
    });

    it('re-activating the canvas from the modal repaints the board card pencil', async () => {
        const board = makeTray('note-1');
        const modal = makeTray('note-1');
        installGlobals([board.drawBtn, modal.drawBtn], [board.plannerBtn, modal.plannerBtn]);

        const { bindNoteQuickActions } = await import('../js/noteQuickActions.js');
        // A saved drawing the user had hidden — canvas doc present, hidden.
        const item = {
            id: 'note-1',
            title: 'T',
            content: 'body',
            attachments: [],
            canvas: { version: 2, pages: [{ id: 'p', strokes: [{ id: 's1' }] }], activePageId: 'p' },
            canvasHidden: true
        };
        bindNoteQuickActions(board.mount, item, { surface: 'board', ui: {}, card: board.mount });
        bindNoteQuickActions(modal.mount, item, {
            surface: 'modal',
            ui: {},
            editor: { syncActiveItemFromDom() {} }
        });

        // The board tray is painted from the hidden state by the markup builder.
        assert.equal(board.drawBtn.classList.contains('is-active'), false);

        click(modal.drawBtn);

        assert.equal(item.canvasHidden, false, 'canvas is re-activated on the shared item');
        assert.equal(board.drawBtn.classList.contains('is-active'), true,
            'board card pencil must go active without a card re-render');
        assert.equal(board.drawBtn.attrs.title, 'Hide note canvas');
        assert.equal(board.drawBtn.attrs['aria-pressed'], 'true');
        assert.equal(modal.drawBtn.classList.contains('is-active'), true);

        // Hiding again must clear the card toggle too (strip returns to hover-only).
        click(modal.drawBtn);
        assert.equal(item.canvasHidden, true);
        assert.equal(board.drawBtn.classList.contains('is-active'), false);
        assert.equal(board.drawBtn.attrs.title, 'Show note canvas');
    });

    it('planner toggle keeps the board card tray in step', async () => {
        const board = makeTray('note-1');
        const modal = makeTray('note-1');
        installGlobals([board.drawBtn, modal.drawBtn], [board.plannerBtn, modal.plannerBtn]);

        const { bindNoteQuickActions } = await import('../js/noteQuickActions.js');
        const item = {
            id: 'note-1',
            title: 'T',
            content: 'body',
            attachments: [],
            planner: { sheet: { cells: [] } },
            plannerHidden: true
        };
        bindNoteQuickActions(board.mount, item, { surface: 'board', ui: {}, card: board.mount });
        bindNoteQuickActions(modal.mount, item, {
            surface: 'modal',
            ui: {},
            editor: { syncActiveItemFromDom() {} }
        });

        click(modal.plannerBtn);
        assert.equal(item.plannerHidden, false);
        assert.equal(board.plannerBtn.classList.contains('is-active'), true);
        assert.equal(board.plannerBtn.attrs.title, 'Hide planner');

        click(modal.plannerBtn);
        assert.equal(item.plannerHidden, true);
        assert.equal(board.plannerBtn.classList.contains('is-active'), false);
        assert.equal(board.plannerBtn.attrs.title, 'Show planner');
    });

});

