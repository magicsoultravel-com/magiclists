// test/floatResizeDelta.test.js
// Regression: bindFloatResize must resize when called WITHOUT a pointerDelta
// option (the sidebar-undock usage). Previously the move handler called the
// option unconditionally, threw on first move, and resize silently did nothing.
// Run with: npm test
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { bindFloatResize, mountFloatChrome } from '../js/desktopFloatChrome.js';

globalThis.window = { innerWidth: 1000, innerHeight: 800 };

function stubStyle() {
    const map = new Map();
    return {
        setProperty: (k, v) => map.set(k, String(v)),
        getPropertyValue: (k) => map.get(k) || '',
        removeProperty: (k) => map.delete(k),
        _map: map
    };
}

function stubHandle(axis) {
    const listeners = new Map();
    return {
        dataset: { axis },
        addEventListener: (type, fn) => listeners.set(type, fn),
        setPointerCapture: () => {},
        releasePointerCapture: () => {},
        _fire: (type, e) => listeners.get(type)?.(e)
    };
}

function stubPanel() {
    const handles = ['n', 's', 'e', 'w', 'nw', 'ne', 'sw', 'se'].map(stubHandle);
    const style = stubStyle();
    const panel = {
        offsetWidth: 220,
        offsetHeight: 180,
        offsetLeft: 100,
        offsetTop: 80,
        style,
        classList: { add: () => {}, remove: () => {}, toggle: () => {} },
        querySelectorAll: (sel) => (sel.includes('.ff-resize') ? handles : []),
        getBoundingClientRect: () => ({ left: 100, top: 80, width: 220, height: 180 })
    };
    return { panel, handles, byAxis: Object.fromEntries(handles.map((h) => [h.dataset.axis, h])) };
}

const ev = (type, x, y) => ({
    type,
    button: 0,
    clientX: x,
    clientY: y,
    pointerId: 1,
    preventDefault: () => {},
    stopPropagation: () => {}
});

describe('bindFloatResize · default pointerDelta', () => {
    it('grows via SE without an explicit pointerDelta', () => {
        const { panel, byAxis } = stubPanel();
        bindFloatResize(panel, { mins: { w: 160, h: 120 } });
        const se = byAxis.se;
        se._fire('pointerdown', ev('pointerdown', 320, 260));
        se._fire('pointermove', ev('pointermove', 420, 340));
        assert.equal(panel.style.width, '320px');
        assert.equal(panel.style.height, '260px');
        se._fire('pointerup', ev('pointerup', 420, 340));
    });

    it('shrinks via SE to the minimums without an explicit pointerDelta', () => {
        const { panel, byAxis } = stubPanel();
        bindFloatResize(panel, { mins: { w: 160, h: 120 } });
        const se = byAxis.se;
        se._fire('pointerdown', ev('pointerdown', 320, 260));
        se._fire('pointermove', ev('pointermove', 200, 180));
        assert.equal(panel.style.width, '160px');
        assert.equal(panel.style.height, '120px');
        se._fire('pointerup', ev('pointerup', 200, 180));
    });

    it('mounts handles through mountFloatChrome', () => {
        const created = [];
        const layer = {
            querySelector: () => null,
            insertAdjacentHTML: (_pos, html) => created.push(html)
        };
        const el = {
            querySelector: () => layer,
            appendChild: () => {}
        };
        mountFloatChrome(el, { resizable: true, mode: 'tool' });
        assert.ok(created.join('').includes('data-axis="se"'));
    });
});
