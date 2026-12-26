// test/popoverPosition.test.js
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { computeAbovePlacement } from '../js/popoverPosition.js';

const viewport = { width: 1000, height: 800 };
const size = { width: 120, height: 32 };

describe('computeAbovePlacement', () => {
    it('places the popover centred above the rect', () => {
        const rect = { left: 200, right: 400, width: 200, top: 300, bottom: 320 };
        const pos = computeAbovePlacement(rect, size, viewport);
        assert.equal(pos.left, 240);
        assert.equal(pos.top, 300 - 32 - 8);
    });

    it('supports right alignment', () => {
        const rect = { left: 200, right: 400, width: 200, top: 300, bottom: 320 };
        const pos = computeAbovePlacement(rect, size, viewport, { align: 'right' });
        assert.equal(pos.left, 280);
    });

    it('flips below when there is no room above', () => {
        const rect = { left: 200, right: 400, width: 200, top: 10, bottom: 30 };
        const pos = computeAbovePlacement(rect, size, viewport);
        assert.equal(pos.top, 38);
    });

    it('clamps to the viewport edges', () => {
        const rightRect = { left: 900, right: 1000, width: 100, top: 300, bottom: 320 };
        assert.equal(computeAbovePlacement(rightRect, size, viewport).left, 1000 - 120 - 8);
        const leftRect = { left: 0, right: 40, width: 40, top: 300, bottom: 320 };
        assert.equal(computeAbovePlacement(leftRect, size, viewport).left, 8);
    });
});
