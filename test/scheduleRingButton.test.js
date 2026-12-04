// test/scheduleRingButton.test.js
// The scheduled backup ring moved from its own sidebar button onto the single
// "Backup & transfer" manager button. This guards the two things that are easy
// to lose: the ring is still painted while a schedule is armed (progress +
// countdown title), and the manager glyph is never replaced by it.
// Run with: npm test
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { RING_CIRCUMFERENCE, buildRingMarkup, syncScheduleRingButton } from '../js/scheduleRingButton.js';

const RING = '.schedule-export-btn__ring';
const PROGRESS = '.schedule-export-btn__ring-progress';

/** Element stub: classList/style/querySelector/insertAdjacentHTML/innerHTML. */
function makeButton() {
    const classes = new Set();
    const props = {};
    const attrs = {};
    let ring = null;

    const makeRing = () => ({
        attrs: {},
        style: {},
        removed: false,
        setAttribute(name, value) { this.attrs[name] = String(value); },
        getAttribute(name) { return name in this.attrs ? this.attrs[name] : null; },
        remove() { this.removed = true; ring = null; }
    });

    const btn = {
        title: '',
        inserted: null,
        get ring() { return ring; },
        classList: {
            toggle(name, force) {
                const on = force === undefined ? !classes.has(name) : !!force;
                if (on) classes.add(name); else classes.delete(name);
                return on;
            },
            contains(name) { return classes.has(name); }
        },
        style: {
            setProperty(name, value) { props[name] = String(value); },
            removeProperty(name) { delete props[name]; }
        },
        getProperty(name) { return name in props ? props[name] : null; },
        setAttribute(name, value) { attrs[name] = String(value); },
        getAttribute(name) { return name in attrs ? attrs[name] : null; },
        querySelector(selector) {
            if (selector === RING || selector === PROGRESS) return ring;
            return null;
        },
        insertAdjacentHTML(position, html) {
            btn.inserted = { position, html };
            ring = makeRing();
        },
        set innerHTML(html) {
            btn.html = html;
            ring = String(html).includes('schedule-export-btn__ring') ? makeRing() : null;
        },
        get innerHTML() { return btn.html || ''; }
    };
    return btn;
}
describe('schedule ring · manager button', () => {
    it('paints a full ring with the countdown label while armed', () => {
        const btn = makeButton();
        syncScheduleRingButton(btn, {
            armed: true,
            paused: false,
            progress: 0.25,
            title: 'Backup & transfer · auto in 22m 30s',
            ariaLabel: 'Backup and transfer · auto in 22m 30s'
        }, { variant: 'manager' });

        assert.equal(btn.inserted.position, 'afterbegin');
        assert.match(btn.inserted.html, /schedule-export-btn__ring-progress/);
        assert.equal(btn.classList.contains('is-armed'), true);
        assert.equal(btn.classList.contains('is-paused'), false);
        assert.equal(btn.getProperty('--schedule-progress'), '0.25');
        assert.equal(btn.ring.getAttribute('stroke-dashoffset'), String(RING_CIRCUMFERENCE * 0.75));
        assert.equal(btn.title, 'Backup & transfer · auto in 22m 30s');
        assert.equal(btn.getAttribute('aria-label'), 'Backup and transfer · auto in 22m 30s');
        // The manager glyph lives in the tray markup — the ring module must not
        // rewrite innerHTML on this variant.
        assert.equal(btn.innerHTML, '');
    });

    it('keeps the existing ring and only moves the arc on the next tick', () => {
        const btn = makeButton();
        const state = { armed: true, progress: 0.5, title: 'a', ariaLabel: 'a' };
        syncScheduleRingButton(btn, state, { variant: 'manager' });
        const first = btn.inserted;
        syncScheduleRingButton(btn, { ...state, progress: 0.5 }, { variant: 'manager' });
        assert.equal(btn.inserted, first, 'ring markup must not be re-inserted');
        assert.equal(btn.ring.getAttribute('stroke-dashoffset'), String(RING_CIRCUMFERENCE * 0.5));
    });

    it('marks the paused state so the arc takes the paused colour', () => {
        const btn = makeButton();
        syncScheduleRingButton(btn, { armed: true, paused: true, progress: 1, title: 'p', ariaLabel: 'p' }, { variant: 'manager' });
        assert.equal(btn.classList.contains('is-paused'), true);
        assert.equal(btn.ring.getAttribute('stroke-dashoffset'), String(RING_CIRCUMFERENCE * 0));
    });

    it('strips the ring and restores the idle label when the timer stops', () => {
        const btn = makeButton();
        syncScheduleRingButton(btn, { armed: true, progress: 0.4, title: 'armed', ariaLabel: 'armed' }, { variant: 'manager' });
        const ring = btn.ring;
        syncScheduleRingButton(btn, { armed: false, title: 'Backup & transfer', ariaLabel: 'Backup and transfer' }, { variant: 'manager' });

        assert.equal(ring.removed, true);
        assert.equal(btn.ring, null);
        assert.equal(btn.classList.contains('is-armed'), false);
        assert.equal(btn.getProperty('--schedule-progress'), null);
        assert.equal(btn.title, 'Backup & transfer');
        assert.equal(btn.getAttribute('aria-label'), 'Backup and transfer');
    });

    it('clamps progress into 0..1', () => {
        const over = makeButton();
        syncScheduleRingButton(over, { armed: true, progress: 4, title: 't', ariaLabel: 't' }, { variant: 'manager' });
        assert.equal(over.ring.getAttribute('stroke-dashoffset'), '0');

        const under = makeButton();
        syncScheduleRingButton(under, { armed: true, progress: -3, title: 't', ariaLabel: 't' }, { variant: 'manager' });
        assert.equal(under.ring.getAttribute('stroke-dashoffset'), String(RING_CIRCUMFERENCE));

        const junk = makeButton();
        syncScheduleRingButton(junk, { armed: true, progress: 'nope', title: 't', ariaLabel: 't' }, { variant: 'manager' });
        assert.equal(junk.ring.getAttribute('stroke-dashoffset'), String(RING_CIRCUMFERENCE));
    });

    it('ignores a missing button (logged out / popout window)', () => {
        assert.doesNotThrow(() => syncScheduleRingButton(null, { armed: true }, { variant: 'manager' }));
    });
});


describe('schedule ring · legacy standalone button', () => {
    it('still owns its own markup: ring + schedule glyph', () => {
        const btn = makeButton();
        syncScheduleRingButton(btn, {
            armed: true,
            progress: 0.5,
            title: 'Scheduled backup auto in 5m',
            ariaLabel: 'Scheduled backup auto in 5m'
        }, { variant: 'icon' });
        assert.match(btn.innerHTML, /schedule-export-btn__ring/);
        assert.match(btn.innerHTML, /schedule-export-btn__icon/);
        assert.equal(btn.ring.style.opacity, '1');
        assert.equal(btn.ring.getAttribute('stroke-dashoffset'), String(RING_CIRCUMFERENCE * 0.5));
        assert.equal(btn.title, 'Scheduled backup auto in 5m');
    });

    it('hides the arc while disarmed but keeps the button mounted', () => {
        const btn = makeButton();
        syncScheduleRingButton(btn, { armed: false, title: 'Scheduled backup', ariaLabel: 'Scheduled backup' }, { variant: 'icon' });
        assert.equal(btn.classList.contains('is-armed'), false);
        assert.equal(btn.ring.style.opacity, '0');
        assert.equal(btn.title, 'Scheduled backup');
    });
});

describe('ring markup', () => {
    it('matches the circumference the progress math uses', () => {
        assert.match(buildRingMarkup(), new RegExp(`stroke-dasharray="${RING_CIRCUMFERENCE}"`));
        assert.match(buildRingMarkup(), /schedule-export-btn__ring-track/);
    });
});

