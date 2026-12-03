// test/noteSurfaceQuickActions.test.js
// Characterization tests for js/noteSurfaceHtml/quickActions.js — the toolbar
// every board card, modal editor and popout window renders.
//
// The string is a contract with noteQuickActions.js (which binds by class), so
// the assertions here are about which button classes exist on which surface —
// a missing `card-act--planner` is a feature that silently stops opening.
//
// Run with: npm test  (node --test test/)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

const MODULE = '../js/noteSurfaceHtml/quickActions.js';
const board = (item = {}, opts = {}) => import(MODULE).then((m) => m.buildNoteQuickActionsHtml(item, opts));

const has = (html, cls) => html.includes(`card-act--${cls}`);

describe('note quick actions · board surface', () => {
    it('renders the full board toolbar with a toggle, not a close button', async () => {
        const html = await board({ id: 'n1' });

        assert.match(html, /class="card-actions" data-action-count="14" data-surface="board"/);
        for (const cls of ['popout', 'draw', 'planner', 'focus', 'cal', 'emoji', 'copy',
            'note-package', 'pin', 'color', 'surface', 'attach', 'hide', 'edit', 'toggle']) {
            assert.ok(has(html, cls), `board toolbar is missing ${cls}`);
        }
        assert.match(html, /class="card-act card-act--toggle" title="Expand note"/);
        assert.equal(has(html, 'close'), false, 'no modal close button on the board');
        assert.equal(html.includes('modal-card-actions'), false);
    });

    it('offers MagicFocus on a note without a planner', async () => {
        // MagicFocus used to be planner-gated, which hid the toggle on most notes.
        const plain = await board({ id: 'n1' });
        assert.ok(has(plain, 'focus'), 'a planner-less board note still offers magicFocus');
        assert.match(plain, /class="card-act card-act--focus" data-note-id="n1" title="Open magicFocus" aria-label="Open magicFocus" aria-pressed="false"/);

        // Hiding the planner must not take the toggle away either.
        const hidden = await board({ id: 'n1', planner: { columns: {} }, plannerHidden: true });
        assert.ok(has(hidden, 'focus'));
        assert.match(hidden, /class="card-act card-act--planner" data-note-id="n1" title="Show planner"/, 'the planner toggle reports hidden');
    });

    it('follows the expanded state and the spatial tile size', async () => {
        assert.match(await board({}, { isExpanded: true }), /title="Collapse note"/);

        const small = await board({}, { spatialTile: true, tileW: 65, tileH: 32 });
        assert.match(small, /class="card-act card-act--toggle" title="Expand"/);

        const large = await board({}, { spatialTile: true, tileW: 196, tileH: 131 });
        assert.match(large, /title="Collapse to small"/);
    });

    it('adds a drag handle only when the card is draggable and unpinned', async () => {
        const draggable = await board({}, { showDrag: true });
        assert.ok(has(draggable, 'drag'));
        assert.match(draggable, /data-action-count="15"/);

        const pinned = await board({}, { showDrag: true, pinned: true });
        assert.equal(has(pinned, 'drag'), false, 'a pinned card cannot be dragged');
        assert.match(pinned, /card-act--pin is-active" title="Unpin position \(locks drag\)" aria-label="Unpin position \(locks drag\)" aria-pressed="true"/);
    });

    it('reports the surface material pinned on the note', async () => {
        // No override: the button carries an empty value and the plain title.
        const plain = await board({ id: 'n1' });
        assert.match(plain, /class="card-act card-act--surface" data-note-id="n1" data-card-surface="" title="Background material"/);

        const wood = await board({ id: 'n1', cardSurface: 'wood' });
        assert.match(wood, /class="card-act card-act--surface is-active" data-note-id="n1" data-card-surface="wood" title="Background material: Wooden desk"/);

        // "none" is an explicit opt-out, not "inherit".
        const none = await board({ id: 'n1', cardSurface: 'none' });
        assert.match(none, /card-act--surface is-active" data-note-id="n1" data-card-surface="none"/);

        // Unknown ids must degrade to "follow the app default".
        const junk = await board({ id: 'n1', cardSurface: 'not-a-material' });
        assert.match(junk, /data-card-surface=""/);
    });

    it('counts attachments into the attach button', async () => {
        const none = await board({ id: 'n1' });
        assert.match(none, /class="card-act card-act--attach" title="Attach media" aria-label="Attach media" aria-pressed="false"/);

        const two = await board({ id: 'n1', attachments: [{ mediaId: 'm1' }, { mediaId: 'm2' }, { mediaId: 'm1' }] });
        assert.match(two, /class="card-act card-act--attach is-active" title="Attach media \(2\)"/, 'duplicates collapse');
        assert.match(two, /aria-pressed="true"/);
    });
});

describe('note quick actions · modal and popout surfaces', () => {
    it('swaps the toggle for a close button in the modal editor', async () => {
        const html = await board({ id: 'n1' }, { surface: 'modal', showArchive: true });

        assert.match(html, /data-surface="modal"/);
        assert.ok(html.includes('modal-card-actions'));
        assert.match(html, /class="card-act card-act--close" id="modal-close-btn" title="Show on board"/);
        assert.match(html, /id="modal-archive-btn"/, 'archive button precedes the toolbar');
        assert.equal(has(html, 'pin'), false, 'a modal card has no pinned position');
        assert.ok(has(html, 'drag'), 'modal notes are draggable onto the board');
    });

    it('drops the board-only actions inside a popout window', async () => {
        const html = await board({ id: 'n1' }, { surface: 'popout' });

        assert.match(html, /data-surface="popout" data-action-count|data-action-count="8" data-surface="popout"/);
        for (const cls of ['popout', 'draw', 'planner', 'focus', 'pin', 'hide', 'edit', 'drag', 'toggle']) {
            assert.equal(has(html, cls), false, `popout toolbar should not render ${cls}`);
        }
        assert.ok(has(html, 'window-size'), 'popout collapses its own window instead');
        assert.ok(has(html, 'emoji') && has(html, 'copy') && has(html, 'attach'));
    });

    it('keeps the focus toggle in the modal and the focus header', async () => {
        // The modal editor hands the note to Focus, so it needs the toggle.
        const modal = await board({ id: 'n1' }, { surface: 'modal' });
        assert.ok(has(modal, 'focus'));

        // magicFocus/render.js inserts its layout-settings cog *after* this
        // button, so the focus surface header must keep rendering it.
        const focus = await board({ id: 'n1' }, { surface: 'focus' });
        assert.ok(has(focus, 'focus'));
        assert.match(focus, /card-act--focus is-active/);
    });

    it('marks a popped-out board note with the pop-in action', async () => {
        const html = await board({ id: 'n1' }, { poppedOut: true });

        assert.match(html, /class="card-act card-act--popin" title="Pop in \(return note to board\)"/);
        assert.match(html, /data-action-count="15"/, 'the pop-in button counts');
        assert.match(html, /card-act--popout is-active" data-note-id="n1" title="Focus popout window"/);
    });
});

// The toolbar moved to js/noteSurfaceHtml/quickActions.js. noteSurface.js and
// magicFocus.js render through the facade, so the function has to be the same
// object there — a wrapper would silently drop the surface options.
describe('note quick actions · module boundary', () => {
    it('re-exports buildNoteQuickActionsHtml as the very same object', async () => {
        const quick = await import(MODULE);
        const facade = await import('../js/noteSurfaceHtml.js');

        assert.equal(typeof quick.buildNoteQuickActionsHtml, 'function');
        assert.equal(facade.buildNoteQuickActionsHtml, quick.buildNoteQuickActionsHtml);
    });
});
