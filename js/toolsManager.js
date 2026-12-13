// js/toolsManager.js
import { TOOLS_REGISTRY } from './tools/registry.js';
import { createToolPanel, renderToolIcon } from './toolPanelChrome.js';
import { ToolPanelPopout } from './toolPanelPopout.js';
import { ACTION_ICONS } from './icons.js';
import { getAppElementById } from './appDocuments.js';

/** Default collapsed-header shortcuts; customising these is a follow-up. */
export const QUICK_TOOL_IDS = ['calendar', 'calculator', 'map', 'alphabets'];

const MANAGER_LAUNCHERS = [
    { id: 'categories', label: 'Manage categories', icon: () => ACTION_ICONS.category },
    { id: 'media', label: 'Open media library', icon: () => ACTION_ICONS.mediaLibrary, requiresLogin: true },
    {
        id: 'backup',
        label: 'Backup & transfer',
        icon: () => `<span class="schedule-export-btn__icon">${ACTION_ICONS.backupManager}</span>`,
        requiresLogin: true
    }
];

function escapeHtml(str) {
    if (!str) return '';
    return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function notifyFloatingChromeChanged() {
    window.dispatchEvent(new CustomEvent('floating:chrome_changed'));
}

export { renderToolIcon };

export const ToolsManager = {
    desktop: null,
    dropdown: null,
    quickHost: null,
    managersHost: null,
    openPanels: new Map(),
    registry: [],
    getItems: null,
    getLoggedIn: null,

    async init(getItems, getLoggedIn) {
        this.getItems = getItems || null;
        this.getLoggedIn = typeof getLoggedIn === 'function' ? getLoggedIn : null;
        this.desktop = document.getElementById('tools-desktop');
        this.dropdown = document.getElementById('toolbox-dropdown');
        this.quickHost = getAppElementById('tools-header-icons');
        this.managersHost = getAppElementById('toolbox-managers');

        if (!this.dropdown) return;

        window.addEventListener('tools:request_close', (e) => {
            const toolId = e.detail?.toolId;
            if (toolId) this.dismiss(toolId);
            else this.closeAll();
        });

        await this.loadRegistry();
        this.renderDropdownMenu();
        this.bindDesktopBoundsWatcher();
    },

    isLoggedIn() {
        return this.getLoggedIn ? !!this.getLoggedIn() : true;
    },

    async openManager(id) {
        if (id === 'categories') {
            const { CategoriesOverlay } = await import('./categoriesOverlay.js');
            CategoriesOverlay.open({ focusAdd: true });
        } else if (id === 'media') {
            const { MediaLibraryOverlay } = await import('./mediaLibraryOverlay.js');
            MediaLibraryOverlay.open();
        } else if (id === 'backup') {
            const { ExportImportOverlay } = await import('./exportImportOverlay.js');
            ExportImportOverlay.open();
        }
        this.renderManagers();
    },

    async managerIsOpen(id) {
        if (id === 'categories') {
            const { CategoriesOverlay } = await import('./categoriesOverlay.js');
            return !!CategoriesOverlay.isOpen?.();
        }
        if (id === 'media') {
            const { MediaLibraryOverlay } = await import('./mediaLibraryOverlay.js');
            return !!MediaLibraryOverlay.isOpen?.();
        }
        if (id === 'backup') {
            const { ExportImportOverlay } = await import('./exportImportOverlay.js');
            return !!ExportImportOverlay.isOpen?.();
        }
        return false;
    },

    /**
     * Only the classes that actually move the panel's bounds may trigger a
     * broadcast. Anything else (detached-mode sizing, drag markers) would make
     * the observer answer the very handler that wrote the class — the handler
     * being sidebarDetach's re-clamp, which writes back to #side-panel: a silent
     * infinite loop (MutationObserver callbacks run in the microtask queue, so it
     * freezes the tab without ever throwing). Signature is also used to skip
     * no-op notifications, and the event itself is coalesced into one frame.
     */
    desktopBoundsSignature(sidePanel = document.getElementById('side-panel')) {
        if (!sidePanel) return '';
        return ['is-collapsed', 'is-detached']
            .map((name) => (sidePanel.classList.contains(name) ? '1' : '0'))
            .join('');
    },

    bindDesktopBoundsWatcher() {
        if (this._desktopBoundsWatcher) return;
        const sidePanel = document.getElementById('side-panel');
        if (!sidePanel) return;
        let lastSignature = this.desktopBoundsSignature(sidePanel);
        let scheduled = false;
        const flush = () => {
            scheduled = false;
            window.dispatchEvent(new CustomEvent('tools:desktop_bounds_changed'));
        };
        this._desktopBoundsWatcher = new MutationObserver(() => {
            const signature = this.desktopBoundsSignature(sidePanel);
            if (signature === lastSignature) return;
            lastSignature = signature;
            if (scheduled) return;
            scheduled = true;
            if (typeof requestAnimationFrame === 'function') requestAnimationFrame(flush);
            else setTimeout(flush, 0);
        });
        this._desktopBoundsWatcher.observe(sidePanel, { attributes: true, attributeFilter: ['class'] });
    },

    getToolsBasePath() {
        const appScript = document.querySelector('script[type="module"][src*="app.js"]');
        if (appScript?.src) {
            const scriptDir = appScript.src.substring(0, appScript.src.lastIndexOf('/') + 1);
            return `${scriptDir}tools/`;
        }
        return './js/tools/';
    },

    async loadRegistry() {
        this.registry = Array.isArray(TOOLS_REGISTRY) ? TOOLS_REGISTRY : [];
    },

    getToolMeta(toolId) {
        return this.registry.find((tool) => tool.id === toolId) || null;
    },

    isOnDesktop(toolId) {
        return this.openPanels.has(toolId);
    },

    renderDropdownMenu() {
        if (!this.dropdown) return;
        if (!this.registry.length) {
            this.dropdown.innerHTML = '<p class="tool-msg">No tools available. Run node scripts/build-tools-list.mjs after adding tools.</p>';
            this.renderQuickTools();
            this.renderManagers();
            return;
        }

        this.dropdown.innerHTML = this.registry.map((tool) => {
            const icon = renderToolIcon(tool.icon);
            const onDesktop = this.isOnDesktop(tool.id);
            return `<button type="button" class="btn btn--compact btn--icon${onDesktop ? ' active' : ''}" data-target="${tool.id}" title="${escapeHtml(tool.label)}" aria-label="${escapeHtml(tool.label)}" aria-pressed="${onDesktop ? 'true' : 'false'}">${icon}</button>`;
        }).join('');

        this.dropdown.querySelectorAll('[data-target]').forEach((btn) => {
            btn.addEventListener('click', (e) => {
                const targetModule = e.currentTarget.getAttribute('data-target');
                if (targetModule) this.launch(targetModule);
            });
        });
        this.renderQuickTools();
        this.renderManagers();
    },

    renderQuickTools() {
        if (!this.quickHost) this.quickHost = getAppElementById('tools-header-icons');
        if (!this.quickHost) return;
        const tools = QUICK_TOOL_IDS
            .map((id) => this.registry.find((tool) => tool.id === id))
            .filter(Boolean);
        this.quickHost.innerHTML = tools.map((tool) => {
            const onDesktop = this.isOnDesktop(tool.id);
            return `<button type="button" class="btn btn--compact btn--icon quick-act-header-btn${onDesktop ? ' active' : ''}" data-quick-tool="${tool.id}" title="${escapeHtml(tool.label)}" aria-label="${escapeHtml(tool.label)}" aria-pressed="${onDesktop ? 'true' : 'false'}">${renderToolIcon(tool.icon)}</button>`;
        }).join('');
        this.quickHost.querySelectorAll('[data-quick-tool]').forEach((btn) => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const target = e.currentTarget.getAttribute('data-quick-tool');
                if (target) this.launch(target);
            });
        });
    },

    renderManagers() {
        if (!this.managersHost) this.managersHost = getAppElementById('toolbox-managers');
        if (!this.managersHost) return;
        const loggedIn = this.isLoggedIn();
        const visible = MANAGER_LAUNCHERS.filter((entry) => !entry.requiresLogin || loggedIn);
        if (!visible.length) {
            this.managersHost.innerHTML = '';
            return;
        }
        const buttonId = { categories: 'btn-manage-categories', media: 'btn-media-library', backup: 'btn-backup-manager' };
        // Overlay open-state is async (dynamic imports); render closed first,
        // then repaint active states once known — same tick for warm modules.
        this.managersHost.innerHTML = `<span class="sidebar-tools__managers-label">Managers</span><span class="sidebar-tools__managers-grid">${visible.map((entry) => {
            const cls = entry.id === 'backup' ? ' schedule-export-btn' : '';
            return `<button type="button" id="${buttonId[entry.id]}" class="btn btn--compact btn--icon${cls}" data-tool-manager="${entry.id}" title="${escapeHtml(entry.label)}" aria-label="${escapeHtml(entry.label)}" aria-pressed="false">${entry.icon()}</button>`;
        }).join('')}</span>`;
        this.managersHost.querySelectorAll('[data-tool-manager]').forEach((btn) => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const id = e.currentTarget.getAttribute('data-tool-manager');
                if (id) this.openManager(id);
            });
        });
        visible.forEach((entry) => {
            this.managerIsOpen(entry.id).then((open) => {
                const btn = this.managersHost?.querySelector(`[data-tool-manager="${entry.id}"]`);
                if (!btn || !open) return;
                btn.classList.add('active');
                btn.setAttribute('aria-pressed', 'true');
            }).catch(() => {});
        });
        import('./scheduledBackup.js')
            .then(({ ScheduledBackup }) => ScheduledBackup.syncButton())
            .catch(() => {});
    },

    resolveToolModule(module, toolName) {
        if (module.default && typeof module.default.init === 'function') {
            return module.default;
        }

        const pascal = toolName
            .split(/[-_]/)
            .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
            .join('');

        if (module[pascal] && typeof module[pascal].init === 'function') {
            return module[pascal];
        }

        for (const value of Object.values(module)) {
            if (value && typeof value.init === 'function') {
                return value;
            }
        }

        return null;
    },

    focus(toolId) {
        const entry = this.openPanels.get(toolId);
        if (!entry) return;
        entry.chrome.focus();
    },

    collapse(toolId) {
        const entry = this.openPanels.get(toolId);
        entry?.chrome.collapse();
    },

    expand(toolId) {
        const entry = this.openPanels.get(toolId);
        entry?.chrome.expand();
    },

    minimize(toolId) {
        const entry = this.openPanels.get(toolId);
        entry?.chrome.minimize?.();
    },

    restore(toolId) {
        const entry = this.openPanels.get(toolId);
        entry?.chrome.restore?.();
    },

    async launch(toolName) {
        if (this.openPanels.has(toolName)) {
            this.focus(toolName);
            this.renderDropdownMenu();
            return;
        }

        const meta = this.getToolMeta(toolName);
        if (!meta || !this.desktop) return;

        let chrome = null;
        chrome = createToolPanel(toolName, meta, this.desktop, {
            onDismiss: () => this.dismiss(toolName),
            onPopout: () => ToolPanelPopout.popOut(toolName, chrome.panel, meta),
            onResize: (bodyEl) => {
                const entry = this.openPanels.get(toolName);
                entry?.instance?.onPanelResize?.(bodyEl);
            }
        });

        chrome.bodyEl.innerHTML = '<p class="tool-msg">Loading tool...</p>';
        chrome.show();

        const entry = { chrome, instance: null, meta };
        this.openPanels.set(toolName, entry);
        this.renderDropdownMenu();
        notifyFloatingChromeChanged();

        try {
            const toolsPath = this.getToolsBasePath();
            const modulePath = `${toolsPath}${toolName}.js?cb=${Date.now()}`;
            const module = await import(modulePath);

            if (!this.openPanels.has(toolName)) return;

            const instance = this.resolveToolModule(module, toolName);
            entry.instance = instance;

            if (instance) {
                chrome.bodyEl.innerHTML = '';
                await instance.init(chrome.bodyEl, {
                    updateChipReadout: (text) => chrome.updateChipReadout?.(text)
                });
                chrome.persist();
            } else {
                chrome.bodyEl.innerHTML = '<p class="tool-msg tool-msg--error">Tool module does not export an init function.</p>';
            }
        } catch (error) {
            console.error('Tool execution broken:', error);
            if (this.openPanels.has(toolName)) {
                const toolsPath = this.getToolsBasePath();
                chrome.bodyEl.innerHTML = `<p class="tool-msg tool-msg--error">Failed to load tool: ${toolName}. Check ${toolsPath}${toolName}.js</p>`;
            }
        }
    },

    dismiss(toolId) {
        const entry = this.openPanels.get(toolId);
        if (!entry) return;

        if (ToolPanelPopout.isPoppedOut(toolId)) {
            ToolPanelPopout.popIn(toolId);
        }

        if (entry.instance && typeof entry.instance.destroy === 'function') {
            entry.instance.destroy();
        }

        entry.chrome.destroy();
        this.openPanels.delete(toolId);
        this.renderDropdownMenu();
        notifyFloatingChromeChanged();
    },

     close() {
        this.closeAll();
    },

    closeAll() {
        [...this.openPanels.keys()].forEach((id) => this.dismiss(id));
    }
};
