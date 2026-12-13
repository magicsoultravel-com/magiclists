// test/linksQuickMonoCss.test.js
// Collapsed-header quick icons can render in muted monochrome via a CSS
// filter gated on [data-links-quick-mono]. This guards the wiring end to end:
// the sidebar sheet carries the grayscale rule scoped to quick-link favicons
// only (expanded tiles and the manager stay in colour), and the manager sheet
// styles the pressed toggle state.
//
// Run with: npm test  (node --test)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');

function readCss(relPath) {
    return fs.readFileSync(path.join(ROOT, relPath), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
}

function ruleBody(css, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = css.match(new RegExp(`${escaped}(?:\\s*,[^{]*)?\\s*\\{([^}]*)\\}`));
    return match ? match[1] : null;
}

describe('linksQuickMono · CSS contract', () => {
    const sidebar = readCss('css/sidebar-links.css');
    const library = readCss('css/links-library.css');

    it('grayscales only the collapsed quick-link favicons', () => {
        const selector = '.sidebar-links[data-links-quick-mono="true"] .sidebar-links__quick-link .link-thumb__favicon';
        const body = ruleBody(sidebar, selector);
        assert.ok(body, 'missing quick-mono favicon rule in sidebar-links.css');
        assert.match(body, /grayscale\(1\)/);
        assert.match(body, /opacity:\s*0\.72/);
    });

    it('lifts the filter on hover/focus of a quick link', () => {
        const selector = '.sidebar-links[data-links-quick-mono="true"] .sidebar-links__quick-link:hover .link-thumb__favicon';
        const body = ruleBody(sidebar, selector);
        assert.ok(body, 'missing quick-mono hover rule in sidebar-links.css');
        assert.match(body, /grayscale\(1\)/);
    });

    it('styles the pressed mono toggle in the manager', () => {
        const body = ruleBody(library, '.links-panel__view-toggle[aria-pressed="true"]');
        assert.ok(body, 'missing pressed view-toggle style in links-library.css');
        assert.match(body, /border-color:/);
        assert.match(body, /background:/);
    });
});
