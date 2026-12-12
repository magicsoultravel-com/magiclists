/** @module {"owns":"note card composition - theme, category band, the board editor card and the in-place refreshers that keep a rendered card in sync", "related":["noteSurfaceHtml.js","noteSurfaceHtml/shell.js","noteSurface.js","cardTheme.js"]} */
import { CARD_ICONS } from '../icons.js';
import { UNCATEGORIZED_COLOR, getCardRenderContext } from '../categories.js';
import { bindChecklistInteractions, attachChecklistDrag, hydrateChecklistMixedChecks } from '../noteSurfaceChecklist.js';
import { applyCardTheme } from '../cardTheme.js';
import { resolveNoteColor } from '../colorPicker.js';
import { NoteSurface } from '../noteSurface.js';
import { bindNoteQuickActions } from '../noteQuickActions.js';
import { NotePopoutBridge } from '../notePopoutBridge.js';
import { flushDesktopAutoSave } from '../noteSurfaceMutations.js';
import { buildExpandedChecklistHtml } from './checklistMarkup.js';
import { resolveNoteBodyVisibility } from './body.js';
import { buildNoteEditorShell } from './shell.js';
import { getSurfaceMaterial, normalizeCardSurface } from '../themeSurfaces.js';

/**
 * Applies card background/theme styling.
 * Sets non-left border colors only so the category band (left) stays CSS-owned.
 * A note may also pin its own surface material (`item.cardSurface`); the
 * attribute is read by the material rules in themes.css, which is why the value
 * lives on the card element and not in a class list.
 * @param {HTMLElement} card - The card element
 * @param {Object} item - The note item
 */
export function applyItemCardTheme(card, item) {
    const color = resolveNoteColor(item.backgroundColor);
    const edge = 'rgba(255,255,255,0.15)';
    card.style.borderTopColor = edge;
    card.style.borderRightColor = edge;
    card.style.borderBottomColor = edge;
    applyItemCardSurface(card, item);
    // Apply custom background to the editor-note-shell for consistent styling
    const shell = card.querySelector('.editor-note-shell');
    if (shell) {
        applyCardTheme(shell, color, { paintBackground: true });
    }
}

/**
 * Paint (or clear) the per-note surface override.
 *
 * An override must be able to *drop* the app-wide material too, so an override
 * without its own text tokens resets `--card-surface-fg` to `initial` instead of
 * letting the global material's tokens leak into this one note.
 * @param {HTMLElement} card - The card element
 * @param {Object} item - The note item
 */
export function applyItemCardSurface(card, item) {
    if (!card) return;
    const surface = normalizeCardSurface(item?.cardSurface);
    if (!surface) {
        delete card.dataset.cardSurface;
        card.style.removeProperty('--card-surface-fg');
        card.style.removeProperty('--card-surface-muted');
        return;
    }
    card.dataset.cardSurface = surface;
    const material = getSurfaceMaterial(surface);
    if (material?.fg) {
        card.style.setProperty('--card-surface-fg', material.fg);
        card.style.setProperty('--card-surface-muted', material.muted || material.fg);
    } else {
        card.style.setProperty('--card-surface-fg', 'initial');
        card.style.setProperty('--card-surface-muted', 'initial');
    }
}

/**
 * Sets the category color band via CSS variable and clears legacy inline left-border paint.
 * CSS owns the left band via `--card-category-color`; do not set borderLeftColor.
 * @param {HTMLElement} card - The card element
 * @param {string} categoryColor - Resolved category color
 */
export function applyCardCategoryBand(card, categoryColor) {
    if (!card) return;
    card.style.setProperty('--card-category-color', categoryColor || UNCATEGORIZED_COLOR);
    card.style.removeProperty('border-left-color');
}

/**
 * Creates a card DOM element for a note item
 * @param {Object} uiInstance - The UI object with helper methods
 * @param {Object} item - The note item
 * @param {Array} activeCategories - Active categories array
 * @returns {HTMLElement} The created card element
 */
export function createCardComponent(uiInstance, item, activeCategories) {
    const card = document.createElement('div');
    card.classList.add('mini-card');
    card.dataset.id = item.id;
    card.dataset.desktop = String(item.desktopId || 1);

    const { targetCatName, categoryColor } = getCardRenderContext(item, activeCategories);

    renderBoardEditorCard(uiInstance, card, item, activeCategories, targetCatName, categoryColor);
    applyItemCardTheme(card, item);
    applyCardCategoryBand(card, categoryColor);
    // Raise on press, for every pointer kind: `mousedown` never fires until a
    // tap has resolved on touch screens, so cards stayed stacked in the old
    // order while the finger was on them.
    card.addEventListener('pointerdown', () => uiInstance.raiseDesktopCard(card), true);
    uiInstance.syncBoardPinClass(card);
    return card;
}

/**
 * Renders the inner HTML of a board editor card
 * @param {Object} uiInstance - The UI object with helper methods
 * @param {HTMLElement} card - The card element
 * @param {Object} item - The note item
 * @param {Array} activeCategories - Active categories array
 * @param {string} targetCatName - Target category name
 * @param {string} categoryColor - Category color
 */
export function renderBoardEditorCard(uiInstance, card, item, activeCategories, targetCatName, categoryColor) {
    const lockedByPopout = NotePopoutBridge.isClaimedByOther(item?.id);
    const canEdit = NoteSurface.canEditInline() && !lockedByPopout;
    const dotColor = targetCatName ? categoryColor : UNCATEGORIZED_COLOR;
    const dragZone = ' card-drag-zone';

    card.classList.toggle('is-popout-locked', lockedByPopout);
    card.innerHTML = NoteSurface.buildNoteEditorShell(item, {
        canEdit,
        richEdit: true,
        // Cards stay visually quiet: the text field only shows its "Add note…"
        // placeholder while the card is the active (raised/focused) one, which
        // needs the field to exist even on empty checklist-only notes.
        showTextShortcut: true,
        toolbarHtml: uiInstance.buildCardActionsHtml(item, false, uiInstance.getCardActionsOptions(card)),
        toplineDragZone: dragZone,
        footerDragZone: dragZone,
        targetCatName,
        categoryColor: dotColor
    });

    if (lockedByPopout) {
        // Overlay badge (no layout shift): a single large popout icon centered
        // over the card. Clicking it focuses the owning popout window.
        if (!card.querySelector('.note-popout-lock-overlay')) {
            const overlay = document.createElement('div');
            overlay.className = 'note-popout-lock-overlay';
            const icon = document.createElement('button');
            icon.type = 'button';
            icon.className = 'note-popout-lock-icon';
            icon.title = 'Editing in popout — click to focus';
            icon.setAttribute('aria-label', 'Editing in popout — click to focus');
            icon.innerHTML = CARD_ICONS.popout;
            icon.addEventListener('click', (e) => {
                e.stopPropagation();
                NotePopoutBridge.openOrFocus(item.id);
            });
            overlay.appendChild(icon);
            card.appendChild(overlay);
        }
    }

    bindNoteQuickActions(card, item, {
        surface: 'board',
        ui: uiInstance,
        card,
        ctx: {
            activeCategories,
            targetCatName,
            categoryColor
        }
    });
    
    // Create onChange callback for format commands on board surface
    // This ensures undo/redo tracking works for format commands
    const onChange = () => {
        if (NotePopoutBridge.isClaimedByOther(item?.id)) return;
        const shell = card.querySelector('.editor-note-shell');
        if (shell && item) {
            flushDesktopAutoSave(shell, item, { mergeWindow: false });

        }
    };
    
    NoteSurface.bindNoteEditorShell(card, item, {
        richEdit: true,
        onChange,
        refresh: () => {
            const body = card.querySelector('.editor-note-body');
            if (body?.querySelector('.expanded-checklist')) {
                refreshBoardChecklistBody(uiInstance, card, item, activeCategories, targetCatName, categoryColor);
                return;
            }
            refreshBoardEditorCard(uiInstance, card, item, activeCategories, targetCatName, categoryColor);
        },
        stopMousedownPropagation: true,
        onRaiseCard: (c) => uiInstance.raiseDesktopCard(c)
    });
    uiInstance.bindBoardEditorFocusChrome(card);
    uiInstance.finalizeDesktopCard(card);
    uiInstance.syncBoardPinClass(card);
    uiInstance.focusPendingBoardField(card);
}

/**
 * Refreshes the checklist body of a board card
 * @param {Object} uiInstance - The UI object with helper methods
 * @param {HTMLElement} card - The card element
 * @param {Object} item - The note item
 * @param {Array} activeCategories - Active categories array
 * @param {string} targetCatName - Target category name
 * @param {string} categoryColor - Category color
 */
export function refreshBoardChecklistBody(uiInstance, card, item, activeCategories, targetCatName, categoryColor) {
    const body = card.querySelector('.editor-note-body');
    const shell = card.querySelector('.editor-note-shell');
    if (!body || !item) return;
    
    // Capture canvas scroll position before any updates to prevent view jump
    const canvas = document.getElementById('app-canvas');
    const canvasScrollTop = canvas?.scrollTop ?? 0;
    const canvasScrollLeft = canvas?.scrollLeft ?? 0;
    
    if (shell) NoteSurface.syncItemBodyFromDom(shell, item);
    // Note: refreshNoteBody already handles re-binding interactions internally
    // and we don't pass refresh callback to avoid double refresh
    NoteSurface.refreshNoteBody(body, item, {
        mountZone: card,
        shell,
        localOnly: true,
        richEdit: true
    });
    
    // Restore canvas scroll position immediately after update
    if (canvas) {
        canvas.scrollTop = canvasScrollTop;
        canvas.scrollLeft = canvasScrollLeft;
    }
}

/**
 * Refreshes a board editor card (full re-render)
 * @param {Object} uiInstance - The UI object with helper methods
 * @param {HTMLElement} card - The card element
 * @param {Object} item - The note item
 * @param {Array} activeCategories - Active categories array
 * @param {string} targetCatName - Target category name
 * @param {string} categoryColor - Category color
 */
export function refreshBoardEditorCard(uiInstance, card, item, activeCategories, targetCatName, categoryColor) {
    const body = card.querySelector('.editor-note-body');
    const focusState = body ? NoteSurface.captureNoteBodyFocusState(body) : null;
    const shell = card.querySelector('.editor-note-shell');
    
    // Capture canvas scroll position before full re-render to prevent view jump
    const canvas = document.getElementById('app-canvas');
    const canvasScrollTop = canvas?.scrollTop ?? 0;
    const canvasScrollLeft = canvas?.scrollLeft ?? 0;
    
    if (shell && !card.dataset.pendingFocusStepId) {
        NoteSurface.syncItemBodyFromDom(shell, item);
    }
    const pendingFocusStepId = card.dataset.pendingFocusStepId;
    renderBoardEditorCard(uiInstance, card, item, activeCategories, targetCatName, categoryColor);
    const newBody = card.querySelector('.editor-note-body');
    if (newBody && focusState) {
        NoteSurface.restoreNoteBodyFocusState(newBody, card, focusState);
    }
    if (pendingFocusStepId) {
        card.dataset.pendingFocusStepId = pendingFocusStepId;
        NoteSurface.focusPendingChecklistStep(card);
    }
    // Restore canvas scroll position after full re-render
    if (canvas) {
        canvas.scrollTop = canvasScrollTop;
        canvas.scrollLeft = canvasScrollLeft;
    }
}

/**
 * Refresh the checklist portion of a note body (re-render checklist HTML
 * and re-bind interactions). Used by the modal editor after checklist
 * mutations (add/delete/reorder/indent/etc.).
 *
 * @param {HTMLElement} body - the .editor-note-body element
 * @param {object} item - the note item
 * @param {object} opts
 * @param {HTMLElement} [opts.mountZone] - the modal form mount (parent of shell)
 * @param {HTMLElement} [opts.shell] - the .editor-note-shell element
 * @param {boolean} [opts.localOnly]
 * @param {boolean} [opts.richEdit]
 * @param {Function} [opts.onChange]
 * @param {Function} [opts.refresh]
 * @param {object} [opts.sheetInteractionOpts]
 */
export function refreshNoteBody(body, item, {
    mountZone,
    shell,
    localOnly = false,
    richEdit = false,
    onChange = () => {},
    refresh = () => {},
    sheetInteractionOpts = null
} = {}) {
    if (!body || !item) return;
    const { showChecklist } = resolveNoteBodyVisibility(item, {
        canEdit: true,
        inModalEditor: !!mountZone?.closest('#editor-overlay')
    });
    if (!showChecklist) return;

    // Re-render only the checklist section
    const expandedChecklist = body.querySelector('.expanded-checklist');
    if (!expandedChecklist) return;

    // Get focus state before re-render
    const pendingFocusStepId = body.dataset.pendingFocusStepId || '';
    const pendingFocusEdge = body.dataset.pendingFocusEdge || 'end';
    delete body.dataset.pendingFocusStepId;
    delete body.dataset.pendingFocusEdge;

    // Capture scroll position before re-render to prevent view jump
    // For modal editor, use the body element itself; for board, the canvas scroll is handled separately
    const scrollContainer = body;
    const cachedScrollTop = scrollContainer.scrollTop;
    const cachedScrollLeft = scrollContainer.scrollLeft;

    // Re-render the checklist section
    expandedChecklist.outerHTML = buildExpandedChecklistHtml(item, true, { richEdit });

    // Mixed parents carry data-mixed in markup; the native indeterminate
    // property must be applied now that the fresh rows exist.
    hydrateChecklistMixedChecks(body);

    // Restore scroll position after re-render
    if (scrollContainer.scrollTop !== cachedScrollTop) {
        scrollContainer.scrollTop = cachedScrollTop;
    }
    if (scrollContainer.scrollLeft !== cachedScrollLeft) {
        scrollContainer.scrollLeft = cachedScrollLeft;
    }

    // Focus and scroll restoration in a single frame
    const focusStepId = pendingFocusStepId;
    if (focusStepId) {
        const stepTextEl = body.querySelector(`.step-text.card-inline-edit[data-step-id="${focusStepId}"]`);
        if (stepTextEl) {
            stepTextEl.focus({ preventScroll: true });
            const range = document.createRange();
            range.selectNodeContents(stepTextEl);
            if (pendingFocusEdge === 'end') {
                range.setStart(stepTextEl, stepTextEl.childNodes.length);
                range.setEnd(stepTextEl, stepTextEl.childNodes.length);
            } else {
                range.collapse(true);
            }
            const sel = window.getSelection();
            sel?.removeAllRanges();
            sel?.addRange(range);
        }
    }

    // Re-bind interactions
    if (mountZone) {
        const newShell = mountZone.querySelector('.editor-note-shell');
        if (newShell) {
            const newBody = newShell.querySelector('.editor-note-body');
            if (newBody) {
                if (newBody.dataset.checklistInteractionsBound !== item.id) {
                    bindChecklistInteractions(newBody, item, {
                        localOnly,
                        onChange,
                        refresh: localOnly ? () => refresh() : () => {}
                    });
                }
                if (newBody.dataset.checklistDragBound !== item.id) {
                    attachChecklistDrag(newBody, item, {
                        localOnly,
                        onChange,
                        refresh: localOnly ? () => refresh() : () => {}
                    });
                }
            }
        }
    }
}
