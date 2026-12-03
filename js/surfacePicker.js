/** @module {"owns":"per-note background material popover — the card-act--surface tray", "related":["noteQuickActions.js","themeSurfaces.js","icons.js"]} */

/**
 * A tiny popover that lets one note pin its own surface material
 * (`item.cardSurface`). It deliberately reuses the colour picker's popover shell
 * so both trays share position, blur and dismiss behaviour.
 */

import { escapeHTML, escapeAttr } from './domEscape.js';
import {
    SURFACE_NONE,
    SURFACE_THEME,
    normalizeCardSurface,
    surfaceLabel,
    surfaceOptions
} from './themeSurfaces.js';

const THEME_DEFAULT_LABEL = 'Theme default';
const NONE_LABEL = 'Plain (no material)';

function optionLabel(id) {
    if (id === '') return THEME_DEFAULT_LABEL;
    if (id === SURFACE_NONE) return NONE_LABEL;
    return surfaceLabel('card', id);
}

function buildListHtml(selected) {
    return [
        { value: '', label: optionLabel('') },
        { value: SURFACE_NONE, label: optionLabel(SURFACE_NONE) },
        ...surfaceOptions('card')
            .filter((option) => option.id !== SURFACE_THEME && option.id !== SURFACE_NONE)
            .map((option) => ({ value: option.id, label: option.label }))
    ].map((option) => {
        const isSelected = option.value === selected;
        return `<button type="button" class="surface-picker-option${isSelected ? ' is-selected' : ''}" role="menuitemradio" aria-checked="${isSelected ? 'true' : 'false'}" data-surface-value="${escapeAttr(option.value)}">
            <span class="surface-picker-name">${escapeHTML(option.label)}</span>
        </button>`;
    }).join('');
}

export const SurfacePicker = {
    popover: null,
    anchor: null,
    onSelect: null,
    cleanup: null,

    ensurePopover() {
        if (this.popover && this.popover.isConnected) return this.popover;
        const popover = document.createElement('div');
        popover.className = 'color-picker-popover surface-picker-popover is-hidden';
        popover.setAttribute('role', 'dialog');
        popover.setAttribute('aria-label', 'Note background material');
        document.body.appendChild(popover);
        this.popover = popover;
        return popover;
    },

    position(anchor, popover) {
        const rect = anchor.getBoundingClientRect();
        const margin = 8;
        popover.style.visibility = 'hidden';
        popover.classList.remove('is-hidden');
        const size = popover.getBoundingClientRect();
        let left = rect.right - size.width;
        if (left < margin) left = margin;
        if (left + size.width > window.innerWidth - margin) {
            left = Math.max(margin, window.innerWidth - margin - size.width);
        }
        let top = rect.bottom + 6;
        if (top + size.height > window.innerHeight - margin) {
            top = Math.max(margin, rect.top - size.height - 6);
        }
        popover.style.left = `${Math.round(left)}px`;
        popover.style.top = `${Math.round(top)}px`;
        popover.style.visibility = '';
    },

    open({ anchor, value = '', onSelect } = {}) {
        if (!anchor || typeof onSelect !== 'function') return;
        this.close();
        const selected = normalizeCardSurface(value);
        this.anchor = anchor;
        this.onSelect = onSelect;

        const popover = this.ensurePopover();
        popover.innerHTML = `<div class="color-picker-body">
            <div class="color-picker-label">Background material</div>
            <div class="surface-picker-list" role="menu">${buildListHtml(selected)}</div>
        </div>`;

        popover.querySelectorAll('.surface-picker-option').forEach((option) => {
            option.addEventListener('click', (event) => {
                event.stopPropagation();
                const next = option.dataset.surfaceValue || '';
                this.close();
                this.onSelect?.(next);
            });
        });

        anchor.setAttribute('aria-expanded', 'true');
        this.position(anchor, popover);

        const onPointerDown = (event) => {
            if (popover.contains(event.target) || anchor.contains(event.target)) return;
            this.close();
        };
        const onKeyDown = (event) => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            event.stopPropagation();
            this.close();
        };
        document.addEventListener('pointerdown', onPointerDown, true);
        document.addEventListener('keydown', onKeyDown, true);
        this.cleanup = () => {
            document.removeEventListener('pointerdown', onPointerDown, true);
            document.removeEventListener('keydown', onKeyDown, true);
        };
    },

    close() {
        this.cleanup?.();
        this.cleanup = null;
        this.anchor?.setAttribute('aria-expanded', 'false');
        this.anchor = null;
        this.popover?.classList.add('is-hidden');
    },

    isOpen() {
        return Boolean(this.popover && !this.popover.classList.contains('is-hidden'));
    }
};
