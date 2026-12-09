/**
 * @module {"owns":"per-desktop background tray — the popover behind each desktop tile's material / colour / picture quick menu","related":["desktopManager.js","desktopAppearance.js","displayOptions.js","mediaLibraryOverlay.js","themeSurfaces.js","colorPicker.js","popoverPosition.js"],"events":["desktop:appearance_changed","desktop:count_changed"]}
 *
 * Display Options draws one tile per desktop, so the background override has to
 * be reachable from every tile — a single block can only ever edit the desktop
 * on screen, which made a multi-desktop save look like "Desktop 1 only".
 *
 * One tray instance serves all nine tiles: the tile button anchors it and the
 * desktop id it carries decides which record is written. It deliberately reuses
 * the colour picker's popover shell and the surface picker's rows, so the only
 * new CSS is a `desktop-style-menu` modifier (css/shell-display-options.css).
 */

import { DesktopManager, DESKTOP_IMAGE_FITS, MAX_DESKTOP_COUNT } from './desktopManager.js';
import { ColorPicker, PALETTE_DESKTOP, THEME_DEFAULT_COLOR } from './colorPicker.js';
import { SURFACE_THEME, readSurfacePrefs, surfaceLabel, surfaceOptions } from './themeSurfaces.js';
import { positionPopoverBelowAnchor } from './popoverPosition.js';
import { escapeAttr, escapeHTML } from './domEscape.js';

const FIT_LABELS = { fill: 'Fill', fit: 'Fit', stretch: 'Stretch', tile: 'Tile' };
const DIVIDER = '<div class="color-picker-divider" role="separator"></div>';

/** `--desktop-bg` as the browser resolves it, i.e. the colour an unset desktop shows. */
function themeColor() {
    try {
        const live = getComputedStyle(document.documentElement).getPropertyValue('--desktop-bg').trim();
        return live || THEME_DEFAULT_COLOR;
    } catch {
        return THEME_DEFAULT_COLOR;
    }
}

/** Label of the app-wide desktop material — the value every unset desktop inherits. */
function globalMaterialHint() {
    const id = readSurfacePrefs().desktop;
    return id === SURFACE_THEME ? 'Follows the theme' : surfaceLabel('desktop', id);
}

function validDesktopId(value) {
    const id = Number(value);
    return Number.isInteger(id) && id >= 1 && id <= MAX_DESKTOP_COUNT ? id : 0;
}

/** A material row: a radio inside the menu; the selected one carries the accent. */
function materialRow(option, { selected, disabled }) {
    return `<button
        type="button"
        class="surface-picker-option${selected ? ' is-selected' : ''}"
        role="menuitemradio"
        aria-checked="${selected ? 'true' : 'false'}"
        data-appearance-surface="${escapeAttr(option.id)}"${disabled ? ' disabled' : ''}>
        <span class="surface-picker-name">${escapeHTML(option.label)}</span>
    </button>`;
}

/** An action row — never a radio, so colour / picture / remove stay distinct. */
function actionRow({ attr, label, hint = '', dot = '' }) {
    return `<button type="button" class="surface-picker-option" role="menuitem" ${attr}>
        ${dot}<span class="surface-picker-name">${escapeHTML(label)}</span>
        ${hint ? `<span class="display-options-row-hint">${escapeHTML(hint)}</span>` : ''}
    </button>`;
}

export function desktopAppearanceMenuHtml(desktopId) {
    const id = validDesktopId(desktopId) || DesktopManager.getActiveDesktop();
    const record = DesktopManager.getDesktopAppearance(id);
    const hasImage = Boolean(record?.imageId);
    const hasColor = Boolean(record?.color);
    const surface = record?.surface || '';
    const fit = DESKTOP_IMAGE_FITS.includes(record?.imageFit)
        ? record.imageFit
        : DESKTOP_IMAGE_FITS[0];
    /* App default = "no record at all", so it is selected whenever nothing is stored. */
    const inherits = !record;

    const colorRow = actionRow({
        attr: 'data-appearance-color aria-haspopup="dialog"',
        label: 'Background colour',
        hint: hasColor ? record.color : 'Theme',
        dot: `<span class="color-picker-trigger-dot" aria-hidden="true"
            style="--tile:${escapeAttr(record?.color || themeColor())}"></span>`
    });

    const pictureRow = actionRow({
        attr: 'data-appearance-image aria-haspopup="dialog"',
        label: 'Picture',
        hint: hasImage ? FIT_LABELS[fit] : 'None'
    });

    const fitRow = hasImage ? `<div class="display-options-theme-group-buttons" role="group" aria-label="Picture fit">
        ${DESKTOP_IMAGE_FITS.map((key) => `<button
            type="button"
            class="btn btn--compact${key === fit ? ' active' : ''}"
            data-appearance-fit="${key}"
            aria-pressed="${key === fit ? 'true' : 'false'}">${FIT_LABELS[key] || key}</button>`).join('')}
    </div>` : '';

    return `<div class="color-picker-body">
        <div class="color-picker-label">Desktop ${id} · background</div>
        <div class="surface-picker-list" role="menu" aria-label="Desktop ${id} background">
            <button
                type="button"
                class="surface-picker-option${inherits ? ' is-selected' : ''}"
                role="menuitemradio"
                aria-checked="${inherits ? 'true' : 'false'}"
                data-appearance-inherit>
                <span class="surface-picker-name">App default</span>
                <span class="display-options-row-hint">${escapeHTML(globalMaterialHint())}</span>
            </button>
            ${surfaceOptions('desktop').map((option) => materialRow(option, {
                selected: !inherits && !hasImage && surface === option.id,
                /* A picture outranks a material (image > colour > material), so the
                   materials stay visible but inert until it is removed — no silent drop. */
                disabled: hasImage
            })).join('')}
            ${DIVIDER}
            ${colorRow}
            ${hasColor ? actionRow({ attr: 'data-appearance-color-clear', label: 'Use the theme colour' }) : ''}
            ${pictureRow}
            ${hasImage ? actionRow({ attr: 'data-appearance-image-clear', label: 'Remove picture' }) : ''}
        </div>
        ${fitRow}
    </div>`;
}

export const DesktopAppearanceMenu = {
    popover: null,
    anchor: null,
    desktopId: 0,
    cleanup: null,

    ensurePopover() {
        if (this.popover && this.popover.isConnected) return this.popover;
        const popover = document.createElement('div');
        /* Same shell as the colour picker + note surface tray, plus the modifier
           that widens it for the right-aligned hints. */
        popover.className = 'color-picker-popover surface-picker-popover desktop-style-menu is-hidden';
        popover.setAttribute('role', 'dialog');
        popover.setAttribute('aria-label', 'Desktop background');
        document.body.appendChild(popover);
        this.popover = popover;
        return popover;
    },

    position() {
        if (!this.popover || !this.anchor) return;
        /* Measure while visible: a display:none popover reports a 0×0 box. */
        const previous = this.popover.style.visibility;
        this.popover.style.visibility = 'hidden';
        positionPopoverBelowAnchor(this.popover, this.anchor, { gap: 6 });
        this.popover.style.visibility = previous;
    },

    render({ focus = '' } = {}) {
        if (!this.popover || !this.desktopId) return;
        this.popover.innerHTML = desktopAppearanceMenuHtml(this.desktopId);
        this.bind();
        this.position();
        /* Re-rendering replaces the row that was clicked — keep the keyboard
           where the user was instead of dropping focus on <body>. */
        if (focus) this.popover.querySelector(focus)?.focus();
    },

    open({ anchor, desktopId } = {}) {
        const id = validDesktopId(desktopId);
        if (!anchor || !id) return;
        /* The tile's own button toggles its tray. */
        if (this.isOpen() && this.anchor === anchor && this.desktopId === id) {
            this.close();
            return;
        }
        this.close();
        this.anchor = anchor;
        this.desktopId = id;

        const popover = this.ensurePopover();
        this.render();
        popover.classList.remove('is-hidden');
        anchor.setAttribute('aria-expanded', 'true');
        this.position();

        const onPointerDown = (event) => {
            if (popover.contains(event.target) || anchor.contains(event.target)) return;
            this.close();
        };
        const onKeyDown = (event) => {
            if (event.key !== 'Escape') return;
            /* Capture phase: the Display Options modal also listens for Escape on
               document, so without this Escape would close the modal too. */
            event.preventDefault();
            event.stopPropagation();
            this.close();
            anchor.focus?.();
        };
        const onScroll = (event) => {
            /* Same trope as ColorPicker / SurfacePicker: scrolling the modal body
               would leave the tray floating over a moved tile. */
            if (popover.contains(event.target)) return;
            this.close();
        };
        document.addEventListener('pointerdown', onPointerDown, true);
        document.addEventListener('keydown', onKeyDown, true);
        document.addEventListener('scroll', onScroll, true);
        this.cleanup = () => {
            document.removeEventListener('pointerdown', onPointerDown, true);
            document.removeEventListener('keydown', onKeyDown, true);
            document.removeEventListener('scroll', onScroll, true);
        };

        popover.querySelector('.surface-picker-option.is-selected')?.focus();
    },

    bind() {
        const popover = this.popover;
        if (!popover) return;
        const id = this.desktopId;

        popover.querySelector('[data-appearance-inherit]')?.addEventListener('click', () => {
            /* Close first: the store event would otherwise re-render a tray that
               is about to disappear. */
            this.close();
            DesktopManager.clearDesktopAppearance(id);
        });

        popover.querySelectorAll('[data-appearance-surface]').forEach((row) => {
            row.addEventListener('click', () => {
                const surface = row.dataset.appearanceSurface;
                DesktopManager.setDesktopAppearance(id, { surface });
                this.render({ focus: `[data-appearance-surface="${surface}"]` });
            });
        });

        popover.querySelector('[data-appearance-color]')?.addEventListener('click', () => {
            /* Anchor the palette on the tile button: the row goes away with the
               tray, and the tile is what the user is looking at anyway. */
            const anchor = this.anchor;
            this.close();
            if (!anchor) return;
            ColorPicker.open({
                anchor,
                presets: PALETTE_DESKTOP,
                value: DesktopManager.getDesktopAppearance(id)?.color || themeColor(),
                align: 'start',
                onSelect: (color) => DesktopManager.setDesktopAppearance(id, { color })
            });
        });

        popover.querySelector('[data-appearance-color-clear]')?.addEventListener('click', () => {
            DesktopManager.setDesktopAppearance(id, { color: null });
            /* This row disappears; hand focus back to the colour row. */
            this.render({ focus: '[data-appearance-color]' });
        });

        popover.querySelector('[data-appearance-image]')?.addEventListener('click', () => {
            const anchor = this.anchor;
            const selectMediaId = DesktopManager.getDesktopAppearance(id)?.imageId || null;
            this.close();
            /* Loaded on demand: the media library drags the whole note/attachment
               surface into the Display Options graph otherwise. */
            import('./mediaLibraryOverlay.js').then(({ MediaLibraryOverlay }) => {
                MediaLibraryOverlay.openPicker({
                    label: `Desktop ${id}`,
                    selectMediaId,
                    onPick: ({ mediaId }) => {
                        DesktopManager.setDesktopAppearance(id, { imageId: mediaId });
                        /* Re-open so Fill / Fit / Stretch / Tile is one click away. */
                        if (anchor?.isConnected) this.open({ anchor, desktopId: id });
                    }
                });
            }).catch((err) => console.error('[DesktopAppearance] media library unavailable:', err));
        });

        popover.querySelector('[data-appearance-image-clear]')?.addEventListener('click', () => {
            DesktopManager.setDesktopAppearance(id, { imageId: null });
            /* Materials come back to life, so land on the picture row again. */
            this.render({ focus: '[data-appearance-image]' });
        });

        popover.querySelectorAll('[data-appearance-fit]').forEach((chip) => {
            chip.addEventListener('click', () => {
                const fit = DESKTOP_IMAGE_FITS.includes(chip.dataset.appearanceFit)
                    ? chip.dataset.appearanceFit
                    : DESKTOP_IMAGE_FITS[0];
                DesktopManager.setDesktopAppearance(id, { imageFit: fit });
                this.render({ focus: `[data-appearance-fit="${fit}"]` });
            });
        });
    },

    close() {
        this.cleanup?.();
        this.cleanup = null;
        this.anchor?.setAttribute('aria-expanded', 'false');
        this.anchor = null;
        this.desktopId = 0;
        this.popover?.classList.add('is-hidden');
    },

    isOpen() {
        return Boolean(this.popover && !this.popover.classList.contains('is-hidden'));
    },

    /** The store changed underneath the open tray (reset, another tab, note move). */
    refresh() {
        if (!this.isOpen() || !this.desktopId) return;
        if (this.desktopId > DesktopManager.getDesktopCount()) {
            this.close();
            return;
        }
        this.render();
    },

    html: desktopAppearanceMenuHtml
};

/* Module-level listeners: the tray must stay honest when the store changes
   underneath it (reset desktops, another tab, a media delete). */
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('desktop:appearance_changed', () => DesktopAppearanceMenu.refresh());
    window.addEventListener('desktop:count_changed', () => DesktopAppearanceMenu.refresh());
}
