/** @module {"owns":"note highlight palette UI and range wrapping", "related":["richText.js","noteSurfaceMutations.js"], "events":[]} */
import { HIGHLIGHT_TOKENS } from './richText.js';
import { syncInlineFieldToItem, emitItemMutation } from './noteSurfaceMutations.js';

// v1 scope: the note content field and checklist step text. The title is
// deliberately excluded (see docs/notes.md work notes).
const TARGET_FIELD_SEL = '[data-field="content"], [data-field="step-text"]';
const TARGET_FIELD_CLASS = 'rich-text--edit';

let popoverEl = null;
let pending = null; // { el, range } | { el, mark }
const boundRoots = new Set();
const itemByRoot = new Map();

function isTargetField(el) {
    return !!el && el.matches?.(TARGET_FIELD_SEL) && el.classList.contains(TARGET_FIELD_CLASS);
}

function getTargetFields() {
    return Array.from(document.querySelectorAll(TARGET_FIELD_SEL)).filter(isTargetField);
}

function hidePopover() {
    if (popoverEl) {
        popoverEl.classList.add('is-hidden');
    }
}

function showPopover(el, anchorRect) {
    if (!popoverEl) {
        popoverEl = document.createElement('div');
        popoverEl.className = 'note-highlight-popover';
        popoverEl.setAttribute('role', 'group');
        popoverEl.setAttribute('aria-label', 'Note text highlight options');
        document.body.appendChild(popoverEl);
        const row = document.createElement('div');
        row.className = 'note-highlight-row';
        for (const token of HIGHLIGHT_TOKENS) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'note-highlight-dot';
            btn.dataset.hl = token;
            btn.title = `Highlight ${token}`;
            btn.setAttribute('aria-label', `Highlight ${token}`);
            row.appendChild(btn);
        }
        const clear = document.createElement('button');
        clear.type = 'button';
        clear.className = 'note-highlight-clear';
        clear.textContent = 'Clear';
        clear.title = 'Remove highlight';
        clear.setAttribute('aria-label', 'Remove highlight');
        popoverEl.appendChild(row);
        popoverEl.appendChild(clear);
        for (const btn of popoverEl.querySelectorAll('.note-highlight-dot')) {
            btn.addEventListener('click', () => applyHighlight(el, btn.dataset.hl));
        }
        clear.addEventListener('click', () => applyHighlight(el, null));
    }
    popoverEl.classList.remove('is-hidden');
    positionPopover(popoverEl, anchorRect);
}

function positionPopover(pop, rect) {
    if (!rect) return;
    const gap = 8;
    const margin = 8;
    const popW = pop.offsetWidth;
    const popH = pop.offsetHeight;
    let top = rect.bottom + gap;
    let left = rect.right - popW;
    if (top + popH > window.innerHeight - margin) {
        top = rect.top - popH - gap;
    }
    left = Math.max(margin, Math.min(left, window.innerWidth - popW - margin));
    top = Math.max(margin, top);
    pop.style.top = `${top}px`;
    pop.style.left = `${left}px`;
}

function unwrapNode(node) {
    if (!node.parentNode) return false;
    const parent = node.parentNode;
    const frag = document.createDocumentFragment();
    while (node.firstChild) frag.appendChild(node.firstChild);
    parent.replaceChild(frag, node);
    return true;
}

function unwrapMarksInRange(el, range) {
    const marks = Array.from(el.querySelectorAll('mark[data-hl]'));
    let changed = false;
    for (const mark of marks) {
        if (range.intersectsNode(mark) && unwrapNode(mark)) changed = true;
    }
    return changed;
}

function wrapRangeWithMark(el, range, token) {
    unwrapMarksInRange(el, range);
    const frag = range.extractContents();
    if (!frag.childNodes.length) return false;
    const mark = document.createElement('mark');
    mark.setAttribute('data-hl', token);
    mark.appendChild(frag);
    range.insertNode(mark);
    const sel = window.getSelection();
    if (sel) {
        const newRange = document.createRange();
        try {
            newRange.selectNodeContents(mark);
        } catch { /* ignore */ }
        sel.removeAllRanges();
        sel.addRange(newRange);
    }
    return true;
}

function findEnclosingMark(el) {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return null;
    let node = sel.anchorNode;
    while (node) {
        if (node.nodeType === Node.ELEMENT_NODE) {
            if (node.matches?.('mark[data-hl]')) return node;
            if (el.contains(node)) break;
        }
        node = node.parentNode;
    }
    return null;
}

function resolveSelectionTarget() {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return null;
    const range = sel.getRangeAt(0);
    if (range.collapsed) return null;
    for (const el of getTargetFields()) {
        if (el.contains(range.commonAncestorContainer)) {
            return { el, range };
        }
    }
    return null;
}

function checkSelection() {
    const target = resolveSelectionTarget();
    if (target) {
        pending = target;
        const rect = target.range.getBoundingClientRect();
        if (rect) showPopover(target.el, rect);
        return;
    }
    // Collapsed selection: if the caret sits inside a highlight, keep the
    // palette so clicking a color recolors that mark.
    for (const el of getTargetFields()) {
        const mark = findEnclosingMark(el);
        if (mark) {
            pending = { el, mark };
            const rect = mark.getBoundingClientRect();
            if (rect) showPopover(el, rect);
            return;
        }
    }
    hidePopover();
}

function commitFieldChange(el) {
    const root = el?.closest?.('.editor-note-shell');
    const item = itemByRoot.get(root) || null;
    if (!el || !item) return;
    // Capture the pre-change snapshot for undo, like scheduleDesktopAutoSave.
    const beforeItem = JSON.parse(JSON.stringify(item));
    syncInlineFieldToItem(el, item);
    emitItemMutation(item, {
        preserveView: true,
        beforeItem,
        mergeKey: `${item.id}:highlight`,
        mergeWindow: false
    });
}

function applyHighlight(el, token) {
    let changed = false;
    if (pending) {
        if (token === null) {
            if (pending.mark) {
                if (unwrapNode(pending.mark)) changed = true;
            } else if (pending.range) {
                changed = unwrapMarksInRange(el, pending.range);
            } else {
                el.querySelectorAll('mark[data-hl]').forEach((m) => { unwrapNode(m); });
            }
        } else if (pending.mark) {
            if (pending.mark.getAttribute('data-hl') !== token) {
                pending.mark.setAttribute('data-hl', token);
                changed = true;
            }
        } else if (pending.range) {
            if (wrapRangeWithMark(el, pending.range, token)) changed = true;
        } else {
            const mark = findEnclosingMark(el);
            if (mark && mark.getAttribute('data-hl') !== token) {
                mark.setAttribute('data-hl', token);
                changed = true;
            }
        }
    }
    hidePopover();
    if (el && changed) commitFieldChange(el);
}

function maybeShowForField(el) {
    checkSelection();
}

/**
 * Bind the highlight palette to the note fields rooted at `root` (the note
 * shell). Only the content field and checklist step-text fields are bound.
 * @param {HTMLElement} root
 * @param {object|null} item
 */
export function initNoteHighlightPalette(root, item) {
    if (!root) return;
    if (boundRoots.has(root)) return; // already bound
    boundRoots.add(root);
    itemByRoot.set(root, item || null);
    const fields = Array.from(root.querySelectorAll(TARGET_FIELD_SEL)).filter(isTargetField);
    for (const el of fields) {
        el.addEventListener('mouseup', () => maybeShowForField(el));
        el.addEventListener('keyup', () => maybeShowForField(el));
    }
    document.addEventListener('selectionchange', () => {
        checkSelection();
    });
    document.addEventListener('pointerdown', (e) => {
        if (popoverEl && !popoverEl.contains(e.target)
            && !getTargetFields().some((el) => el.contains(e.target))) {
            hidePopover();
        }
    });
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') hidePopover();
    });
}
