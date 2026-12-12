// test/noteSurfaceChecklistCollapse.test.js
// Characterization tests for js/noteSurfaceChecklist/collapse.js — the
// localStorage-backed "which groups are collapsed" state and the
// expand/collapse-all toolbar.
//
// The behaviour here that is easy to break and hard to see in a browser:
// reopening a group *deletes* its key instead of storing false, so the JSON
// blob does not grow a key per group the user ever opened. Ancestor expansion
// likewise deletes the real `<itemId>:<ancestorStepId>` keys.
//
// Run with: npm test  (node --test)
import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear()
};

const {
    getChecklistCollapsedKeys,
    getChecklistDoneCollapsed,
    isChecklistDoneSectionCollapsed,
    toggleChecklistDoneSection,
    getChecklistCollapsibleKeys,
    checklistGroupsAnyExpanded,
    collapseAllChecklistGroups,
    expandAllChecklistGroups,
    toggleChecklistExpandCollapseAll,
    buildChecklistExpandCollapseAllHtml,
    isChecklistGroupCollapsed,
    expandChecklistAncestorsForStep,
    clearChecklistGroupCollapsed
} = await import('../js/noteSurfaceChecklist/collapse.js');

const COLLAPSED = 'matrix_checklist_collapsed';
const DONE = 'matrix_checklist_done_collapsed';

// item: one parent with one child, plus a leaf.
const item = (over = {}) => ({
    id: 'i1',
    steps: [
        { id: 'p1', text: 'Groceries', level: 0 },
        { id: 'c1', text: 'Milk', level: 1 },
        { id: 'l1', text: 'Call mum', level: 0 }
    ],
    ...over
});

beforeEach(() => {
    localStorage.clear();
});

describe('checklist collapse · stored state', () => {
    it('starts empty', () => {
        assert.deepEqual(getChecklistCollapsedKeys(), {});
        assert.deepEqual(getChecklistDoneCollapsed(), {});
    });

    it('reads the persisted blob', () => {
        localStorage.setItem(COLLAPSED, JSON.stringify({ 'i1:p1': true }));

        assert.deepEqual(getChecklistCollapsedKeys(), { 'i1:p1': true });
        assert.equal(isChecklistGroupCollapsed('i1', 'p1'), true);
        assert.equal(isChecklistGroupCollapsed('i1', 'c1'), false);
    });

    it('survives a corrupt blob instead of throwing', () => {
        localStorage.setItem(COLLAPSED, '{not json');
        localStorage.setItem(DONE, 'also not json');

        assert.deepEqual(getChecklistCollapsedKeys(), {});
        assert.deepEqual(getChecklistDoneCollapsed(), {});
    });
});

describe('checklist collapse · done section', () => {
    it('is open by default', () => {
        assert.equal(isChecklistDoneSectionCollapsed('i1'), false);
    });

    it('toggles closed and back', () => {
        toggleChecklistDoneSection('i1');
        assert.equal(isChecklistDoneSectionCollapsed('i1'), true);

        toggleChecklistDoneSection('i1');
        assert.equal(isChecklistDoneSectionCollapsed('i1'), false);
    });

    it('deletes the key when reopening so the blob stays small', () => {
        toggleChecklistDoneSection('i1');
        toggleChecklistDoneSection('i1');

        assert.deepEqual(getChecklistDoneCollapsed(), {});
    });

    it('keys per item', () => {
        toggleChecklistDoneSection('i1');

        assert.equal(isChecklistDoneSectionCollapsed('i1'), true);
        assert.equal(isChecklistDoneSectionCollapsed('i2'), false);
    });

describe('checklist collapse · collapsible groups', () => {
    it('lists only steps that have children', () => {
        assert.deepEqual(getChecklistCollapsibleKeys(item()), ['i1:p1']);
    });

    it('covers completed groups too', () => {
        const done = item({
            steps: [
                { id: 'p2', text: 'Done parent', level: 0, completed: true },
                { id: 'c2', text: 'Done child', level: 1, completed: true }
            ]
        });

        assert.ok(getChecklistCollapsibleKeys(done).includes('i1:p2'));
    });

    it('returns nothing without an item id', () => {
        assert.deepEqual(getChecklistCollapsibleKeys({ steps: [] }), []);
        assert.deepEqual(getChecklistCollapsibleKeys(null), []);
    });

    it('is "any expanded" only while at least one group is open', () => {
        assert.equal(checklistGroupsAnyExpanded(item()), true);

        collapseAllChecklistGroups(item());
        assert.equal(checklistGroupsAnyExpanded(item()), false);

        expandAllChecklistGroups(item());
        assert.equal(checklistGroupsAnyExpanded(item()), true);
    });

    it('collapse-all writes every collapsible key', () => {
        collapseAllChecklistGroups(item());

        assert.deepEqual(getChecklistCollapsedKeys(), { 'i1:p1': true });
        assert.equal(isChecklistGroupCollapsed('i1', 'p1'), true);
    });

    it('expand-all clears them again', () => {
        collapseAllChecklistGroups(item());
        expandAllChecklistGroups(item());

        assert.deepEqual(getChecklistCollapsedKeys(), {});
    });

    it('the toolbar toggle flips whichever way the surface currently is', () => {
        toggleChecklistExpandCollapseAll(item());
        assert.equal(checklistGroupsAnyExpanded(item()), false);

        toggleChecklistExpandCollapseAll(item());
        assert.equal(checklistGroupsAnyExpanded(item()), true);
    });

    it('re-expands the ancestors of a deep step via their real collapse keys', () => {
        // Keys are `<itemId>:<ancestorStepId>` — the old implementation deleted
        // fictional `ancestor_<n>` keys and never actually expanded anything.
        localStorage.setItem(COLLAPSED, JSON.stringify({ 'i1:top': true, 'i1:mid': true, 'i1:other': true }));
        const deep = item({
            steps: [
                { id: 'top', text: 'top', level: 0 },
                { id: 'mid', text: 'mid', level: 1 },
                { id: 'deep', text: 'deep', level: 2 },
                { id: 'other', text: 'other', level: 0 }
            ]
        });

        expandChecklistAncestorsForStep(deep, 'deep');

        // Ancestors open; the step itself and unrelated groups are untouched.
        assert.deepEqual(getChecklistCollapsedKeys(), { 'i1:other': true });
    });

    it('does not write when no ancestor is collapsed', () => {
        const deep = item({
            steps: [
                { id: 'top', text: 'top', level: 0 },
                { id: 'deep', text: 'deep', level: 1 }
            ]
        });

        expandChecklistAncestorsForStep(deep, 'deep');

        assert.equal(localStorage.getItem(COLLAPSED), null);
    });

    it('clearChecklistGroupCollapsed deletes only that group key', () => {
        localStorage.setItem(COLLAPSED, JSON.stringify({ 'i1:p1': true, 'i1:c1': true }));

        clearChecklistGroupCollapsed('i1', 'p1');
        assert.deepEqual(getChecklistCollapsedKeys(), { 'i1:c1': true });

        // Clearing an already-open group is a no-op (no rewrite).
        clearChecklistGroupCollapsed('i1', 'p1');
        assert.deepEqual(getChecklistCollapsedKeys(), { 'i1:c1': true });
    });
});

describe('checklist collapse · toolbar markup', () => {
    it('renders nothing when the checklist has no groups', () => {
        const flat = { id: 'i1', steps: [{ id: 'l1', text: 'flat', level: 0 }] };

        assert.equal(buildChecklistExpandCollapseAllHtml(flat), '');
        assert.equal(buildChecklistExpandCollapseAllHtml(null), '');
    });

    it('offers "collapse all" while a group is open', () => {
        const html = buildChecklistExpandCollapseAllHtml(item());

        assert.match(html, /checklist-expand-collapse-all-btn/);
        assert.match(html, /title="Collapse all checklist groups"/);
    });

    it('offers "expand all" once every group is shut', () => {
        collapseAllChecklistGroups(item());

        assert.match(buildChecklistExpandCollapseAllHtml(item()), /title="Expand all checklist groups"/);
    });
});

});
