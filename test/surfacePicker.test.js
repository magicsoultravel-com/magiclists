// test/surfacePicker.test.js
// The per-note material tray (js/surfacePicker.js). It reuses the colour
// picker's popover shell, so this test focuses on the wiring that actually
// breaks: option list contents, the selected mark, and what value a click hands
// back to the card toolbar.
// Run with: npm test
import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

function makeClassList(el) {
    const set = new Set();
    return {
        add: (...names) => names.forEach((n) => set.add(n)),
        remove: (...names) => names.forEach((n) => set.delete(n)),
        contains: (name) => set.has(name),
        toggle: (name, force) => {
            const on = force === undefined ? !set.has(name) : Boolean(force);
            if (on) set.add(name); else set.delete(name);
            return on;
        },
        _set: set
    };
}

function makeEl() {
    const el = {
        className: '',
        innerHTML: '',
        style: {},
        attributes: {},
        clickHandlers: [],
        isConnected: true,
        classList: null,
        children: [],
        setAttribute(name, value) { this.attributes[name] = value; },
        getAttribute(name) { return this.attributes[name]; },
        addEventListener(type, handler) {
            if (type === 'click') this.clickHandlers.push(handler);
        },
        removeEventListener() {},
        getBoundingClientRect: () => ({ width: 140, height: 180, left: 100, right: 240, top: 60, bottom: 80 }),
        querySelectorAll(selector) {
            if (!String(selector).includes('surface-picker-option')) return [];
            // Options are rendered as an HTML string; hand back one stub row per
            // data-surface-value so the delegated click wiring can be exercised.
            // Rows are memoized per markup so the handlers the picker attaches are
            // the very handlers the test triggers.
            if (el._rowsHtml === el.innerHTML) return el._rows;
            el._rowsHtml = el.innerHTML;
            el._rows = [...el.innerHTML.matchAll(/data-surface-value="([^"]*)"/g)].map((match) => {
                const row = makeEl();
                row.dataset = { surfaceValue: match[1] };
                return row;
            });
            return el._rows;
        },
        contains: () => false,
        appendChild(child) { el.children.push(child); },
        remove() {}
    };
    el.classList = makeClassList(el);
    return el;
}

function installEnv() {
    const elements = [];
    globalThis.document = {
        body: { appendChild: (el) => elements.push(el) },
        createElement: () => {
            const el = makeEl();
            elements.push(el);
            return el;
        },
        querySelectorAll: () => [],
        addEventListener() {},
        removeEventListener() {},
        documentElement: { dataset: {}, style: { setProperty() {}, removeProperty() {} } }
    };
    globalThis.window = { innerWidth: 1200, innerHeight: 800 };
    return elements;
}

installEnv();
const { SurfacePicker } = await import('../js/surfacePicker.js');

/** Pull the option stubs out of the rendered markup, in DOM order. */
function optionsFromMarkup(html) {
    return [...html.matchAll(/data-surface-value="([^"]*)"/g)].map((m) => m[1]);
}

describe('surface picker · option list', () => {
    beforeEach(() => {
        installEnv();
        SurfacePicker.popover = null;
        SurfacePicker.anchor = null;
    });

    it('offers inherit, plain, then every card material', () => {
        const anchor = makeEl();
        SurfacePicker.open({ anchor, value: '', onSelect: () => {} });

        const values = optionsFromMarkup(SurfacePicker.popover.innerHTML);
        assert.deepEqual(values.slice(0, 2), ['', 'none'], 'inherit and plain come first');
        assert.ok(values.includes('wood'));
        assert.ok(values.includes('parchment'));
        assert.equal(values.includes('neon'), false, 'neon has no card material');
        assert.equal(new Set(values).size, values.length, 'no duplicate rows');
    });

    it('marks the current value and exposes the popover to assistive tech', () => {
        const anchor = makeEl();
        SurfacePicker.open({ anchor, value: 'corkboard', onSelect: () => {} });

        const html = SurfacePicker.popover.innerHTML;
        assert.match(html, /class="surface-picker-option is-selected"[^>]*aria-checked="true" data-surface-value="corkboard"/);
        assert.equal(anchor.getAttribute('aria-expanded'), 'true');
        assert.equal(SurfacePicker.popover.classList.contains('is-hidden'), false);
    });

    it('normalizes an unknown stored value back to "inherit"', () => {
        const anchor = makeEl();
        SurfacePicker.open({ anchor, value: 'garbage', onSelect: () => {} });
        assert.match(SurfacePicker.popover.innerHTML, /is-selected"[^>]*data-surface-value=""/);
    });
});

describe('surface picker · selection wiring', () => {
    beforeEach(() => {
        installEnv();
        SurfacePicker.popover = null;
    });

    it('hands the picked material back and closes', () => {
        const anchor = makeEl();
        const picked = [];
        SurfacePicker.open({ anchor, value: '', onSelect: (value) => picked.push(value) });

        // The stub DOM records the delegated click handlers per option row.
        const rows = SurfacePicker.popover.querySelectorAll('.surface-picker-option');
        assert.ok(rows.length > 0, 'options were bound');
        const woodRow = rows.find((row) => row.dataset.surfaceValue === 'wood');
        assert.ok(woodRow, 'the wood row is present');
        woodRow.clickHandlers[0]({ stopPropagation() {} });

        assert.deepEqual(picked, ['wood']);
        assert.equal(SurfacePicker.popover.classList.contains('is-hidden'), true);
        assert.equal(anchor.getAttribute('aria-expanded'), 'false');
        assert.equal(SurfacePicker.isOpen(), false);
    });

    it('closing twice is harmless', () => {
        assert.doesNotThrow(() => {
            SurfacePicker.close();
            SurfacePicker.close();
        });
    });
});
