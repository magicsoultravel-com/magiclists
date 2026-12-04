/**
 * @module {"owns":"scheduled-backup progress ring painted onto a sidebar tray button","related":["scheduledBackup.js","noteQuickActions.js","icons.js"]}
 *
 * The scheduled backup used to have its own tray button that drew a countdown
 * ring around its glyph. That button is gone (one "Backup & transfer" manager
 * button replaced the whole cluster), so the same ring is now painted onto the
 * manager button while a schedule is armed — the icon keeps the at-a-glance
 * progress the old one had.
 *
 * Two variants:
 *  - `icon`    — the old standalone button: ring + schedule glyph are owned here.
 *  - `manager` — the quick-action tray already drew the manager glyph, so only
 *                add the ring while armed and take it back off when stopped.
 */
import { ACTION_ICONS } from './icons.js';

export const RING_CIRCUMFERENCE = 2 * Math.PI * 11;

const RING_SELECTOR = '.schedule-export-btn__ring';
const PROGRESS_SELECTOR = '.schedule-export-btn__ring-progress';

/**
 * Ring SVG only — no icon. Sits absolutely over the button glyph.
 * @returns {string}
 */
export function buildRingMarkup() {
    return `<svg class="schedule-export-btn__ring" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <circle class="schedule-export-btn__ring-track" cx="12" cy="12" r="11" fill="none" stroke-width="2"/>
                <circle class="schedule-export-btn__ring-progress" cx="12" cy="12" r="11" fill="none" stroke-width="2"
                    stroke-dasharray="${RING_CIRCUMFERENCE}" stroke-dashoffset="${RING_CIRCUMFERENCE}" transform="rotate(-90 12 12)"/>
            </svg>`;
}

function paintProgress(btn, progress) {
    const circle = btn.querySelector?.(PROGRESS_SELECTOR);
    if (!circle) return;
    circle.setAttribute('stroke-dashoffset', String(RING_CIRCUMFERENCE * (1 - progress)));
}

function applyLabels(btn, title, ariaLabel) {
    btn.title = title;
    btn.setAttribute('aria-label', ariaLabel || title);
}

/**
 * Paint the armed/paused state + countdown progress onto a tray button.
 *
 * @param {HTMLElement|null} btn
 * @param {{ armed?: boolean, paused?: boolean, progress?: number, title?: string, ariaLabel?: string }} state
 * @param {{ variant?: 'icon'|'manager' }} [opts]
 */
export function syncScheduleRingButton(btn, state = {}, { variant = 'manager' } = {}) {
    if (!btn) return;

    const armed = !!state.armed;
    const paused = armed && !!state.paused;
    const raw = Number(state.progress);
    const progress = armed ? Math.min(1, Math.max(0, Number.isFinite(raw) ? raw : 0)) : 0;
    const title = String(state.title ?? '');
    const ariaLabel = String(state.ariaLabel ?? title);

    btn.classList.toggle('is-armed', armed);
    btn.classList.toggle('is-paused', paused);
    if (armed) btn.style.setProperty('--schedule-progress', String(progress));
    else btn.style.removeProperty?.('--schedule-progress');

    if (variant === 'icon') {
        // The standalone button owns its own markup: build the ring once, then
        // only move the progress arc.
        if (!btn.querySelector?.(RING_SELECTOR)) {
            btn.innerHTML = `${buildRingMarkup()}<span class="schedule-export-btn__icon">${ACTION_ICONS.scheduleExport}</span>`;
        }
        paintProgress(btn, progress);
        const circle = btn.querySelector?.(PROGRESS_SELECTOR);
        if (circle) circle.style.opacity = armed ? '1' : '0';
        applyLabels(btn, title, ariaLabel);
        return;
    }

    // Manager variant: never steal the manager glyph. Decorate while armed,
    // strip the ring back off when the timer stops/disarms.
    const ring = btn.querySelector?.(RING_SELECTOR);
    if (armed) {
        if (!ring) btn.insertAdjacentHTML?.('afterbegin', buildRingMarkup());
        paintProgress(btn, progress);
    } else {
        ring?.remove?.();
    }
    applyLabels(btn, title, ariaLabel);
}
