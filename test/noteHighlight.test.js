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
