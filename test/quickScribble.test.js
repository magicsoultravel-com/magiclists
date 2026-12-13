// test/quickScribble.test.js
// The scribble crop rect and the live point-thinning guard are pure geometry:
// they must agree with how quickScribble.js arms the copy region and accepts
// drag points, without needing a DOM. The canvas painting itself (committed
// bake + rAF live tail) is exercised in the browser.
//
// Run with: npm test
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    clampScribbleRect,
    normalizeScribbleRect,
    shouldAcceptScribblePoint
} from '../js/scribbleInk.js';

describe('shouldAcceptScribblePoint (live thinning guard)', () => {
    it('always accepts the first point after a press', () => {
        assert.equal(shouldAcceptScribblePoint(null, { x: 5, y: 5 }, 1.5), true);
        assert.equal(shouldAcceptScribblePoint(undefined, { x: 5, y: 5 }, 1.5), true);
    });

    it('rejects points closer than the spacing, accepts beyond it', () => {
        const prev = { x: 10, y: 10 };
        assert.equal(shouldAcceptScribblePoint(prev, { x: 10.5, y: 10 }, 1.5), false);
        assert.equal(shouldAcceptScribblePoint(prev, { x: 12, y: 10 }, 1.5), true);
        // Diagonal: 1.1² + 1.1² = 2.42 < 1.5² = 2.25? No — 2.42 ≥ 2.25, accepted.
        assert.equal(shouldAcceptScribblePoint(prev, { x: 11.1, y: 11.1 }, 1.5), true);
        assert.equal(shouldAcceptScribblePoint(prev, { x: 10.9, y: 10.9 }, 1.5), false);
    });

    it('rejects a missing point', () => {
        assert.equal(shouldAcceptScribblePoint({ x: 0, y: 0 }, null, 1.5), false);
    });
});

describe('normalizeScribbleRect (armed crop region)', () => {
    it('normalizes either drag direction', () => {
        assert.deepEqual(
            normalizeScribbleRect({ x: 10, y: 20 }, { x: 110, y: 70 }),
            { x: 10, y: 20, width: 100, height: 50 }
        );
        assert.deepEqual(
            normalizeScribbleRect({ x: 110, y: 70 }, { x: 10, y: 20 }),
            { x: 10, y: 20, width: 100, height: 50 }
        );
    });

    it('rejects sub-minimum drags (a click is not a crop)', () => {
        assert.equal(normalizeScribbleRect({ x: 10, y: 10 }, { x: 12, y: 60 }), null);
        assert.equal(normalizeScribbleRect({ x: 10, y: 10 }, { x: 60, y: 12 }), null);
        assert.equal(normalizeScribbleRect({ x: 10, y: 10 }, { x: 10, y: 10 }), null);
    });

    it('rejects missing or non-finite corners', () => {
        assert.equal(normalizeScribbleRect(null, { x: 1, y: 1 }), null);
        assert.equal(normalizeScribbleRect({ x: NaN, y: 1 }, { x: 9, y: 9 }), null);
    });
});

describe('clampScribbleRect (viewport clamp)', () => {
    it('clips negative origins and oversize regions into the viewport', () => {
        assert.deepEqual(
            clampScribbleRect({ x: -20, y: 10, width: 500, height: 500 }, 800, 600),
            { x: 0, y: 10, width: 500, height: 500 }
        );
        assert.deepEqual(
            clampScribbleRect({ x: 700, y: 500, width: 500, height: 500 }, 800, 600),
            { x: 700, y: 500, width: 100, height: 100 }
        );
    });

    it('returns null when nothing usable remains inside', () => {
        assert.equal(clampScribbleRect(null, 800, 600), null);
        assert.equal(clampScribbleRect({ x: 900, y: 10, width: 50, height: 50 }, 800, 600), null);
        assert.equal(clampScribbleRect({ x: 10, y: 10, width: 0, height: 50 }, 800, 600), null);
        assert.equal(clampScribbleRect({ x: 10, y: 10, width: 50, height: 50 }, 0, 600), null);
    });

    it('passes a fully-inside rect through unchanged', () => {
        assert.deepEqual(
            clampScribbleRect({ x: 10, y: 20, width: 100, height: 50 }, 800, 600),
            { x: 10, y: 20, width: 100, height: 50 }
        );
    });
});
