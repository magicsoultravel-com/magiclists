/** @module {"owns":"which checklist groups are collapsed - the localStorage-backed state and the expand/collapse-all toolbar", "related":["noteSurfaceChecklist.js","noteSurfaceChecklist/targeting.js","noteSurfaceChecklist/drag.js","checklistSteps.js"]} */
import { ACTION_ICONS } from '../icons.js';
import { escapeHTML } from '../domEscape.js';
import { findStepParentIndex, partitionChecklistSteps, checklistHasIndentations, stepHasDescendants, buildCompletedChecklistRows } from '../checklistSteps.js';

export function getChecklistCollapsedKeys() {
    try {
        return JSON.parse(localStorage.getItem('matrix_checklist_collapsed') || '{}');
    } catch {
        return {};
    }
}

export function getChecklistDoneCollapsed() {
    try {
        return JSON.parse(localStorage.getItem('matrix_checklist_done_collapsed') || '{}');
    } catch {
        return {};
    }
}

export function isChecklistDoneSectionCollapsed(itemId) {
    return !!getChecklistDoneCollapsed()[itemId];
}

export function toggleChecklistDoneSection(itemId) {
    const collapsed = getChecklistDoneCollapsed();
    collapsed[itemId] = !collapsed[itemId];
    if (!collapsed[itemId]) delete collapsed[itemId];
    localStorage.setItem('matrix_checklist_done_collapsed', JSON.stringify(collapsed));
}

export function getChecklistCollapsibleKeys(item) {
    if (!item?.id) return [];
    const { active, done } = partitionChecklistSteps(item.steps || []);
    const keys = new Set();
    // Collect collapsible groups per section, so completed groups stay
    // collapseable and the expand/collapse-all toolbar covers them too.
    const collectCollapsible = (list) => {
        list.forEach((step, index) => {
            if (!stepHasDescendants(list, index)) return;
            keys.add(`${item.id}:${step.id}`);
        });
    };
    collectCollapsible(active);
    collectCollapsible(done);
    // Ghost groups (open parents shown above their completed children) also
    // collapse via the shared step key.
    buildCompletedChecklistRows(item.steps, item.id, {})
        .forEach((row) => {
            if (row.isGhost && row.hasKids) keys.add(row.collapseKey);
        });
    return [...keys];
}

export function checklistGroupsAnyExpanded(item) {
    const collapsed = getChecklistCollapsedKeys();
    return getChecklistCollapsibleKeys(item).some((key) => !collapsed[key]);
}

export function collapseAllChecklistGroups(item) {
    const collapsed = getChecklistCollapsedKeys();
    getChecklistCollapsibleKeys(item).forEach((key) => {
        collapsed[key] = true;
    });
    localStorage.setItem('matrix_checklist_collapsed', JSON.stringify(collapsed));
}

export function expandAllChecklistGroups(item) {
    const collapsed = getChecklistCollapsedKeys();
    getChecklistCollapsibleKeys(item).forEach((key) => {
        delete collapsed[key];
    });
    localStorage.setItem('matrix_checklist_collapsed', JSON.stringify(collapsed));
}

export function toggleChecklistExpandCollapseAll(item) {
    if (checklistGroupsAnyExpanded(item)) {
        collapseAllChecklistGroups(item);
    } else {
        expandAllChecklistGroups(item);
    }
}

export function buildChecklistExpandCollapseAllHtml(item) {
    if (!item?.id || !checklistHasIndentations(item.steps)) return '';
    const collapsibleKeys = getChecklistCollapsibleKeys(item);
    if (collapsibleKeys.length === 0) return '';
    const collapsed = getChecklistCollapsedKeys();
    const anyExpanded = collapsibleKeys.some((key) => !collapsed[key]);
    const label = anyExpanded ? 'Collapse all checklist groups' : 'Expand all checklist groups';
    const icon = anyExpanded ? ACTION_ICONS.collapseAll : ACTION_ICONS.expandAll;
    return `<div class="checklist-toolbar">
            <button type="button" class="card-act checklist-expand-collapse-all-btn" title="${escapeHTML(label).replace(/"/g, "")}" aria-label="${escapeHTML(label).replace(/"/g, "")}">${icon}</button>
        </div>`;
}

export function isChecklistGroupCollapsed(itemId, stepId) {
    const collapsed = getChecklistCollapsedKeys();
    return !!collapsed[`${itemId}:${stepId}`];
}

const COLLAPSED_STORAGE_KEY = 'matrix_checklist_collapsed';

/** Delete one group's collapsed key (a no-op when it was already expanded). */
export function clearChecklistGroupCollapsed(itemId, stepId) {
    if (!itemId || !stepId) return;
    const collapsed = getChecklistCollapsedKeys();
    const key = `${itemId}:${stepId}`;
    if (!collapsed[key]) return;
    delete collapsed[key];
    localStorage.setItem(COLLAPSED_STORAGE_KEY, JSON.stringify(collapsed));
}

/**
 * Expand every ancestor group of a step by deleting their real collapse keys
 * (`<itemId>:<ancestorStepId>`), walking the parent chain derived from levels
 * so it also works on legacy steps without a stored parentId.
 */
export function expandChecklistAncestorsForStep(item, stepId) {
    if (!item?.id || !item.steps) return;
    const collapsed = getChecklistCollapsedKeys();
    let changed = false;
    let idx = item.steps.findIndex((s) => s.id === stepId);
    while (idx >= 0) {
        idx = findStepParentIndex(item.steps, idx);
        if (idx < 0) break;
        const key = `${item.id}:${item.steps[idx].id}`;
        if (collapsed[key]) {
            delete collapsed[key];
            changed = true;
        }
    }
    if (changed) {
        localStorage.setItem(COLLAPSED_STORAGE_KEY, JSON.stringify(collapsed));
    }
}
