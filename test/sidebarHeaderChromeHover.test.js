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
    it('shares one invisible base rule for every tray control', () => {
        const base = shell.match(
            /\.sidebar-reattach-all,\s*\.sidebar-detach-toggle,\s*\.sidebar-collapse-all,\s*\.sidebar-reset-size,\s*\.sidebar-collapse\s*\{[^}]+\}/
        );
        assert.ok(base, 'expected the consolidated tray base rule');
        assert.match(base[0], /opacity:\s*0;/);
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
        assert.match(shell, /\.sidebar-reattach-all:focus-visible:not\(:disabled\)/);
    });

    it('keeps active state visible without hover', () => {
        const active = shell.match(
            /\.sidebar-reattach-all:not\(:disabled\),\s*\.sidebar-detach-toggle\[aria-pressed="true"\]\s*\{[^}]+\}/
        );
        assert.ok(active, 'expected the active-state exception block');
        assert.match(active[0], /opacity:\s*0\.8;/);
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

