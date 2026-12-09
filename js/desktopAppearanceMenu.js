/**
 * @module {"owns":"Display Options block for the active desktop's background override (material / colour / picture)","related":["desktopManager.js","desktopAppearance.js","displayOptions.js","mediaLibraryOverlay.js","themeSurfaces.js"],"events":["desktop:appearance_changed","desktop:changed"]}
 *
 * One panel, one desktop: it edits the desktop the user is looking at, so the
 * effect is visible the moment a swatch or picture is picked. The app-wide
 * "Desktop material" picker above stays the default for every other desktop —
 * this block only writes the per-desktop override (js/desktopManager.js) and the
 * canvas repaints through js/desktopAppearance.js.
 */

import { DesktopManager, DESKTOP_IMAGE_FITS } from './desktopManager.js';
import { ColorPicker, PALETTE_DESKTOP } from './colorPicker.js';
import { readSurfacePrefs, surfaceOptions } from './themeSurfaces.js';
import { escapeAttr, escapeHTML } from './domEscape.js';

const FIT_LABELS = { cover: 'Fill', contain: 'Fit', repeat: 'Tile' };

/** @type {HTMLElement|null} */
let _slot = null;

/** The desktop the panel edits — always the one on screen. */
function activeId() {
    return DesktopManager.getActiveDesktop();
}

/** `--desktop-bg` as the browser resolves it, i.e. the theme's own colour. */
function themeColor() {
    try {
        const live = getComputedStyle(document.documentElement).getPropertyValue('--desktop-bg').trim();
        return live || '#121214';
    } catch {
        return '#121214';
    }
}

function surfaceValue(record) {
    if (!record) return '';
    return record.surface || '';
}

/**
 * Material options: the empty value is "inherit the app default", then the same
 * `theme` / `none` / material vocabulary the global picker uses.
 */
function materialOptionsHtml(record) {
    const active = surfaceValue(record);
    const head = `<option value=""${active === '' ? ' selected' : ''}>App default</option>`;
    const rest = surfaceOptions('desktop').map((option) => {
        const selected = option.id === active ? ' selected' : '';
        return `<option value="${escapeAttr(option.id)}"${selected}>${escapeHTML(option.label)}</option>`;
    }).join('');
    return head + rest;
}

export function desktopAppearancePanelHtml() {
    const id = activeId();
    const record = DesktopManager.getDesktopAppearance(id);
    const hasImage = Boolean(record?.imageId);
    const hasColor = Boolean(record?.color);
    const fit = record?.imageFit || 'cover';
    const state = record ? 'Customized' : 'Using the app default';
    const color = record?.color || themeColor();
    const globalMaterial = readSurfacePrefs().desktop;
    const globalHint = globalMaterial === 'theme'
        ? 'Follows the theme'
        : surfaceOptions('desktop').find((o) => o.id === globalMaterial)?.label || globalMaterial;

    const fitRow = hasImage ? `
        <label class="display-options-row" for="display-opt-appearance-fit">
            <span class="display-options-row-label">Picture fit</span>
            <select id="display-opt-appearance-fit" class="file-cabinet-bg-select" data-appearance-fit>
                ${DESKTOP_IMAGE_FITS.map((key) => `<option value="${key}"${key === fit ? ' selected' : ''}>${FIT_LABELS[key] || key}</option>`).join('')}
            </select>
        </label>` : '';

    return `
        <div class="display-opt-desktop-appearance${record ? ' is-customized' : ''}" data-desktop-appearance data-desktop-id="${id}">
            <div class="display-opt-desktop-appearance-head">
                <span class="display-options-row-label">Desktop ${id} background</span>
                <span class="display-options-row-hint">${state}</span>
            </div>
            <label class="display-options-row" for="display-opt-appearance-surface">
                <span class="display-options-row-label">Material</span>
                <select id="display-opt-appearance-surface" class="file-cabinet-bg-select" data-appearance-surface>${materialOptionsHtml(record)}</select>
            </label>
            <p class="display-options-row-hint">App default right now: ${escapeHTML(globalHint)}.</p>
            <div class="display-options-row">
                <span class="display-options-row-label">Color</span>
                <span class="display-opt-desktop-appearance-actions">
                    <button type="button" class="display-options-swatch-btn" data-appearance-color title="Desktop ${id} color" aria-label="Desktop ${id} color">
                        <span class="display-options-swatch" style="background:${escapeAttr(color)}" aria-hidden="true"></span>
                    </button>
                    ${hasColor ? '<button type="button" class="btn btn--compact" data-appearance-color-clear>Theme color</button>' : ''}
                </span>
            </div>
            <div class="display-options-row">
                <span class="display-options-row-label">Picture</span>
                <span class="display-opt-desktop-appearance-actions">
                    <button type="button" class="btn btn--compact" data-appearance-image>${hasImage ? 'Change picture' : 'Choose picture'}</button>
                    ${hasImage ? '<button type="button" class="btn btn--compact" data-appearance-image-clear>Remove</button>' : ''}
                </span>
            </div>
            ${fitRow}
            ${record ? '<button type="button" class="btn btn--compact display-opt-desktop-appearance-reset" data-appearance-reset>Use the app default</button>' : ''}
        </div>
    `;
}

/** Write one patch; `desktop:appearance_changed` repaints the canvas and this block. */
function applyPatch(desktopId, patch) {
    DesktopManager.setDesktopAppearance(desktopId, patch);
}

function bind(slot) {
    const panelEl = slot.querySelector('[data-desktop-appearance]');
    if (!panelEl) return;
    const desktopId = Number(panelEl.dataset.desktopId) || activeId();

    panelEl.querySelector('[data-appearance-surface]')?.addEventListener('change', (e) => {
        e.stopPropagation();
        const value = e.target.value;
        applyPatch(desktopId, { surface: value || null });
    });

    panelEl.querySelector('[data-appearance-color]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        const btn = e.currentTarget;
        ColorPicker.open({
            anchor: btn,
            presets: PALETTE_DESKTOP,
            value: DesktopManager.getDesktopAppearance(desktopId)?.color || themeColor(),
            align: 'start',
            onSelect: (color) => applyPatch(desktopId, { color })
        });
    });

    panelEl.querySelector('[data-appearance-color-clear]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        applyPatch(desktopId, { color: null });
    });

    panelEl.querySelector('[data-appearance-image]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        const selectMediaId = DesktopManager.getDesktopAppearance(desktopId)?.imageId || null;
        /* Loaded on demand: the media library drags the whole note/attachment
           surface into the Display Options graph otherwise. */
        import('./mediaLibraryOverlay.js').then(({ MediaLibraryOverlay }) => {
            MediaLibraryOverlay.openPicker({
                label: `Desktop ${desktopId}`,
                selectMediaId,
                onPick: ({ mediaId }) => applyPatch(desktopId, { imageId: mediaId })
            });
        }).catch((err) => console.error('[DesktopAppearance] media library unavailable:', err));
    });

    panelEl.querySelector('[data-appearance-image-clear]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        applyPatch(desktopId, { imageId: null });
    });

    panelEl.querySelector('[data-appearance-fit]')?.addEventListener('change', (e) => {
        e.stopPropagation();
        const fit = DESKTOP_IMAGE_FITS.includes(e.target.value) ? e.target.value : 'cover';
        applyPatch(desktopId, { imageFit: fit });
    });

    panelEl.querySelector('[data-appearance-reset]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        DesktopManager.clearDesktopAppearance(desktopId);
    });
}

function render({ force = false } = {}) {
    if (!_slot) return;
    const id = String(activeId());
    if (!force && _slot.dataset.renderedDesktop === id && _slot.firstElementChild) return;
    _slot.dataset.renderedDesktop = id;
    _slot.innerHTML = desktopAppearancePanelHtml();
    bind(_slot);
}

/**
 * Mount the block into its placeholder. Cheap to call on every modal sync: it
 * only rebuilds when the active desktop changed.
 */
export function mountDesktopAppearancePanel(slot) {
    if (!slot) return;
    if (slot !== _slot) {
        _slot = slot;
        _slot.dataset.renderedDesktop = '';
    }
    render();
}

/** Force a rebuild (the override itself changed while the modal is open). */
export function syncDesktopAppearancePanel() {
    render({ force: true });
}

export const DesktopAppearancePanel = {
    html: desktopAppearancePanelHtml,
    mount: mountDesktopAppearancePanel,
    sync: syncDesktopAppearancePanel
};
