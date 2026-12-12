/** @module {"owns":"queries against the rendered step list - which rows are currently visible and whether a row is a collapsed group", "related":["noteSurfaceChecklist.js","noteSurfaceChecklist/collapse.js","noteSurfaceChecklist/drag.js"]} */

import { getChecklistCollapsedKeys, getChecklistDoneCollapsed } from './collapse.js';

export function getActiveRows(root = document) {
    if (!root) return [];
    const collapsed = getChecklistCollapsedKeys();
    const doneCollapsed = getChecklistDoneCollapsed();
    const rows = [];
    const allRows = root.querySelectorAll('.step-row--display');
    allRows.forEach((row) => {
        const stepId = row.dataset.stepId;
        if (!stepId) return;
        const isDone = row.classList.contains('step-row--done');
        const isCollapsedGroup = isCollapsedGroupRow(row, collapsed);
        const isCollapsedDone = isDone && doneCollapsed[row.dataset.itemId];
        if (!isCollapsedGroup && !isCollapsedDone) {
            rows.push(row);
        }
    });
    return rows;
}

export function isCollapsedGroupRow(row, collapsedKeys) {
    const itemId = row.dataset.itemId;
    const stepId = row.dataset.stepId;
    if (!itemId || !stepId) return false;
    const key = `${itemId}:${stepId}`;
    return !!collapsedKeys[key];
}
