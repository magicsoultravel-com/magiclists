// test/sidebarHeaderChromeHover.test.js
// Sidebar header chrome (hero tray, module popout/dock, links manage/view,
// weather refresh/extlink) must reveal on the section header / brand row only.
// Guards against the old whole-panel `.side-panel:hover` and whole-module
// `.sidebar-module:hover` reveal models coming back.
// Run with: npm test
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const read = (rel) => readFileSync(join(HERE, '..', rel), 'utf8');

const shell = read('css/shell-sidebar.css');
const links = read('css/sidebar-links.css');
const weather = read('css/weather.css');

describe('hero tray reveals on the brand row only', () => {
    it('shares one invisible, group-scoped base rule for every tray control', () => {
        // The `.sidebar-brand-actions` prefix is load-order insurance: cards.css
        // is linked after this file and `.card-act` (one class) declares
        // width/height plus a color/background-only transition, which would
        // otherwise win and make the card-act buttons snap in at a different box
        // than the plain detach toggle.
        const base = shell.match(
            /\.sidebar-brand-actions \.sidebar-reattach-all,\s*\.sidebar-brand-actions \.sidebar-detach-toggle,\s*\.sidebar-brand-actions \.sidebar-collapse-all,\s*\.sidebar-brand-actions \.sidebar-reset-size,\s*\.sidebar-brand-actions \.sidebar-collapse\s*\{[^}]+\}/
        );
        assert.ok(base, 'expected the consolidated, group-scoped tray base rule');
        const body = base[0];
        assert.match(body, /opacity:\s*0;/);
        assert.match(body, /transition:\s*opacity/);
        // One identical box for all five (same metrics as the .card-act chips).
        assert.match(body, /width:\s*16px;/);
        assert.match(body, /height:\s*16px;/);
        assert.match(body, /padding:\s*0;/);
        assert.match(body, /border-radius:\s*2px;/);
    });

    it('no longer reveals the tray from anywhere in the side panel', () => {
        assert.doesNotMatch(
            shell,
            /\.side-panel:hover\s+\.sidebar-(?:reattach-all|detach-toggle|collapse-all|reset-size|collapse(?!-))/
        );
    });

    it('reveals every tray control from the brand row hover', () => {
        for (const suffix of [
            'reattach-all',
            'detach-toggle',
            'collapse-all',
            'reset-size',
            'collapse(?!-)'
        ]) {
            const needle = new RegExp(
                String.raw`\.control-bar-brand\.is-in-sidebar:hover\s+\.sidebar-${suffix}`
            );
            assert.match(shell, needle, `missing brand-row reveal for .sidebar-${suffix}`);
        }
    });

    it('keeps keyboard focus reveal', () => {
        assert.match(shell, /\.sidebar-collapse(?!-):focus-visible/);
        assert.match(shell, /\.sidebar-collapse-all:focus-visible/);
        assert.match(shell, /\.sidebar-reset-size:focus-visible/);
        assert.match(shell, /\.sidebar-detach-toggle:focus-visible/);
        assert.match(shell, /\.sidebar-reattach-all:focus-visible/);
    });

    it('has no state-based always-visible exception', () => {
        // Reattach-all and attach/detach used to be painted whenever something
        // was floating (`:not(:disabled)` / `[aria-pressed="true"]`), so the tray
        // showed a lone icon without hover. They now follow the same
        // hover/focus model as collapse-all, reset-size and collapse.
        assert.doesNotMatch(shell, /^\s*\.sidebar-reattach-all:not\(:disabled\),/m);
        assert.doesNotMatch(shell, /^\s*\.sidebar-detach-toggle\[aria-pressed="true"\]\s*\{/m);
        // The disabled marker itself stays: it is behavioral, not a reveal.
        assert.match(shell, /\.sidebar-reattach-all:disabled\s*\{/);
    });
});

describe('module chrome reveals on the header row only', () => {
    it('no longer reveals popout/popin/dock from the module body', () => {
        assert.doesNotMatch(
            shell,
            /\.sidebar-module:hover\s+\.sidebar-module__(?:popout|popin|dock)/
        );
        assert.doesNotMatch(
            links,
            /\.sidebar-module:hover\s+\.sidebar-links__(?:manage|view-toggle)/
        );
    });

    it('scopes popout/popin/dock to the header row', () => {
        for (const suffix of ['popout', 'popin', 'dock']) {
            assert.match(
                shell,
                new RegExp(
                    String.raw`\.sidebar-module\s*>\s*\.collapsable-header:hover\s+\.sidebar-module__${suffix}`
                ),
                `missing header-row reveal for .sidebar-module__${suffix}`
            );
        }
    });

    it('fades the chips from a cascade-safe base rule', () => {
        // cards.css loads after this file, so a one-class `.sidebar-module__popout`
        // base rule loses its `transition` to `.card-act` and the chips snap while
        // the brand-row tray fades. Keep both rows on one 150ms fade — and keep the
        // base at two classes so the three-class header-hover reveal still wins.
        const base = shell.match(
            /\.sidebar-module \.sidebar-module__popout,\s*\.sidebar-module \.sidebar-module__popin,\s*\.sidebar-module \.sidebar-module__dock\s*\{[^}]+\}/
        );
        assert.ok(base, 'expected the two-class chip base rule');
        assert.match(base[0], /opacity:\s*0;/);
        assert.match(base[0], /transition:\s*opacity 0\.15s ease;/);
    });

    it('keeps focus-visible and popout-placeholder exceptions', () => {
        assert.match(shell, /\.sidebar-module__popout:focus-visible/);
        assert.match(shell, /\.sidebar-module__popin:focus-visible/);
        assert.match(shell, /\.sidebar-module__dock:focus-visible/);

        const placeholder = shell.match(
            /\.sidebar-module--popout-placeholder \.sidebar-module__popout,[^{]*\{[^}]+\}/
        );
        assert.ok(placeholder, 'expected the popout placeholder chrome rule');
        assert.match(placeholder[0], /opacity:\s*0\.85;/);
    });

    it('scopes links manage/view-toggle to the header row', () => {
        assert.match(
            links,
            /\.sidebar-module\s*>\s*\.collapsable-header:hover\s+\.sidebar-links__manage/
        );
        assert.match(
            links,
            /\.sidebar-module\s*>\s*\.collapsable-header:hover\s+\.sidebar-links__view-toggle/
        );
        assert.match(links, /\.sidebar-links__manage:focus-visible/);
        assert.match(links, /\.sidebar-links__view-toggle:focus-visible/);
    });
});

describe('weather header chips reveal on the header row only', () => {
    it('hides refresh/extlink until hover', () => {
        const base = weather.match(
            /\[data-weather-refresh\],\s*\[data-weather-extlink\]\s*\{[^}]+\}/
        );
        assert.ok(base, 'expected the weather chip base rule');
        assert.match(base[0], /opacity:\s*0;/);
        assert.match(base[0], /transition:\s*opacity/);
    });

    it('scopes the reveal to the header row and focus', () => {
        assert.match(
            weather,
            /\.sidebar-module\s*>\s*\.collapsable-header:hover\s+\[data-weather-refresh\]/
        );
        assert.match(
            weather,
            /\.sidebar-module\s*>\s*\.collapsable-header:hover\s+\[data-weather-extlink\]/
        );
        assert.match(weather, /\[data-weather-refresh\]:focus-visible/);
        assert.match(weather, /\[data-weather-extlink\]:focus-visible/);
    });

    it('keeps the spinner visible while a refresh is in flight', () => {
        const loading = weather.match(/\[data-weather-refresh\]\.is-loading\s*\{[^}]+\}/);
        assert.ok(loading, 'expected the is-loading exception');
        assert.match(loading[0], /opacity:\s*0\.8;/);
    });
});

