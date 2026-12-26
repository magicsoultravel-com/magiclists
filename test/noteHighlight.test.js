// test/noteHighlight.test.js
// Pure (DOM-free) checks for the inline highlight whitelist: token set,
// isHighlightToken, and hasRichMarkup recognition of <mark> tags.
//
// Run with: npm test
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

const { HIGHLIGHT_TOKENS, isHighlightToken, hasRichMarkup } = await import('../js/richText.js');

describe('note highlight whitelist', () => {
    it('exposes the four highlight tokens', () => {
        assert.deepEqual(HIGHLIGHT_TOKENS, ['yellow', 'green', 'blue', 'pink']);
    });

    it('validates tokens', () => {
        assert.equal(isHighlightToken('yellow'), true);
        assert.equal(isHighlightToken('green'), true);
        assert.equal(isHighlightToken('blue'), true);
        assert.equal(isHighlightToken('pink'), true);
        assert.equal(isHighlightToken('red'), false);
        assert.equal(isHighlightToken(''), false);
        assert.equal(isHighlightToken(undefined), false);
    });

    it('detects <mark> tags as rich markup', () => {
        assert.equal(hasRichMarkup('<mark data-hl="yellow">hi</mark>'), true);
        assert.equal(hasRichMarkup('<mark>hi</mark>'), true);
        assert.equal(hasRichMarkup('plain text'), false);
    });
});

const { rectContainsRect } = await import('../js/noteHighlightPalette.js');

describe('rectContainsRect', () => {
    it('contains a rect fully inside another (tolerant)', () => {
        const outer = { left: 0, right: 100, top: 0, bottom: 50 };
        const inner = { left: 10, right: 90, top: 5, bottom: 45 };
        assert.equal(rectContainsRect(outer, inner), true);
    });
    it('rejects a rect that pokes out', () => {
        const outer = { left: 0, right: 100, top: 0, bottom: 50 };
        const inner = { left: 90, right: 110, top: 5, bottom: 45 };
        assert.equal(rectContainsRect(outer, inner), false);
    });
});

const { CARD_ICONS, FORMAT_ICONS } = await import('../js/icons.js');

describe('note highlight palette icons', () => {
    it('defines the trigger and clear icons', () => {
        assert.equal(typeof FORMAT_ICONS.highlighter, 'string');
        assert.match(FORMAT_ICONS.highlighter, /^<svg /);
        assert.equal(typeof CARD_ICONS.close, 'string');
        assert.match(CARD_ICONS.close, /^<svg /);
    });
});
