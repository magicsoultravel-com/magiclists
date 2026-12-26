/** @module {"owns":"note highlight palette UI and range wrapping", "related":["richText.js","noteSurfaceMutations.js","popoverPosition.js","icons.js"], "events":[]} */
import { HIGHLIGHT_TOKENS } from './richText.js';
import { syncInlineFieldToItem, emitItemMutation } from './noteSurfaceMutations.js';
import { positionPopoverAboveRect } from './popoverPosition.js';
import { CARD_ICONS, FORMAT_ICONS } from './icons.js';

// v1 scope: the note content field and checklist step text. The title is
// deliberately excluded (see docs/notes.md work notes).
const TARGET_FIELD_SEL = '[data-field="content"], [data-field="step-text"]';
const TARGET_FIELD_CLASS = 'rich-text--edit';

let popoverEl = null;
let triggerEl = null;
let pending = null; // { el, range } — range is a clone, detached from the live selection
const itemByRoot = new WeakMap();
const boundDocs = new WeakSet();
const pointerDownDocs = new WeakSet();
const selectionFrames = new WeakMap();

function isTargetField(el) {
    return !!el && el.matches?.(TARGET_FIELD_SEL) && el.classList.contains(TARGET_FIELD_CLASS);
}

function popoverOpen() {
    return !!popoverEl && !popoverEl.classList.contains('is-hidden');
}

function hidePopover() {
    pending = null;
    if (!popoverEl) return;
    popoverEl.classList.add('is-hidden');
    popoverEl.classList.remove('is-open');
    triggerEl?.setAttribute('aria-expanded', 'false');
}

function buildPopover(doc) {
    popoverEl = doc.createElement('div');
    popoverEl.className = 'note-highlight-popover';
    popoverEl.setAttribute('role', 'group');
    popoverEl.setAttribute('aria-label', 'Note text highlight options');

    // Collapsed: one circle. Hover / focus / click rolls the single row out.
    triggerEl = doc.createElement('button');
    triggerEl.type = 'button';
    triggerEl.className = 'note-highlight-trigger';
    triggerEl.title = 'Highlight options';
    triggerEl.setAttribute('aria-label', 'Highlight options');
    triggerEl.setAttribute('aria-haspopup', 'true');
    triggerEl.setAttribute('aria-expanded', 'false');
    triggerEl.innerHTML = FORMAT_ICONS.highlighter;
    popoverEl.appendChild(triggerEl);

    const row = doc.createElement('div');
    row.className = 'note-highlight-row';
    for (const token of HIGHLIGHT_TOKENS) {
        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.className = 'note-highlight-dot';
        btn.dataset.hl = token;
        btn.title = `Highlight ${token}`;
        btn.setAttribute('aria-label', `Highlight ${token}`);
        btn.addEventListener('click', () => applyHighlight(token));
        row.appendChild(btn);
    }
    const clear = doc.createElement('button');
    clear.type = 'button';
    clear.className = 'note-highlight-clear';
    clear.title = 'Remove highlight';
    clear.setAttribute('aria-label', 'Remove highlight');
    clear.innerHTML = CARD_ICONS.close;
    clear.addEventListener('click', () => applyHighlight(null));
    row.appendChild(clear);
    popoverEl.appendChild(row);

    triggerEl.addEventListener('click', () => {
        const open = popoverEl.classList.toggle('is-open');
        triggerEl.setAttribute('aria-expanded', String(open));
    });
    // Keep the document selection alive so extractContents wraps the right range.
    popoverEl.addEventListener('pointerdown', (e) => e.preventDefault());
    doc.body.appendChild(popoverEl);
}

function showPopover(doc, rect) {
    if (!popoverEl || popoverEl.ownerDocument !== doc) {
        popoverEl?.remove();
        triggerEl = null;
        buildPopover(doc);
    }
    popoverEl.classList.remove('is-hidden');
    positionPopoverAboveRect(popoverEl, rect);
}

function unwrapNode(node) {
    if (!node.parentNode) return false;
    const parent = node.parentNode;
    const doc = node.ownerDocument || document;
    const frag = doc.createDocumentFragment();
    while (node.firstChild) frag.appendChild(node.firstChild);
    parent.replaceChild(frag, node);
    return true;
}

// A mark is "inside" the range when its rect is contained in the range's
// rect (tolerant to sub-pixel differences). This is deterministic and does
// not depend on Range.intersectsNode boundary quirks.
export function rectContainsRect(outer, inner) {
    return inner.left >= outer.left - 1 && inner.right <= outer.right + 1
        && inner.top >= outer.top - 1 && inner.bottom <= outer.bottom + 1;
}

function unwrapMarksInsideRange(el, range) {
    let changed = false;
    for (const mark of Array.from(el.querySelectorAll('mark[data-hl]'))) {
        if (rectContainsRect(range.getBoundingClientRect(), mark.getBoundingClientRect())
            && unwrapNode(mark)) changed = true;
    }
    return changed;
}

function wrapRangeWithMark(el, range, token) {
    const doc = el.ownerDocument || document;
    unwrapMarksInsideRange(el, range);
    const frag = range.extractContents();
    if (!frag.childNodes.length) return false;
    const mark = doc.createElement('mark');
    mark.setAttribute('data-hl', token);
    mark.appendChild(frag);
    range.insertNode(mark);
    const sel = doc.getSelection ? doc.getSelection() : doc.defaultView?.getSelection?.();
    if (sel) {
        const newRange = doc.createRange();
        try {
            newRange.selectNodeContents(mark);
        } catch { /* ignore */ }
        sel.removeAllRanges();
        sel.addRange(newRange);
    }
    return true;
}

function resolveSelectionTarget(doc) {
    const win = doc.defaultView || window;
    const sel = win.getSelection();
    if (!sel || sel.rangeCount === 0) return null;
    const range = sel.getRangeAt(0);
    if (range.collapsed) return null;
    const fields = Array.from(doc.querySelectorAll(TARGET_FIELD_SEL)).filter(isTargetField);
    for (const el of fields) {
        if (el.contains(range.commonAncestorContainer)) {
            return { el, range };
        }
    }
    return null;
}

function scheduleSelectionCheck(doc) {
    if (selectionFrames.has(doc)) return;
    const win = doc.defaultView || window;
    const raf = win.requestAnimationFrame || ((cb) => setTimeout(cb, 16));
    selectionFrames.set(doc, raf(() => {
        selectionFrames.delete(doc);
        checkSelection(doc);
    }));
}

function checkSelection(doc) {
    if (pointerDownDocs.has(doc)) return;
    const target = resolveSelectionTarget(doc);
    if (!target) {
        if (popoverOpen()) hidePopover();
        return;
    }
    pending = { el: target.el, range: target.range.cloneRange() };
    showPopover(doc, target.range.getBoundingClientRect());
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

function applyHighlight(token) {
    const target = pending;
    if (!target) {
        hidePopover();
        return;
    }
    const { el } = target;
    let changed = false;
    if (token === null) {
        // Clear: unwrap every highlight mark in the field.
        el.querySelectorAll('mark[data-hl]').forEach((m) => {
            if (unwrapNode(m)) changed = true;
        });
    } else if (target.range) {
        changed = wrapRangeWithMark(el, target.range, token);
    }
    hidePopover();
    if (changed) commitFieldChange(el);
}

function bindDocument(doc) {
    if (!doc || boundDocs.has(doc)) return;
    boundDocs.add(doc);
    const win = doc.defaultView || window;
    const inPopover = (e) => !!popoverEl && popoverEl.ownerDocument === doc
        && popoverEl.contains(e.target);
    doc.addEventListener('pointerdown', (e) => {
        pointerDownDocs.add(doc);
        if (inPopover(e)) return;
        if (popoverOpen()) hidePopover();
    }, true);
    doc.addEventListener('pointerup', (e) => {
        pointerDownDocs.delete(doc);
        if (inPopover(e)) return;
        scheduleSelectionCheck(doc);
    }, true);
    doc.addEventListener('pointercancel', () => { pointerDownDocs.delete(doc); }, true);
    doc.addEventListener('keyup', () => scheduleSelectionCheck(doc));
    doc.addEventListener('selectionchange', () => {
        if (!pointerDownDocs.has(doc)) scheduleSelectionCheck(doc);
    });
    doc.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') hidePopover();
    });
    doc.addEventListener('scroll', () => {
        if (popoverOpen()) hidePopover();
    }, true);
    win.addEventListener('resize', () => hidePopover());
}

/**
 * Bind the highlight palette to the note fields rooted at `root` (the note
 * shell). Only the content field and checklist step-text fields are bound.
 * @param {HTMLElement} root
 * @param {object|null} item
 */
export function initNoteHighlightPalette(root, item) {
    if (root) itemByRoot.set(root, item || null);
    bindDocument(root?.ownerDocument || document);
}
