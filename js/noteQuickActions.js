/** @module {"owns":"board + modal note quick-action DOM binding", "related":["noteSurface.js","ui.js","editor.js"]} */
import { ColorPicker, PALETTE_NOTE, resolveNoteColor, THEME_DEFAULT_COLOR } from './colorPicker.js';
import { copyPlainTextToClipboard } from './clipboard.js';
import { itemToPlainCopyText, itemToTxtExportText, sortItemsForTxtExport } from './noteBodyConversion.js';
import { CARD_ICONS, ACTION_ICONS } from './icons.js';
import { NoteSurface } from './noteSurface.js';
import { applyItemCardTheme, applyItemCardSurface, applyCardCategoryBand } from './noteSurfaceHtml.js';
import { getCardRenderContext, readStoredCategories } from './categories.js';
import { isDesktopCard } from './ui.js';
import { BoardOperations } from './boardOperations.js';
import { DisplayOptions } from './displayOptions.js';
import { ClockStyle } from './clockStyle.js';
import { BoardSort } from './boardSort.js';
import { Fullscreen } from './fullscreen.js';
import { UndoManager } from './undo.js';
import { BoardOverlay } from './boardOverlay.js';
import { NotePopoutBridge } from './notePopoutBridge.js';
import { SurfacePicker } from './surfacePicker.js';
import { normalizeCardSurface, surfaceLabel } from './themeSurfaces.js';
import { getAppElementById } from './appDocuments.js';
import { showAppToast } from './toast.js';
import { MediaLibraryOverlay } from './mediaLibraryOverlay.js';
import { attachmentCount } from './mediaAttachments.js';
import { createEmptyNoteCanvas } from './noteModel.js';
import { noteCanvasIsShown } from './noteFieldOwnership.js';
import { createEmptyPlanner } from './planner.js';
import {
    buildNotePackageZip,
    downloadNotePackageBlob,
    importNotePackage
} from './notePackage.js';

/**
 * Attach a quick-action button using a "commit then act" pattern.
 *
 * Pressing a quick action while the note is being edited inline causes the
 * button to grab focus, which blurs the focused `.card-inline-edit` and runs
 * the editor's blur/autosave logic. Previously that first press was entirely
 * absorbed by "escaping the edit" and a second press was needed to act — in
 * both the surface/board editor and the modal editor.
 *
 * This wrapper collapses that into a single press:
 *  1. `commit()` runs synchronously on `mousedown`, BEFORE the button takes
 *     focus, so the latest keystrokes in the active inline field are captured.
 *  2. The `handler` is deferred to the next animation frame so it runs after
 *     the editable's blur/autosave/reflow has settled — which is what lets
 *     popovers (color/emoji pickers) and state toggles "stick" on the first
 *     press instead of being cancelled by the edit-exit reflow.
 *
 * For keyboard activation (click without a preceding mousedown), `commit()` and
 * `handler` both run immediately; the `handledByMouse` guard prevents the click
 * fallback from double-firing a mousedown-triggered action.
 *
 * @param {HTMLElement} btn - The quick-action button.
 * @param {Function} handler - The action to perform.
 * @param {{ commit?: Function|null, defer?: boolean }} [opts]
 * @param {Function|null} [opts.commit] - Synchronous callback that captures the
 *   currently focused inline edit before focus moves (e.g. commitFocusedInlineField).
 * @param {boolean} [opts.defer=true] - Defer `handler` to the next animation frame.
 */
function attachCardActionButton(btn, handler, { commit = null, defer = true } = {}) {
    if (!btn) return;

    let handledByMouse = false;
    btn.addEventListener('mousedown', (e) => {
        if (e.button !== 0) return;
        e.stopPropagation();
        handledByMouse = true;
        // Commit synchronously so the action sees the latest in-progress edit.
        if (typeof commit === 'function') commit();
        if (defer) {
            // Let the editable's blur/autosave/reflow finish, then act on a stable DOM.
            requestAnimationFrame(() => handler(e));
        } else {
            handler(e);
        }
    });
    btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (handledByMouse) {
            handledByMouse = false;
            return;
        }
        if (typeof commit === 'function') commit();
        handler(e);
    });
}

function syncPinButton(pinBtn, pinned, dragBtn) {
    pinBtn.classList.toggle('is-active', pinned);
    pinBtn.setAttribute('aria-pressed', pinned ? 'true' : 'false');
    const pinTitle = pinned ? 'Unpin (unlock drag)' : 'Pin position (locks drag)';
    pinBtn.setAttribute('title', pinTitle);
    pinBtn.setAttribute('aria-label', pinTitle);
    pinBtn.innerHTML = pinned ? CARD_ICONS.unpin : CARD_ICONS.pin;
    if (dragBtn) dragBtn.classList.toggle('is-hidden', pinned);
}

function queryActionButtons(root) {
    const actions = root.querySelector?.('.card-actions') || root;
    return {
        actions,
        archiveBtn: root.querySelector?.('.card-act--archive'),
        copyBtn: actions.querySelector('.card-act--copy'),
        notePackageBtn: actions.querySelector('.card-act--note-package'),
        pinBtn: actions.querySelector('.card-act--pin'),
        dragBtn: actions.querySelector('.card-act--drag'),
        toggleBtn: actions.querySelector('.card-act--toggle'),
        colorBtn: actions.querySelector('.card-act--color'),
        surfaceBtn: actions.querySelector('.card-act--surface'),
        attachBtn: actions.querySelector('.card-act--attach'),
        iconBtn: actions.querySelector('.card-act--emoji'),
        hideBtn: actions.querySelector('.card-act--hide'),
        editBtn: actions.querySelector('.card-act--edit'),
        calBtn: actions.querySelector('.card-act--cal'),
        popoutBtn: actions.querySelector('.card-act--popout'),
        drawBtn: actions.querySelector('.card-act--draw'),
        plannerBtn: actions.querySelector('.card-act--planner'),
        focusBtn: actions.querySelector('.card-act--focus'),
        popinBtn: actions.querySelector('.card-act--popin'),
        closeBtn: actions.querySelector('.card-act--close'),
        windowSizeBtn: actions.querySelector('.card-act--window-size')
    };
}

/**
 * Keep the surface tray button honest after a pick: the tray renders from the
 * item on the next full render, but this card is patched in place.
 * @param {HTMLElement|null} btn
 * @param {string} value
 */
function syncSurfaceButton(btn, value) {
    if (!btn) return;
    const normalized = normalizeCardSurface(value);
    const title = normalized
        ? `Background material: ${surfaceLabel('card', normalized)}`
        : 'Background material';
    btn.dataset.cardSurface = normalized;
    btn.classList.toggle('is-active', Boolean(normalized));
    btn.setAttribute('title', title);
    btn.setAttribute('aria-label', title);
}

/**
 * Paint the canvas toggle on one tray button (icon, pressed state, label).
 * Mirrors the markup rule in js/noteSurfaceHtml/quickActions.js:52-56.
 * @param {HTMLElement|null} btn
 * @param {object} item
 */
function paintDrawButton(btn, item) {
    if (!btn) return;
    const active = noteCanvasIsShown(item);
    const title = active ? 'Hide note canvas' : 'Show note canvas';
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    btn.setAttribute('title', title);
    btn.setAttribute('aria-label', title);
}

/**
 * Paint the planner toggle on one tray button. Mirrors the markup rule in
 * js/noteSurfaceHtml/quickActions.js:57-61.
 * @param {HTMLElement|null} btn
 * @param {object} item
 */
function paintPlannerButton(btn, item) {
    if (!btn) return;
    const active = !!(item?.planner && !item?.plannerHidden);
    const title = active ? 'Hide planner' : 'Show planner';
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    btn.setAttribute('title', title);
    btn.setAttribute('aria-label', title);
}

/**
 * Repaint the canvas/planner toggles for one note on every mounted surface
 * (board card, modal header, Focus pane, popout).
 *
 * Both toggles save through NoteSurface.mutateItem({ skipRerender: true }), so
 * the card tray is never rebuilt — and the card action strip is only held
 * visible while a toggle is `is-active` (css/cards.css:206-231). Patching just
 * the clicked button left every sibling tray stale: after re-activating the
 * canvas from the editor modal the board card kept an inactive pencil, so the
 * pencil (and the whole strip) vanished from the card even though its Canvas
 * section was present.
 *
 * @param {object} item
 */
/**
 * Repaint the background-material override for one note on every mounted
 * surface (board card, modal shell, Focus shell, popout) plus every tray
 * button. The pick saves with `skipRerender: true`, so sibling surfaces are
 * never rebuilt — patching only the clicked button left the modal showing
 * the tray's selected material on a flat shell, and the board card showing
 * the previous material after a modal pick. Mirrors syncNoteMediaToggles.
 *
 * @param {object} item
 */
export function syncNoteCardSurface(item) {
    if (!item?.id || typeof document === 'undefined') return;
    const scope = document;
    let modalOwnsNote = false;
    for (const btn of scope.querySelectorAll('.card-act--surface')) {
        if (btn?.dataset?.noteId !== item.id) continue;
        syncSurfaceButton(btn, item.cardSurface || '');
        if (btn.closest?.('#editor-overlay')) modalOwnsNote = true;
    }
    for (const card of scope.querySelectorAll('.mini-card[data-id]')) {
        if (card.dataset?.id !== item.id) continue;
        applyItemCardSurface(card, item);
    }
    // The modal tray lives in its own toolbar mount, outside the shell, so
    // shell ownership is decided by the tray buttons synced above.
    if (modalOwnsNote) {
        for (const shell of scope.querySelectorAll('#editor-overlay .editor-note-shell')) {
            applyItemCardSurface(shell, item);
        }
    }
    for (const shell of scope.querySelectorAll('[data-magic-focus-shell]')) {
        const trayBtn = shell.querySelector?.('.card-act--surface');
        if (trayBtn?.dataset?.noteId !== item.id) continue;
        applyItemCardSurface(shell, item);
    }
}

export function syncNoteMediaToggles(item) {
    if (!item?.id || typeof document === 'undefined') return;
    const scope = document;
    for (const btn of scope.querySelectorAll('.card-act--draw')) {
        if (btn?.dataset?.noteId !== item.id) continue;
        paintDrawButton(btn, item);
    }
    for (const btn of scope.querySelectorAll('.card-act--planner')) {
        if (btn?.dataset?.noteId !== item.id) continue;
        paintPlannerButton(btn, item);
    }
}

function resolveLiveNoteForPackage(item, { surface, card, editor } = {}) {
    if (surface === 'board') {
        const shell = card?.querySelector?.('.editor-note-shell');
        if (shell) NoteSurface.syncItemBodyFromDom(shell, item);
        return item;
    }
    if (surface === 'focus') {
        editor?.syncActiveItemFromDom?.();
        return item;
    }
    editor?.syncActiveItemFromDom?.();
    return editor?.collectFormData ? editor.collectFormData() : item;
}

async function exportNotePackageForItem(item, { surface, card, editor } = {}) {
    const live = resolveLiveNoteForPackage(item, { surface, card, editor });
    if (!live?.id) {
        showAppToast('Nothing to export');
        return;
    }
    try {
        const payload = await buildNotePackageZip(live);
        downloadNotePackageBlob(payload.blob, payload.filename);
        showAppToast(`Exported note “${live.title || live.id}”`);
    } catch (err) {
        console.error('[NotePackage] export failed', err);
        showAppToast('Note export failed');
    }
}

/**
 * Sidebar / workspace entry: pick a single-note ZIP and import it.
 * @returns {Promise<{ status: string, item: object|null }|null>}
 */
export async function importNotePackageFromPicker() {
    const file = await new Promise((resolve) => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.zip,application/zip';
        input.className = 'is-hidden';
        const cleanup = () => input.remove();
        input.addEventListener('change', () => {
            const picked = input.files?.[0] || null;
            cleanup();
            resolve(picked);
        }, { once: true });
        input.addEventListener('cancel', () => {
            cleanup();
            resolve(null);
        }, { once: true });
        document.body.appendChild(input);
        input.click();
    });
    if (!file) return null;
    try {
        return await importNotePackage(file);
    } catch (err) {
        console.error('[NotePackage] import failed', err);
        showAppToast('Note import failed');
        return null;
    }
}

function wireSharedActions(buttons, item, { ui, surface, card, editor } = {}) {
    const { copyBtn, notePackageBtn, pinBtn, dragBtn, colorBtn, surfaceBtn, attachBtn, iconBtn, hideBtn, calBtn, popoutBtn, popinBtn, drawBtn, plannerBtn, focusBtn } = buttons;
    const iconRoot = surface === 'board'
        ? (card?.querySelector('.editor-note-shell') || card)
        : surface === 'focus'
            ? (document.querySelector('#magic-focus .magic-focus__body') || document.getElementById('magic-focus'))
            : (editor?.mountZone?.querySelector('.editor-note-shell') || editor?.mountZone || editor?.popoutRoot);

    // Synchronous commit used before the button steals focus from the active inline edit.
    const boardCommit = surface === 'board' ? () => NoteSurface.commitFocusedInlineField(card, item) : null;
    const modalCommit = (surface === 'modal' || surface === 'popout' || surface === 'focus')
        ? () => editor?.syncActiveItemFromDom?.()
        : null;

    const lockedByPopout = surface === 'board' && NotePopoutBridge.isClaimedByOther(item?.id);

    if (popoutBtn) {
        NotePopoutBridge.syncPopoutButtonUI(popoutBtn, item.id);
        attachCardActionButton(popoutBtn, () => {
            if (surface === 'popout') {
                editor?.closePopout?.();
                return;
            }
            if (surface === 'board') {
                NoteSurface.commitFocusedInlineField(card, item);
            } else if (surface === 'modal') {
                editor?.syncActiveItemFromDom?.();
                editor?.persistNote?.({ force: true });
            }
            if (!localStorage.getItem('admin_token')) {
                showAppToast('Login required to pop out notes');
                return;
            }
            NotePopoutBridge.openOrFocus(item.id);
            NotePopoutBridge.syncPopoutButtonUI(popoutBtn, item.id);
            if (surface === 'modal' && NotePopoutBridge.isPoppedOut(item.id)) {
                // Popout owns the note; dismiss modal without a second save race.
                editor?.close?.();
            }
        }, { commit: boardCommit || modalCommit, defer: false });
    }

    if (popinBtn) {
        // Recall a popped-out note: ask the popout window to flush + save then
        // close itself. The popout_closed broadcast brings the final content
        // back to the board and the card re-renders unlocked.
        attachCardActionButton(popinBtn, () => {
            if (surface === 'board') NoteSurface.commitFocusedInlineField(card, item);
            else editor?.syncActiveItemFromDom?.();
            if (NotePopoutBridge.isPoppedOut(item.id)) {
                NotePopoutBridge.requestClose(item.id);
                NotePopoutBridge.syncAllPopoutButtons();
                showAppToast('Returning note to the board');
            }
        }, { commit: boardCommit || modalCommit, defer: false });
    }

    // Content ownership is in the popout — leave drag, pin, popout on the board card.
    if (lockedByPopout) {
        [colorBtn, surfaceBtn, attachBtn, iconBtn, hideBtn, calBtn, copyBtn, notePackageBtn].forEach((btn) => {
            if (!btn) return;
            btn.disabled = true;
            btn.setAttribute('aria-disabled', 'true');
            btn.classList.add('is-popout-locked-action');
        });
        attachCardActionButton(pinBtn, () => {
            const pinned = ui.toggleBoardPin(item.id);
            if (surface === 'board') ui.syncBoardPinClass(card);
            syncPinButton(pinBtn, pinned, dragBtn);
        });
        return;
    }

    attachCardActionButton(copyBtn, async () => {
        if (surface === 'board') {
            const shell = card.querySelector('.editor-note-shell');
            if (shell) NoteSurface.syncItemBodyFromDom(shell, item);
            const ok = await copyPlainTextToClipboard(itemToPlainCopyText(item));
            if (ok) NoteSurface.flashCopyFeedback(copyBtn);
            else NoteSurface.flashCopyFeedback(copyBtn, 'Copy failed', { failed: true });
        } else if (surface === 'focus') {
            editor?.syncActiveItemFromDom?.();
            const ok = await copyPlainTextToClipboard(itemToPlainCopyText(item));
            if (ok) NoteSurface.flashCopyFeedback(copyBtn);
            else NoteSurface.flashCopyFeedback(copyBtn, 'Copy failed', { failed: true });
        } else {
            editor.syncActiveItemFromDom();
            const data = editor.collectFormData ? editor.collectFormData() : item;
            const ok = await copyPlainTextToClipboard(itemToPlainCopyText(data));
            if (ok) NoteSurface.flashCopyFeedback(copyBtn);
            else NoteSurface.flashCopyFeedback(copyBtn, 'Copy failed', { failed: true });
        }
    }, { commit: boardCommit || modalCommit });

    attachCardActionButton(notePackageBtn, () => {
        exportNotePackageForItem(item, { surface, card, editor });
    }, { commit: boardCommit || modalCommit });

    attachCardActionButton(pinBtn, () => {
        const pinned = ui.toggleBoardPin(item.id);
        if (surface === 'board') ui.syncBoardPinClass(card);
        syncPinButton(pinBtn, pinned, dragBtn);
    });

    attachCardActionButton(colorBtn, () => {
        if (surface === 'board' || surface === 'focus') {
            if (surface === 'board' && isDesktopCard(card)) ui.raiseDesktopCard(card);
            if (!localStorage.getItem('admin_token')) return;
            ColorPicker.open({
                anchor: colorBtn,
                presets: PALETTE_NOTE,
                value: resolveNoteColor(item.backgroundColor),
                align: 'end',
                onSelect: (color) => {
                    NoteSurface.mutateItem(item, (it) => {
                        it.backgroundColor = color || THEME_DEFAULT_COLOR;
                    }, { preserveView: true, skipRerender: true });
                    if (surface === 'board' && card) {
                        applyItemCardTheme(card, item);
                        const { categoryColor } = getCardRenderContext(item, readStoredCategories());
                        applyCardCategoryBand(card, categoryColor);
                    }
                    if (surface === 'focus') {
                        editor?.applyNoteTheme?.();
                    }
                }
            });
        } else if (surface === 'popout') {
            editor.openColorPicker?.();
        } else {
            editor.openColorPicker();
        }
    }, { commit: boardCommit || modalCommit });

    attachCardActionButton(surfaceBtn, () => {
        if (surface === 'board' && isDesktopCard(card)) ui.raiseDesktopCard(card);
        if (!localStorage.getItem('admin_token')) return;
        SurfacePicker.open({
            anchor: surfaceBtn,
            value: item.cardSurface || '',
            onSelect: (surfaceId) => {
                NoteSurface.mutateItem(item, (it) => {
                    // Always assign (including ''): normalizeItemForSave emits
                    // the canonical value, and deleted keys never clear the
                    // stored pick through the spread merges on save.
                    it.cardSurface = normalizeCardSurface(surfaceId);
                }, { preserveView: true, skipRerender: true });
                syncNoteCardSurface(item);
                if (card) applyItemCardTheme(card, item);
                if (surface === 'focus') editor?.applyNoteTheme?.();
                if (surface === 'modal' || surface === 'popout') editor?.syncEditorTheme?.();
            }
        });
    }, { commit: boardCommit || modalCommit });

    if (attachBtn) {
        const count = attachmentCount(item);
        attachBtn.classList.toggle('is-active', count > 0);
        attachBtn.setAttribute('aria-pressed', count > 0 ? 'true' : 'false');
        const attachTitle = count ? `Attach media (${count})` : 'Attach media';
        attachBtn.setAttribute('title', attachTitle);
        attachBtn.setAttribute('aria-label', attachTitle);

        attachCardActionButton(attachBtn, () => {
            if (surface === 'board') {
                if (isDesktopCard(card)) ui.raiseDesktopCard(card);
            } else {
                editor?.syncActiveItemFromDom?.();
            }
            if (!localStorage.getItem('admin_token')) {
                showAppToast('Login required to attach media');
                return;
            }
            MediaLibraryOverlay.open({ attachNoteId: item.id });
        }, { commit: boardCommit || modalCommit });
    }

    if (drawBtn) {
        attachCardActionButton(drawBtn, () => {
            const hadCanvas = !!item.canvas;
            const nextHidden = hadCanvas ? !item.canvasHidden : false;
            NoteSurface.mutateItem(item, (it) => {
                if (!hadCanvas) {
                    it.canvas = createEmptyNoteCanvas();
                    it.canvasHidden = false;
                } else {
                    it.canvasHidden = nextHidden;
                }
            }, { preserveView: true, skipRerender: true });
            // Patch every tray for this note (card + modal + focus), not just the
            // clicked one — the card strip hides itself unless a toggle is active.
            syncNoteMediaToggles(item);
            // Rebuild Canvas section independently (was nested under Media before).
            import('./noteAttachmentsUi.js').then(({ syncNoteCanvasDom }) => {
                syncNoteCanvasDom(item);
                // Canvas appearing/disappearing can add or drop the note's last
                // side section — keep the Content wrapper in step without a repaint.
                NoteSurface.syncNoteContentSectionDom(item);
            }).catch(() => {});
        }, { commit: boardCommit || modalCommit });
    }

    if (plannerBtn) {
        attachCardActionButton(plannerBtn, () => {
            const hadPlanner = !!item.planner;
            const nextHidden = hadPlanner ? !item.plannerHidden : false;
            NoteSurface.mutateItem(item, (it) => {
                if (!hadPlanner) {
                    it.planner = createEmptyPlanner();
                    it.plannerHidden = false;
                } else {
                    it.plannerHidden = nextHidden;
                }
            }, { preserveView: true, skipRerender: true });
            syncNoteMediaToggles(item);
            import('./plannerUi.js').then(({ syncNotePlannerDom }) => {
                syncNotePlannerDom(item);
                // Plan is a peer section: its first appearance/last removal flips
                // the body between flat and sectioned. Focus stays open either way
                // (it is no longer planner-gated).
                NoteSurface.syncNoteContentSectionDom(item);
            }).catch(() => {});
        }, { commit: boardCommit || modalCommit });
    }

    if (focusBtn) {
        attachCardActionButton(focusBtn, () => {
            import('./magicFocus.js').then(({ MagicFocus }) => {
                MagicFocus.toggle(item).then(() => {
                    const active = MagicFocus.isOpen() && MagicFocus.getActiveItemId() === item.id;
                    focusBtn.classList.toggle('is-active', active);
                    focusBtn.setAttribute('aria-pressed', active ? 'true' : 'false');
                    focusBtn.setAttribute('title', active ? 'Exit magicFocus' : 'Open magicFocus');
                    focusBtn.setAttribute('aria-label', active ? 'Exit magicFocus' : 'Open magicFocus');
                });
            }).catch(() => {});
        }, { commit: boardCommit || modalCommit, defer: false });
    }

    attachCardActionButton(iconBtn, () => {
        if (surface === 'board' || surface === 'focus') {
            if (surface === 'board' && isDesktopCard(card)) ui.raiseDesktopCard(card);
            if (!localStorage.getItem('admin_token')) return;
            NoteSurface.openEmojiPickerForNote(iconRoot, iconBtn, item);
        } else if (surface === 'popout') {
            editor.openEmojiPicker?.();
        } else {
            editor.openEmojiPicker();
        }
    }, { commit: boardCommit || modalCommit });

    attachCardActionButton(hideBtn, () => {
        if (surface === 'board') {
            BoardOperations.hideFromBoard(item);
        } else if (surface === 'focus') {
            editor?.syncActiveItemFromDom?.();
            import('./magicFocus.js').then(({ MagicFocus }) => MagicFocus.close()).catch(() => {});
            BoardOperations.hideFromBoard(item);
        } else {
            editor.syncActiveItemFromDom();
            Object.assign(item, editor.collectFormData());
            BoardOperations.hideFromBoard(item);
        }
    }, { commit: boardCommit || modalCommit });

    if (calBtn) {
        BoardOperations.syncCalendarButtonUI(item, calBtn);
        attachCardActionButton(calBtn, () => {
            if (surface === 'board' || surface === 'focus') {
                BoardOperations.toggleCardCalendar(item, calBtn);
            } else if (surface === 'popout') {
                editor.syncActiveItemFromDom?.();
                BoardOperations.toggleCardCalendar(item, calBtn);
                if (editor.activeItem) editor.activeItem.hideFromCalendar = item.hideFromCalendar;
                editor.markInteracted?.();
                editor.triggerAutoSave?.();
            } else {
                editor.syncActiveItemFromDom();
                BoardOperations.toggleCardCalendar(item, calBtn);
                editor.activeItem.hideFromCalendar = item.hideFromCalendar;
                editor.markInteracted();
                editor.triggerAutoSave();
            }
        }, { commit: boardCommit || modalCommit });
    }
}

/**
 * @param {HTMLElement} mount — board card or modal toolbar mount
 * @param {object} item
 * @param {{ surface: 'board'|'modal'|'popout'|'focus', ui: object, card?: HTMLElement, ctx?: object, editor?: object }} opts
 */
export function bindNoteQuickActions(mount, item, { surface, ui, card, ctx, editor } = {}) {
    if (!mount || !item || !ui) return;

    if (surface === 'modal') {
        bindModalQuickActions(mount, item, ui, editor);
        return;
    }

    if (surface === 'popout') {
        bindPopoutQuickActions(mount, item, ui, editor);
        return;
    }

    if (surface === 'focus') {
        bindFocusQuickActions(mount, item, ui, editor);
        return;
    }

    if (!card) return;
    const buttons = queryActionButtons(card);
    if (!buttons.actions) return;

    wireSharedActions(buttons, item, { ui, surface, card, editor });

    const toolbar = card.querySelector('.note-editor-toolbar');
    toolbar?.addEventListener('mousedown', (e) => {
        if (e.button !== 0) return;
        if (e.target.closest('.card-act')) return;
        NoteSurface.commitFocusedInlineField(card, item);
    }, true);

    if (buttons.toggleBtn) {
        buttons.toggleBtn.addEventListener('mousedown', (e) => {
            if (e.button !== 0) return;
            e.stopPropagation();
            // Capture the active inline edit before this button steals focus.
            NoteSurface.commitFocusedInlineField(card, item);
        });
        buttons.toggleBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            delete card.dataset.skipExpand;
            if (ctx) ui.applyTileZoneToggle(card, item, { ...ctx, fromToolbar: true });
        });
    }

    attachCardActionButton(buttons.editBtn, () => {
        if (isDesktopCard(card)) ui.raiseDesktopCard(card);
        if (card.dataset.skipExpand) {
            delete card.dataset.skipExpand;
            return;
        }
        if (!localStorage.getItem('admin_token')) return;
        if (NotePopoutBridge.isClaimedByOther(item.id)) {
            NotePopoutBridge.openOrFocus(item.id);
            showAppToast('Note is open in a popout');
            return;
        }
        window.dispatchEvent(new CustomEvent('item:selected_for_edit', { detail: { item } }));
    }, { commit: () => NoteSurface.commitFocusedInlineField(card, item) });
}

function bindFocusQuickActions(toolbarMount, item, ui, editor) {
    const buttons = queryActionButtons(toolbarMount);
    if (!buttons.actions) return;

    wireSharedActions(buttons, item, { ui, surface: 'focus', editor });

    // Collapse / close in Focus chrome exits Focus.
    const exitFocus = () => {
        import('./magicFocus.js').then(({ MagicFocus }) => MagicFocus.close()).catch(() => {});
    };
    attachCardActionButton(buttons.toggleBtn, exitFocus, {
        commit: () => editor?.syncActiveItemFromDom?.(),
        defer: false
    });
    attachCardActionButton(buttons.editBtn, () => {
        exitFocus();
        window.dispatchEvent(new CustomEvent('item:selected_for_edit', { detail: { item } }));
    }, {
        commit: () => editor?.syncActiveItemFromDom?.(),
        defer: false
    });
}

function bindPopoutQuickActions(toolbarMount, item, ui, editor) {
    if (!editor) return;
    const buttons = queryActionButtons(toolbarMount);
    if (!buttons.actions) return;

    editor.colorBtn = buttons.colorBtn;
    editor.iconBtn = buttons.iconBtn;
    editor.calendarToggleBtn = buttons.calBtn;

    wireSharedActions(buttons, item, { ui, surface: 'popout', editor });

    if (buttons.closeBtn) {
        buttons.closeBtn.addEventListener('mousedown', (e) => {
            if (e.button !== 0) return;
            e.stopPropagation();
            editor.syncActiveItemFromDom?.();
        });
        buttons.closeBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            editor.closePopout?.();
        });
    }

    if (buttons.windowSizeBtn) {
        attachCardActionButton(buttons.windowSizeBtn, () => {
            editor.toggleWindowSize?.();
        }, { commit: () => editor.syncActiveItemFromDom?.(), defer: false });
    }
}

function bindModalQuickActions(toolbarMount, item, ui, editor) {
    if (!editor) return;

    const buttons = queryActionButtons(toolbarMount);
    if (!buttons.actions) return;

    editor.archiveBtn = buttons.archiveBtn;
    editor.colorBtn = buttons.colorBtn;
    editor.iconBtn = buttons.iconBtn;
    editor.calendarToggleBtn = buttons.calBtn;

    if (buttons.archiveBtn) {
        attachCardActionButton(buttons.archiveBtn, () => editor.emitArchiveAction(), { commit: () => editor.syncActiveItemFromDom() });
    }

    if (buttons.closeBtn) {
        buttons.closeBtn.addEventListener('mousedown', (e) => {
            if (e.button !== 0) return;
            e.stopPropagation();
            // Capture the active inline edit before this button steals focus.
            editor.syncActiveItemFromDom();
        });
        buttons.closeBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            editor.commitAndClose();
        });
    }

    wireSharedActions(buttons, item, { ui, surface: 'modal', editor });

    // Pencil matches board layout; in the modal it closes (already editing).
    attachCardActionButton(buttons.editBtn, () => {
        editor.commitAndClose();
    }, { commit: () => editor.syncActiveItemFromDom() });
}

/**
 * Renders the quick actions zone HTML.
 * @param {object} config - Configuration object
 * @param {string} config.sortBy - Current sort mode ('grid' or 'freeform')
 * @param {string} config.workspaceMode - Current workspace mode ('notes' or 'drawing')
 * @param {boolean} config.fileCabinet - Whether file cabinet is active
 * @param {boolean} config.isLoggedIn - Whether user is logged in
 * @param {object} handlers - Event handlers object
 * @param {function} handlers.onToggleOverlay - Toggle overlay click handler
 * @param {function} handlers.onToggleFileCabinet - Toggle file cabinet click handler
 * @param {function} handlers.onToggleDrawing - Toggle drawing mode click handler
 * @param {function} handlers.onAddCategory - Manage categories click handler
 * @param {function} handlers.onBackupManager - Backup &amp; transfer manager click handler
 * @param {function} handlers.onLogout - Logout click handler
 * @param {function} handlers.onLogin - Login click handler
 */
export function renderQuickActions({
    sortBy,
    workspaceMode,
    fileCabinet,
    isLoggedIn,
    handlers = {}
} = {}) {
    const zone = getAppElementById('quick-actions-zone');
    if (!zone) return;

    const drawingActive = workspaceMode === 'drawing';
    const fileCabinetActive = !drawingActive && fileCabinet;
    const overlayActive = !drawingActive && BoardOverlay.isEnabled();
    const fileCabinetTitle = fileCabinetActive ? 'Hide File Cabinet' : 'File Cabinet';
    const viewTitle = fileCabinetActive
        ? (overlayActive ? 'Snap bottom to bento' : 'Allow overlap on bottom')
        : (overlayActive ? 'Snap to bento grid' : 'Allow overlap');
    const viewIcon = overlayActive ? ACTION_ICONS.viewGrid : ACTION_ICONS.viewFree;

    const workspaceGroup = `
        <button class="btn btn--compact btn--icon ${overlayActive ? 'active' : ''}" id="btn-freeform-toggle" title="${viewTitle}" aria-label="${viewTitle}" aria-pressed="${overlayActive ? 'true' : 'false'}">${viewIcon}</button>
        <button class="btn btn--compact btn--icon ${fileCabinetActive ? 'active' : ''}" id="btn-file-cabinet-toggle" title="${fileCabinetTitle}" aria-label="${fileCabinetTitle}" aria-pressed="${fileCabinetActive ? 'true' : 'false'}">${ACTION_ICONS.viewFileCabinet}</button>
        <button class="btn btn--compact btn--icon ${drawingActive ? 'active' : ''}" id="btn-drawing-mode" title="magicCanvas" aria-label="magicCanvas">${ACTION_ICONS.drawingPencil}</button>
        <button type="button" class="btn btn--compact btn--icon" id="btn-manage-categories" title="Manage categories" aria-label="Manage categories"></button>
    `;

    const historyGroup = `
        <button type="button" id="btn-undo" class="btn btn--compact btn--icon is-hidden" disabled title="Undo (Ctrl+Z)" aria-label="Undo"></button>
        <button type="button" id="btn-redo" class="btn btn--compact btn--icon is-hidden" disabled title="Redo (Ctrl+Y)" aria-label="Redo"></button>
    `;

    const displayGroup = `
        <button type="button" id="btn-display-options" class="btn btn--compact btn--icon" title="Display options" aria-label="Display options" aria-expanded="false" aria-haspopup="menu"></button>
    `;

    const layoutGroup = `
        <button type="button" id="btn-board-sort" class="btn btn--compact btn--icon is-hidden" title="Sort board" aria-label="Sort board" aria-expanded="false" aria-haspopup="menu"></button>
        <button type="button" id="btn-layout-reset" class="btn btn--compact btn--icon is-hidden" title="Reset" aria-label="Reset"></button>
    `;

    const shellGroup = `
        <button type="button" id="btn-fullscreen" class="btn btn--compact btn--icon" title="Full screen" aria-label="Full screen" aria-pressed="false"></button>
        <button type="button" id="btn-show-clock" class="btn btn--compact btn--icon is-hidden" title="Show clock" aria-label="Show clock"></button>
    `;

    if (!isLoggedIn) {
        zone.innerHTML = `${workspaceGroup}${historyGroup}${displayGroup}${layoutGroup}${shellGroup}
            <button type="button" class="btn btn--compact btn--block" id="btn-auth-login">Login</button>`;
    } else {
        const accountGroup = `
            <button type="button" class="btn btn--compact btn--icon" id="btn-media-library" title="Open media library" aria-label="Open media library">${ACTION_ICONS.mediaLibrary}</button>
            <button type="button" class="btn btn--compact btn--icon schedule-export-btn" id="btn-backup-manager" title="Backup &amp; transfer" aria-label="Backup and transfer"><span class="schedule-export-btn__icon">${ACTION_ICONS.backupManager}</span></button>
            <button type="button" class="btn btn--compact btn--icon btn--icon-danger" id="btn-auth-logout" title="Logout" aria-label="Logout">${ACTION_ICONS.logout}</button>
        `;
        zone.innerHTML = `${workspaceGroup}${historyGroup}${displayGroup}${layoutGroup}${shellGroup}${accountGroup}`;
    }

    bindQuickActionHandlers(handlers);

    // The tray is rebuilt on every board/login render, which drops the scheduled
    // backup ring the scheduler injected into #btn-backup-manager. Repaint it on
    // the fresh button immediately instead of waiting for the next 500ms tick.
    import('./scheduledBackup.js')
        .then(({ ScheduledBackup }) => ScheduledBackup.syncButton())
        .catch(() => {});
}

function bindQuickActionHandlers(handlers = {}) {
    const {
        onToggleOverlay,
        onToggleFileCabinet,
        onToggleDrawing,
        onAddCategory,
        onBackupManager,
        onLogout,
        onLogin,
        onLayoutReset
    } = handlers;

    const undoBtn = document.getElementById('btn-undo');
    const redoBtn = document.getElementById('btn-redo');
    if (undoBtn) undoBtn.innerHTML = ACTION_ICONS.undo;
    if (redoBtn) redoBtn.innerHTML = ACTION_ICONS.redo;

    UndoManager.rebindToolbar();

    const displayBtn = document.getElementById('btn-display-options');
    if (displayBtn) displayBtn.innerHTML = ACTION_ICONS.displayOptions;
    DisplayOptions.rebindTrigger();
    ClockStyle.rebindTrigger();

    const sortBtn = document.getElementById('btn-board-sort');
    if (sortBtn) sortBtn.innerHTML = ACTION_ICONS.sortAlpha;
    BoardSort.rebindTrigger();
    Fullscreen.rebindMainButton();

    const manageCategoriesBtn = document.getElementById('btn-manage-categories');
    if (manageCategoriesBtn) manageCategoriesBtn.innerHTML = ACTION_ICONS.category;

    document.getElementById('btn-freeform-toggle')?.addEventListener('click', onToggleOverlay);
    document.getElementById('btn-file-cabinet-toggle')?.addEventListener('click', onToggleFileCabinet);
    document.getElementById('btn-drawing-mode')?.addEventListener('click', onToggleDrawing);
    document.getElementById('btn-manage-categories')?.addEventListener('click', onAddCategory);
    document.getElementById('btn-media-library')?.addEventListener('click', () => {
        MediaLibraryOverlay.open();
    });
    document.getElementById('btn-backup-manager')?.addEventListener('click', onBackupManager);
    document.getElementById('btn-auth-logout')?.addEventListener('click', onLogout);
    document.getElementById('btn-auth-login')?.addEventListener('click', onLogin);
    document.getElementById('btn-layout-reset')?.addEventListener('click', onLayoutReset);
}