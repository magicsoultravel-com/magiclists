// test/viewportCapture.test.js
// Scribble Copy once returned an ink-only image: the base raster (calendar
// tool panel) was missing because the capture clone lost its html/body
// flex-height chain, its <html data-…> theme attributes, and its live canvas
// bitmaps — and failed SVG loads silently degraded to "background + ink".
// These tests pin the pure pieces of the fix; the raster itself is exercised
// in the browser.
//
// Run with: npm test
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    buildCaptureCss,
    canvasToDataUrl,
    copyElementAttrs,
    copyScrollPositions,
    serializeXml
} from '../js/viewportCapture.js';

describe('buildCaptureCss (capture-only stylesheet)', () => {
    it('pins the flex height chain the clone would otherwise lose', () => {
        const css = buildCaptureCss({ w: 1280, h: 800 });
        assert.match(css, /html,body\{height:100% !important/);
        assert.match(css, /body\{display:flex !important/);
        assert.match(css, /\.workspace-shell\{height:800px !important;flex:0 0 800px !important/);
    });

    it('hides the boot overlay and freezes motion state', () => {
        const css = buildCaptureCss({ w: 1280, h: 800 });
        assert.match(css, /#app-boot\{display:none !important;\}/);
        assert.match(css, /\*,\*::before,\*::after\{animation:none !important;transition:none !important;\}/);
    });
});

describe('copyElementAttrs (theme state carry-over)', () => {
    function fakeEl(attrs) {
        const values = new Map(Object.entries(attrs));
        return {
            attributes: Array.from(values, ([name, value]) => ({ name, value })),
            setAttribute(name, value) { values.set(name, String(value)); },
            get(name) { return values.get(name); }
        };
    }

    it('copies data-* theme attrs but skips inline style', () => {
        const from = fakeEl({
            'data-app-theme': 'nebula',
            'data-theme-skin': '1',
            'data-desktop-zoom': '0.8',
            style: '--desktop-bg:#000;'
        });
        const to = fakeEl({});
        copyElementAttrs(from, to);
        assert.equal(to.get('data-app-theme'), 'nebula');
        assert.equal(to.get('data-theme-skin'), '1');
        assert.equal(to.get('data-desktop-zoom'), '0.8');
        assert.equal(to.get('style'), undefined);
    });

    it('tolerates missing elements', () => {
        assert.doesNotThrow(() => copyElementAttrs(null, fakeEl({})));
        assert.doesNotThrow(() => copyElementAttrs(fakeEl({}), null));
    });
});

describe('copyScrollPositions (scroller offsets)', () => {
    it('copies only nonzero offsets, matched by document index', () => {
        const live = [{ scrollLeft: 0, scrollTop: 120 }, { scrollLeft: 0, scrollTop: 0 }];
        const clone = [{ scrollLeft: 0, scrollTop: 0 }, { scrollLeft: 5, scrollTop: 5 }];
        const root = {
            querySelectorAll(sel) {
                assert.equal(sel, '*');
                return this.el === 'live' ? live : clone;
            },
            el: 'live'
        };
        const cloneRoot = { ...root, el: 'clone' };
        copyScrollPositions(root, cloneRoot);
        assert.equal(clone[0].scrollTop, 120);
        // Zero-offset live scrollers leave the clone untouched.
        assert.equal(clone[1].scrollLeft, 5);
    });
});

describe('canvasToDataUrl (live canvas snapshots)', () => {
    it('rejects empty and oversize canvases without touching the bitmap', () => {
        assert.equal(canvasToDataUrl(null), null);
        assert.equal(canvasToDataUrl({ width: 0, height: 10, toDataURL: () => 'data:x' }), null);
        assert.equal(canvasToDataUrl({ width: 5000, height: 5000, toDataURL: () => 'data:x' }), null);
    });

    it('returns the data URL for a normal canvas and swallows taint errors', () => {
        const ok = { width: 100, height: 50, toDataURL: (type) => `data:${type};base64,AA==` };
        assert.equal(canvasToDataUrl(ok), 'data:image/png;base64,AA==');
        const tainted = { width: 10, height: 10, toDataURL: () => { throw new Error('tainted'); } };
        assert.equal(canvasToDataUrl(tainted), null);
    });
});

describe('serializeXml (XML-safe serialization)', () => {
    it('falls back to innerHTML when XMLSerializer is unavailable', () => {
        const el = { innerHTML: '<img src="x">' };
        assert.equal(serializeXml(el), '<img src="x">');
        assert.equal(serializeXml(null), '');
    });
});
