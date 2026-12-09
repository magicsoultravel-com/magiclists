import {
    applyNoteFont,
    isNoteFontCustomized,
    NOTE_FONTS,
    readNoteFont,
    writeNoteFont
} from './noteFont.js';
import { NoteFontScale } from './noteFontScale.js';
import { DesktopZoom } from './desktopZoom.js';
import { ChromeBackground } from './chromeBackground.js';
import { DesktopBackground } from './desktopBackground.js';
import { resetCustomizationToDefaults } from './customizationReset.js';
import { ACTION_ICONS, CARD_ICONS } from './icons.js';
import {
    AppTheme,
    buildThemeOptionsHtml,
    isAppThemeCustomized,
    getThemeById,
    TOKEN_KEYS,
    DEFAULT_TOKENS,
    THEME_TOKEN_LABELS,
    readUserTheme,
    writeUserTheme,
    isTokenCustomized,
    applyUserTheme,
    findMatchingThemeId,
    APP_THEMES
} from './appTheme.js';
import {
    applyBrandIcon,
    buildBrandIconOptionsHtml,
    isBrandIconCustomized,
    resolveBrandIconId
} from './brandIcon.js';
import { DesktopManager, MAX_DESKTOP_COUNT, DEFAULT_DESKTOP_COUNT } from './desktopManager.js';
import { DesktopAppearanceMenu } from './desktopAppearanceMenu.js';
import { ColorPicker, PALETTE_DESKTOP, PALETTE_NOTE, resolveNoteColor } from './colorPicker.js';
import {
    SURFACE_CHANGED_EVENT,
    SURFACE_KIND_LABELS,
    ThemeSurfaces,
    readSurfacePrefs,
    setSurface,
    surfaceOptions
} from './themeSurfaces.js';
import { createThemePicker } from './themePicker.js';
import { broadcastStateChange } from './sync.js';
import {
    normalizeTodayLine,
    PLANNER_DEFAULT_TODAY_LINE,
    PLANNER_TODAY_LINE_STYLES,
    PLANNER_TODAY_LINE_THICKNESSES
} from './planner.js';
import {
    normalizeKanbanFlavour,
    KANBAN_DEFAULT_FLAVOUR,
    KANBAN_FLAVOURS
} from './plannerKanban.js';
import {
    applySidebarModuleVisibilityDom,
    DEFAULT_SIDEBAR_MODULES,
    normalizeSidebarModules,
    readSidebarModules,
    SIDEBAR_MODULES_CHANGED_EVENT,
    SIDEBAR_MODULE_TOGGLES
} from './sidebarModulePrefs.js';

const STORAGE_KEY = 'matrix_display_options';

const FILE_CABINET_BG_OPTIONS = ['none', 'smooth', 'striped', 'dots', 'polished-metal', 'carbon-fiber', 'wood', 'stone', 'bricks', 'gradient', 'sunset'];

function normalizeTransitionsMode(value) {
    return value === 'off' ? 'off' : 'smooth';
}

const DEFAULTS = {
    showCategoryBand: true,
    showCategoryName: true,
    showCreatedDate: true,
    showNoteSize: true,
    showLineCount: false,
    desktopGradient: false,
    desktopGridLines: false,
    showRulerHorizontal: false,
    showRulerVertical: false,
    noteFontId: 'default',
    brandIconId: 'clipboard',
    useCategoryColors: true,
    undockedModuleOpacity: 1,
    desktopDockOpacity: 1,
    popoutMode: 'pip',
    fileCabinetBg: 'smooth',
    transitionsMode: 'smooth',
    backgroundAnimations: true,
    plannerTodayLine: { ...PLANNER_DEFAULT_TODAY_LINE },
    plannerKanbanFlavour: KANBAN_DEFAULT_FLAVOUR,
    sidebarModules: { ...DEFAULT_SIDEBAR_MODULES }
};

export function readDisplayOptions() {
    try {
        const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
        const noteFontId = NOTE_FONTS.some((f) => f.id === raw.noteFontId)
            ? raw.noteFontId
            : readNoteFont();
        return {
            showCategoryBand: raw.showCategoryBand !== false,
            showCategoryName: raw.showCategoryName !== false,
            showCreatedDate: raw.showCreatedDate !== false,
            showNoteSize: raw.showNoteSize !== false,
            showLineCount: raw.showLineCount === true,
            desktopGradient: raw.desktopGradient === true,
            desktopGridLines: raw.desktopGridLines === true,
            showRulerHorizontal: raw.showRulerHorizontal === true,
            showRulerVertical: raw.showRulerVertical === true,
            noteFontId,
            brandIconId: resolveBrandIconId(raw.brandIconId),
            useCategoryColors: raw.useCategoryColors !== false,
            undockedModuleOpacity: Math.min(1, Math.max(0.1, Number(raw.undockedModuleOpacity) || 1)),
            desktopDockOpacity: Math.min(1, Math.max(0.1, Number(raw.desktopDockOpacity) || 1)),
            popoutMode: raw.popoutMode === 'window' ? 'window' : 'pip',
            fileCabinetBg: FILE_CABINET_BG_OPTIONS.includes(raw.fileCabinetBg) ? raw.fileCabinetBg : 'smooth',
            transitionsMode: normalizeTransitionsMode(raw.transitionsMode),
            backgroundAnimations: raw.backgroundAnimations !== false,
            plannerTodayLine: normalizeTodayLine(raw.plannerTodayLine),
            plannerKanbanFlavour: normalizeKanbanFlavour(raw.plannerKanbanFlavour),
            sidebarModules: normalizeSidebarModules(raw.sidebarModules)
        };
    } catch {
        return {
            ...DEFAULTS,
            noteFontId: readNoteFont(),
            plannerTodayLine: { ...PLANNER_DEFAULT_TODAY_LINE },
            plannerKanbanFlavour: KANBAN_DEFAULT_FLAVOUR,
            sidebarModules: { ...DEFAULT_SIDEBAR_MODULES }
        };
    }
}

export function writeDisplayOptions(options) {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(options));
        // Cross-tab sync: other windows re-apply display options live.
        broadcastStateChange('display', { key: STORAGE_KEY });
    } catch { /* ignore */ }
}

export function applyDisplayOptions(options = readDisplayOptions()) {
    const root = document.documentElement;
    root.dataset.showCategoryBand = options.showCategoryBand ? '1' : '0';
    root.dataset.showNoteCategory = options.showCategoryName ? '1' : '0';
    root.dataset.showNoteCreated = options.showCreatedDate ? '1' : '0';
    root.dataset.showNoteSize = options.showNoteSize ? '1' : '0';
    root.dataset.showNoteLines = options.showLineCount ? '1' : '0';
    root.dataset.desktopGradient = options.desktopGradient ? '1' : '0';
    root.dataset.desktopGridLines = options.desktopGridLines ? '1' : '0';
    root.dataset.showRulerH = options.showRulerHorizontal ? '1' : '0';
    root.dataset.showRulerV = options.showRulerVertical ? '1' : '0';
    root.dataset.useCategoryColors = options.useCategoryColors ? '1' : '0';
    /* Folder materials are no longer locked under fancy themes: the theme's
       cabinet texture is a separate knob (themeSurfaces.js), so the two can
       coexist instead of fighting over one attribute. */
    root.dataset.fileCabinetBg = options.fileCabinetBg || 'smooth';
    const prevTransitions = root.dataset.uiTransitions;
    const nextTransitions = normalizeTransitionsMode(options.transitionsMode);
    root.dataset.uiTransitions = nextTransitions;
    /* Surface ambience gate — css/themes.css freezes the animated material
       layers when this is '0', so the texture stays but motion stops. */
    root.dataset.bgAnimations = options.backgroundAnimations === false ? '0' : '1';
    root.style.setProperty('--sidebar-undock-opacity', String(options.undockedModuleOpacity ?? 1));
    root.style.setProperty('--desktop-dock-opacity', String(options.desktopDockOpacity ?? 1));
    applyNoteFont(options.noteFontId);
    applyBrandIcon(options.brandIconId);

    /* Sidebar module visibility (hides roots + wakes/stops module lifecycle). */
    applySidebarModuleVisibilityDom(options.sidebarModules);

    /* Apply user theme tokens */
    const userTheme = readUserTheme();
    applyUserTheme(userTheme);

    /* Mid-animation Off (this tab or cross-tab): cancel instantly. */
    if (prevTransitions === 'smooth' && nextTransitions === 'off') {
        import('./uiTransitions.js').then(({ cancelAll }) => cancelAll()).catch(() => {});
    }
}

function isCustomized(options) {
    const today = normalizeTodayLine(options.plannerTodayLine);
    const todayDefault = PLANNER_DEFAULT_TODAY_LINE;
    const todayCustom = today.color !== todayDefault.color
        || today.style !== todayDefault.style
        || today.thickness !== todayDefault.thickness;
    return !options.showCategoryBand
        || !options.showCategoryName
        || !options.showCreatedDate
        || !options.showNoteSize
        || options.showLineCount
        || options.desktopGradient
        || options.desktopGridLines
        || options.showRulerHorizontal
        || options.showRulerVertical
        || !options.useCategoryColors
        || Math.abs((options.undockedModuleOpacity ?? 1) - 1) > 0.001
        || Math.abs((options.desktopDockOpacity ?? 1) - 1) > 0.001
        || options.popoutMode !== 'pip'
        || options.fileCabinetBg !== 'smooth'
        || normalizeTransitionsMode(options.transitionsMode) !== 'smooth'
        || options.backgroundAnimations === false
        || todayCustom
        || normalizeKanbanFlavour(options.plannerKanbanFlavour) !== KANBAN_DEFAULT_FLAVOUR
        || SIDEBAR_MODULE_TOGGLES.some(({ id }) => options.sidebarModules?.[id] === false)
        || isNoteFontCustomized(options.noteFontId)
        || isAppThemeCustomized()
        || ThemeSurfaces.isCustomized()
        || NoteFontScale.isCustomized()
        || DesktopZoom.isCustomized()
        || ChromeBackground.isCustomized()
        || DesktopBackground.isCustomized()
        || isBrandIconCustomized(options.brandIconId)
        || TOKEN_KEYS.some(isTokenCustomized);
}

export const DisplayOptions = {
    triggerBtn: null,
    triggerAbort: null,
    activeAnchor: null,
    overlay: null,
    backdropHandler: null,
    keyHandler: null,
    options: { ...DEFAULTS },
    onChange: null,
    getLoggedIn: null,
    getItems: null,

    init({ onChange, getLoggedIn, getItems } = {}) {
        this.onChange = onChange;
        this.getLoggedIn = getLoggedIn;
        this.getItems = getItems;
        this.options = readDisplayOptions();
        
        applyDisplayOptions(this.options);

        this.triggerBtn = document.getElementById('btn-display-options');
        if (this.triggerBtn) {
            this.bindTriggerClick(this.triggerBtn);
        }

        window.addEventListener('note:font_scale_changed', () => this.syncButtonState());
        window.addEventListener('appearance:color_changed', () => this.syncButtonState());
        window.addEventListener('app:theme_changed', () => {
            /* Surfaces follow the theme now (themeSurfaces.applyThemePreset), so
               all this modal has to do is re-read its own pickers. */
            this.syncButtonState();
            if (this.isOpen()) this.syncModalUi();
        });
        window.addEventListener(SURFACE_CHANGED_EVENT, () => {
            this.syncButtonState();
            if (this.isOpen()) this.syncModalUi();
        });
        /* A per-desktop override repaints the board itself (desktopAppearance.js);
           the open modal only has to re-mark which tiles are customized. */
        window.addEventListener('desktop:appearance_changed', () => {
            if (this.isOpen()) this.syncDesktopAppearanceMarks(this.overlay);
        });
        window.addEventListener('desktop:count_changed', () => {
            if (this.isOpen()) this.syncDesktopTiles(this.overlay);
        });
        window.addEventListener('customization:reset', () => {
            this.options = readDisplayOptions();
            applyDisplayOptions(this.options);
            this.syncButtonState();
        });
        window.addEventListener(SIDEBAR_MODULES_CHANGED_EVENT, (e) => {
            /* Cheap targeted update: local toggles and cross-tab changes keep the
               open modal's checkboxes honest without re-syncing the whole modal. */
            if (!this.isOpen()) return;
            const modules = normalizeSidebarModules(e.detail?.modules);
            /* Keep cached options honest so a later partial toggle does not
               merge on top of the pre-change map. */
            this.options = { ...this.options, sidebarModules: modules };
            SIDEBAR_MODULE_TOGGLES.forEach(({ id }) => {
                const input = this.overlay?.querySelector(`#display-opt-module-${id}`);
                if (input) input.checked = modules[id] !== false;
            });
        });

        this.syncButtonState();
    },

    bindTriggerClick(btn) {
        this.triggerAbort?.abort();
        this.triggerAbort = new AbortController();
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            this.toggleModal();
        }, { signal: this.triggerAbort.signal });
    },

    rebindTrigger() {
        this.triggerBtn = document.getElementById('btn-display-options');
        if (!this.triggerBtn) return;
        this.bindTriggerClick(this.triggerBtn);
        this.syncButtonState();
    },

    setOptions(partial) {
        const nextPartial = { ...partial };
        if (partial.plannerTodayLine != null) {
            nextPartial.plannerTodayLine = normalizeTodayLine({
                ...normalizeTodayLine(this.options.plannerTodayLine),
                ...partial.plannerTodayLine
            });
        }
        if (partial.sidebarModules != null) {
            /* Accept partial maps (e.g. a single toggle) and always persist the
               complete, normalized set. Storage is the source of truth here so a
               cross-tab change made while this modal was closed is not reverted
               by the next local toggle. */
            nextPartial.sidebarModules = normalizeSidebarModules({
                ...readSidebarModules(),
                ...partial.sidebarModules
            });
        }
        this.options = { ...this.options, ...nextPartial };
        writeDisplayOptions(this.options);
        if (partial.noteFontId != null) {
            writeNoteFont(partial.noteFontId);
        }
        applyDisplayOptions(this.options);
        this.syncButtonState();
        this.onChange?.(this.options);
        if (partial.plannerTodayLine != null) {
            import('./plannerUi.js').then(({ refreshAllPlannerCharts }) => {
                refreshAllPlannerCharts(this.getItems?.() || []);
            }).catch(() => {});
        }
        if (partial.plannerKanbanFlavour != null) {
            import('./plannerUi.js').then(({ refreshAllPlannerKanbans }) => {
                refreshAllPlannerKanbans(this.getItems?.() || []);
            }).catch(() => {});
        }
    },

    setNoteFont(fontId) {
        this.setOptions({ noteFontId: fontId });
    },

    syncButtonState() {
        const btn = this.triggerBtn;
        if (!btn) return;
        const custom = isCustomized(this.options);
        btn.classList.toggle('is-active', custom);
        btn.title = custom ? 'Display options (customized)' : 'Display options';
        btn.setAttribute('aria-label', btn.title);
    },

    isDesktopZoomEnabled() {
        return Boolean(this.getLoggedIn?.()) && DesktopZoom.isDesktopViewport();
    },

    isOpen() {
        return this.overlay && !this.overlay.classList.contains('is-hidden');
    },

    ensureOverlay() {
        if (!this.overlay) {
            this.overlay = document.createElement('div');
            this.overlay.className = 'overlay display-options-overlay is-hidden';
            this.overlay.setAttribute('role', 'dialog');
            this.overlay.setAttribute('aria-modal', 'true');
            this.overlay.setAttribute('aria-labelledby', 'display-options-title');
            document.body.appendChild(this.overlay);
        }
        return this.overlay;
    },

    closeModal() {
        if (!this.overlay) return;
        DesktopAppearanceMenu.close();
        this.overlay.classList.add('is-hidden');
        this.triggerBtn?.setAttribute('aria-expanded', 'false');
        this.activeAnchor?.setAttribute('aria-expanded', 'false');
        this.activeAnchor = null;
        if (this.backdropHandler) {
            this.overlay.removeEventListener('mousedown', this.backdropHandler);
            this.backdropHandler = null;
        }
        if (this.keyHandler) {
            document.removeEventListener('keydown', this.keyHandler);
            this.keyHandler = null;
        }
    },

    optionRow(id, label, checked) {
        return `<label class="display-options-row" for="${id}">
            <input type="checkbox" class="display-options-checkbox" id="${id}"${checked ? ' checked' : ''}>
            <span class="display-options-row-label">${escapeHtml(label)}</span>
        </label>`;
    },

    stepperRow({ idPrefix, label, valuePercent, disabled = false, disabledHint = '' }) {
        const disabledClass = disabled ? ' is-disabled' : '';
        const disabledAttr = disabled ? ' disabled' : '';
        return `<div class="display-options-stepper-row${disabledClass}">
            <span class="display-options-stepper-label">${escapeHtml(label)}</span>
            ${disabled && disabledHint ? `<span class="display-options-row-hint">${escapeHtml(disabledHint)}</span>` : ''}
            <span class="display-options-stepper" aria-label="${escapeHtml(label)}">
                <button type="button" id="${idPrefix}-out" class="btn btn--compact btn--icon display-options-stepper-btn" title="Decrease" aria-label="Decrease ${escapeHtml(label)}"${disabledAttr}>−</button>
                <span id="${idPrefix}-label" class="display-options-stepper-value">${escapeHtml(valuePercent)}</span>
                <button type="button" id="${idPrefix}-in" class="btn btn--compact btn--icon display-options-stepper-btn" title="Increase" aria-label="Increase ${escapeHtml(label)}"${disabledAttr}>+</button>
            </span>
        </div>`;
    },

    sliderRow({ id, label, valuePercent, min = 0.1, max = 1, step = 0.05 }) {
        return `<div class="display-options-slider-row">
            <span class="display-options-slider-label">${escapeHtml(label)}</span>
            <span class="display-options-slider-value" id="${id}-value">${valuePercent}</span>
            <input type="range" class="display-options-slider" id="${id}" min="${min}" max="${max}" step="${step}" value="${valuePercent}" aria-label="${escapeHtml(label)}">
        </div>`;
    },

    themeRowHtml(selectedId) {
        const buildButton = (theme) => {
            const selected = theme.id === selectedId;
            return `<button type="button" class="app-theme-option app-theme-option--compact${selected ? ' is-selected' : ''}" data-theme="${theme.id}" role="menuitemradio" aria-checked="${selected}" title="${escapeHtml(theme.label)}" aria-label="${escapeHtml(theme.label)}">
                <span class="app-theme-swatch" aria-hidden="true">${theme.swatch.map(c => `<span class="app-theme-swatch-chip" style="background:${c}"></span>`).join('')}</span>
                ${selected ? '<span class="app-theme-check" aria-hidden="true">✓</span>' : ''}
            </button>`;
        };

        const regular = APP_THEMES.filter(t => !t.special).map(buildButton).join('');
        const fancy = APP_THEMES.filter(t => t.special).map(buildButton).join('');

        return `
            <div class="display-options-theme-group">
                <span class="display-options-theme-group-label">Regular</span>
                <div class="display-options-theme-group-buttons">${regular}</div>
            </div>
            <div class="display-options-theme-group">
                <span class="display-options-theme-group-label">Fancy</span>
                <div class="display-options-theme-group-buttons">${fancy}</div>
            </div>
        `;
    },

    bgRow(id, label, cssVar) {
        return `<button type="button" class="display-options-bg-btn btn btn--compact btn--icon" id="${id}" title="${escapeHtml(label)}" aria-label="${escapeHtml(label)}">
            <span class="display-options-swatch" style="background: var(${cssVar})" aria-hidden="true"></span>
        </button>`;
    },

    themeTokenRow(id, key, label) {
        const value = readUserTheme()[key] || DEFAULT_TOKENS[key];
        return `<button type="button" class="theme-token-btn" id="${id}" title="${escapeHtml(label)}: ${value}" aria-label="${escapeHtml(label)}">
            <span class="display-options-swatch" style="background: ${value}" aria-hidden="true"></span>
        </button>`;
    },

    noteFontSelectHtml(selectedId) {
        return `<select id="display-opt-note-font" class="note-font-select" aria-label="Note font">
            ${NOTE_FONTS.map((font) => {
                const selected = font.id === selectedId;
                const style = font.family ? ` style="font-family:${font.family}"` : '';
                return `<option value="${font.id}"${selected ? ' selected' : ''}${style}>${escapeHtml(font.label)}</option>`;
            }).join('')}
        </select>`;
    },

    setRadioGroupSelection(root, selector, selectedId, dataAttr) {
        root.querySelectorAll(selector).forEach((btn) => {
            const selected = btn.dataset[dataAttr] === selectedId;
            btn.classList.toggle('is-selected', selected);
            btn.setAttribute('aria-checked', String(selected));
            let check = btn.querySelector('.clock-style-check');
            if (selected && !check) {
                check = document.createElement('span');
                check.className = 'clock-style-check';
                check.setAttribute('aria-hidden', 'true');
                check.textContent = '✓';
                btn.appendChild(check);
            } else if (!selected && check) {
                check.remove();
            }
        });
    },

    setSelectSelection(root, selector, selectedId) {
        const select = root.querySelector(selector);
        if (select) {
            select.value = selectedId;
        }
    },

    syncModalUi(root = this.overlay) {
        if (!root) return;

        const matchingThemeId = findMatchingThemeId();
        this.setRadioGroupSelection(root, '.app-theme-option', matchingThemeId || 'dark', 'theme');
        this.setSelectSelection(root, '#display-opt-note-font', this.options.noteFontId);
        this.setRadioGroupSelection(root, '.brand-icon-option', this.options.brandIconId, 'brandIcon');

        /* Sync theme token pickers */
        TOKEN_KEYS.forEach((key, index) => {
            const btn = root.querySelector(`#theme-token-${index}`);
            if (btn) {
                const value = readUserTheme()[key] || DEFAULT_TOKENS[key];
                btn.querySelector('.display-options-swatch').style.background = value;
                btn.title = `${THEME_TOKEN_LABELS[key]}: ${value}`;
            }
        });

        NoteFontScale.updateLabels();
        DesktopZoom.updateButtons();
        this.syncDesktopTiles(root);

        /* Module flags are read fresh: a cross-tab change while the modal was
           closed must not render stale checkboxes. */
        const sidebarModules = readSidebarModules();
        this.options.sidebarModules = sidebarModules;
        SIDEBAR_MODULE_TOGGLES.forEach(({ id }) => {
            const input = root.querySelector(`#display-opt-module-${id}`);
            if (input) input.checked = sidebarModules[id] !== false;
        });

        const bgAnimToggle = root.querySelector('#display-opt-bg-animations');
        if (bgAnimToggle) bgAnimToggle.checked = this.options.backgroundAnimations !== false;

        const undockOpacityInput = root.querySelector('#display-opt-undock-opacity');
        if (undockOpacityInput) {
            undockOpacityInput.value = String(this.options.undockedModuleOpacity ?? 1);
            const undockOpacityLabel = root.querySelector('#display-opt-undock-opacity-value');
            if (undockOpacityLabel) {
                undockOpacityLabel.textContent = `${Math.round((this.options.undockedModuleOpacity ?? 1) * 100)}%`;
            }
        }

        const dockOpacityInput = root.querySelector('#display-opt-dock-opacity');
        if (dockOpacityInput) {
            dockOpacityInput.value = String(this.options.desktopDockOpacity ?? 1);
            const dockOpacityLabel = root.querySelector('#display-opt-dock-opacity-value');
            if (dockOpacityLabel) {
                dockOpacityLabel.textContent = `${Math.round((this.options.desktopDockOpacity ?? 1) * 100)}%`;
            }
        }

        this.setSelectSelection(root, '#display-opt-transitions', normalizeTransitionsMode(this.options.transitionsMode));

        const today = normalizeTodayLine(this.options.plannerTodayLine);
        const todayColorBtn = root.querySelector('#display-opt-planner-today-color');
        if (todayColorBtn) {
            const swatch = todayColorBtn.querySelector('.display-options-swatch');
            if (swatch) swatch.style.background = today.color;
        }
        this.setSelectSelection(root, '#display-opt-planner-today-style', today.style);
        this.setSelectSelection(root, '#display-opt-planner-today-thickness', String(today.thickness));

        const flavour = normalizeKanbanFlavour(this.options.plannerKanbanFlavour);
        root.querySelectorAll('input[name="display-opt-kanban-flavour"]').forEach((input) => {
            input.checked = input.value === flavour;
        });

        /* File cabinet materials — folder texture and cabinet texture are
           independent knobs, so neither is locked under any theme. */
        const fcBgSelect = root.querySelector('#display-opt-fc-bg');
        if (fcBgSelect) fcBgSelect.value = this.options.fileCabinetBg || 'smooth';
        this.syncSurfaceSelects(root);

        this.syncButtonState();
    },

    syncSurfaceSelects(root = this.overlay) {
        if (!root) return;
        const prefs = readSurfacePrefs();
        Object.entries(prefs).forEach(([kind, value]) => {
            const select = root.querySelector(`#display-opt-${kind}-surface`);
            if (select) select.value = value;
        });
    },

    syncDesktopTiles(root) {
        const count = DesktopManager.getDesktopCount();
        root.querySelectorAll('.display-opt-desktop-tile').forEach((tile) => {
            const id = Number(tile.dataset.desktopId);
            const enabled = id <= count;
            const alwaysOn = id === 1;
            const nextOnly = id === count + 1;
            const removable = enabled && id === count && id > 1;
            const solid = enabled && id < count; // checked but not the end — can't remove yet
            const locked = !enabled && !nextOnly;
            tile.classList.toggle('is-enabled', enabled);
            tile.classList.toggle('is-available', nextOnly);
            tile.classList.toggle('is-removable', removable);
            tile.classList.toggle('is-solid', solid);
            tile.classList.toggle('is-locked', locked);
            tile.classList.toggle('is-always-on', alwaysOn);
            tile.setAttribute('aria-checked', enabled ? 'true' : 'false');
            const interactive = removable || nextOnly;
            tile.setAttribute('aria-disabled', interactive ? 'false' : 'true');
            tile.tabIndex = interactive || alwaysOn ? 0 : -1;
            if (alwaysOn) {
                tile.title = 'Desktop 1 (always on)';
            } else if (solid) {
                tile.title = `Desktop ${id} — turn off desktop ${count} first`;
            } else if (removable) {
                tile.title = `Desktop ${id} — click to turn off`;
            } else if (nextOnly) {
                tile.title = `Desktop ${id} — click to enable`;
            } else {
                tile.title = `Desktop ${id} — enable ${count + 1} first`;
            }
            const swatch = tile.querySelector('.display-opt-desktop-swatch');
            if (swatch) {
                swatch.style.background = DesktopManager.getDesktopColor(id);
            }
            const check = tile.querySelector('.display-opt-desktop-check');
            if (check) {
                check.checked = enabled;
                check.disabled = !removable && !nextOnly;
            }
        });
        this.syncDesktopAppearanceMarks(root);
    },

    /** Accent the per-tile background button so a customized desktop is visible at a glance. */
    syncDesktopAppearanceMarks(root = this.overlay) {
        if (!root) return;
        root.querySelectorAll('[data-desktop-style]').forEach((btn) => {
            const id = Number(btn.dataset.desktopStyle);
            const custom = Boolean(DesktopManager.getDesktopAppearance(id));
            btn.classList.toggle('is-customized', custom);
            btn.title = custom
                ? `Desktop ${id} background — customized`
                : `Desktop ${id} background`;
        });
    },

    confirmRemoveDesktopWithNotes(desktopId, items) {
        const n = DesktopManager.countNotesOnDesktop(desktopId, items);
        if (n <= 0) return true;
        const noteWord = n === 1 ? 'note' : 'notes';
        return window.confirm(
            `Desktop ${desktopId} has ${n} ${noteWord}. ` +
            `They will be moved to Desktop 1 — no data will be lost. Continue?`
        );
    },

    confirmResetDesktopsWithNotes(items) {
        const count = DesktopManager.getDesktopCount();
        if (count <= DEFAULT_DESKTOP_COUNT) return true;
        const n = DesktopManager.countNotesOnDesktopsAbove(DEFAULT_DESKTOP_COUNT, items);
        if (n <= 0) return true;
        const noteWord = n === 1 ? 'note' : 'notes';
        return window.confirm(
            `${n} ${noteWord} on desktop${count > DEFAULT_DESKTOP_COUNT + 1 ? 's' : ''} ` +
            `${DEFAULT_DESKTOP_COUNT + 1}${count > DEFAULT_DESKTOP_COUNT + 1 ? `–${count}` : ''} ` +
            `will be moved to Desktop 1 — no data will be lost. Continue?`
        );
    },

    desktopsTilesHtml() {
        const count = DesktopManager.getDesktopCount();
        const tiles = [];
        for (let i = 1; i <= MAX_DESKTOP_COUNT; i++) {
            const enabled = i <= count;
            const alwaysOn = i === 1;
            const nextOnly = i === count + 1;
            const removable = enabled && i === count && i > 1;
            const solid = enabled && i < count;
            const locked = !enabled && !nextOnly;
            const color = DesktopManager.getDesktopColor(i);
            const customized = Boolean(DesktopManager.getDesktopAppearance(i));
            const classes = [
                'display-opt-desktop-tile',
                enabled ? 'is-enabled' : '',
                nextOnly ? 'is-available' : '',
                removable ? 'is-removable' : '',
                solid ? 'is-solid' : '',
                locked ? 'is-locked' : '',
                alwaysOn ? 'is-always-on' : ''
            ].filter(Boolean).join(' ');
            const interactive = removable || nextOnly;
            tiles.push(`<div
                class="${classes}"
                data-desktop-id="${i}"
                role="checkbox"
                tabindex="${interactive || alwaysOn ? 0 : -1}"
                aria-checked="${enabled ? 'true' : 'false'}"
                aria-disabled="${interactive ? 'false' : 'true'}"
                aria-label="Desktop ${i}">
                <span class="display-opt-desktop-swatch" style="background:${escapeHtml(color)}" aria-hidden="true">
                    <span class="display-opt-desktop-num">${i}</span>
                </span>
                <input type="checkbox" class="display-opt-desktop-check" tabindex="-1" ${enabled ? 'checked' : ''} ${!removable && !nextOnly ? 'disabled' : ''} aria-hidden="true">
                <button type="button" class="display-opt-desktop-style-btn${customized ? ' is-customized' : ''}" data-desktop-style="${i}" title="Desktop ${i} background${customized ? ' — customized' : ''}" aria-label="Background of desktop ${i}" aria-haspopup="dialog" aria-expanded="false">${CARD_ICONS.surface}</button>
                <button type="button" class="display-opt-desktop-color-btn" data-desktop-color="${i}" title="Desktop ${i} color" aria-label="Choose color for desktop ${i}">${CARD_ICONS.color}</button>
            </div>`);
        }
        return `<div class="display-opt-desktops-grid" role="group" aria-label="Desktops">${tiles.join('')}</div>
            <p class="display-options-row-hint">Each desktop can override the material above with its own colour or picture — hover a tile for the buttons.</p>`;
    },

    fileCabinetBgRowHtml() {
        const active = this.options.fileCabinetBg || 'smooth';
        const options = [
            { value: 'none', label: 'None' },
            { value: 'smooth', label: 'Smooth' },
            { value: 'striped', label: 'Striped' },
            { value: 'dots', label: 'Dots' },
            { value: 'polished-metal', label: 'Polished metal' },
            { value: 'carbon-fiber', label: 'Carbon fiber' },
            { value: 'wood', label: 'Wood' },
            { value: 'stone', label: 'Stone tablet' },
            { value: 'bricks', label: 'Bricks' },
            { value: 'gradient', label: 'Gradient' },
            { value: 'sunset', label: 'Sunset' }
        ];
        return `
            <div class="display-options-section display-options-section--file-cabinet">
                <h3 class="display-options-heading">File cabinet</h3>
                <p class="display-options-subheading">Drawer background</p>
                <div class="file-cabinet-bg-select-wrapper">
                    <select id="display-opt-fc-bg" class="file-cabinet-bg-select" aria-label="File cabinet drawer background">
                        ${options.map((o) => {
                            const selected = active === o.value;
                            return `<option value="${o.value}"${selected ? ' selected' : ''}>${escapeHtml(o.label)}</option>`;
                        }).join('')}
                    </select>
                </div>
                <p class="display-options-row-hint" id="display-opt-fc-bg-hint">Drawer background for open file cabinet drawers.</p>
                <p class="display-options-subheading">Cabinet texture</p>
                ${this.surfaceSelectHtml('drawer')}
                <p class="display-options-row-hint">Material for the cabinet body and its filed chips. Works alongside the drawer background above.</p>
            </div>
        `;
    },

    /**
     * One picker per surface kind. The same list feeds the desktop, the global
     * note background and the cabinet, so every material is reachable from any
     * theme — that is the whole point of themeSurfaces.js.
     */
    surfaceSelectHtml(kind) {
        const active = readSurfacePrefs()[kind];
        const label = SURFACE_KIND_LABELS[kind] || kind;
        const options = surfaceOptions(kind).map((option) => {
            const selected = option.id === active ? ' selected' : '';
            return `<option value="${escapeHtml(option.id)}"${selected}>${escapeHtml(option.label)}</option>`;
        }).join('');
        return `<div class="file-cabinet-bg-select-wrapper">
                    <select id="display-opt-${kind}-surface" class="file-cabinet-bg-select display-options-surface-select" data-surface-kind="${escapeHtml(kind)}" aria-label="${escapeHtml(label)}">${options}</select>
                </div>`;
    },

    plannerTodayLineRowHtml(todayLine) {
        const tl = normalizeTodayLine(todayLine);
        const styleOpts = PLANNER_TODAY_LINE_STYLES.map((s) => {
            const sel = s === tl.style ? ' selected' : '';
            const label = s.charAt(0).toUpperCase() + s.slice(1);
            return `<option value="${s}"${sel}>${label}</option>`;
        }).join('');
        const thickOpts = PLANNER_TODAY_LINE_THICKNESSES.map((t) => {
            const sel = t === tl.thickness ? ' selected' : '';
            return `<option value="${t}"${sel}>${t}px</option>`;
        }).join('');
        return `
            <div class="display-options-planner-today">
                <label class="display-options-planner-today-row">
                    <span class="display-options-row-label">Color</span>
                    <button type="button" class="display-options-swatch-btn" id="display-opt-planner-today-color" title="Today line color" aria-label="Today line color">
                        <span class="display-options-swatch" style="background:${escapeHtml(tl.color)}" aria-hidden="true"></span>
                    </button>
                </label>
                <label class="display-options-planner-today-row" for="display-opt-planner-today-style">
                    <span class="display-options-row-label">Style</span>
                    <select id="display-opt-planner-today-style" class="form-input display-options-select">${styleOpts}</select>
                </label>
                <label class="display-options-planner-today-row" for="display-opt-planner-today-thickness">
                    <span class="display-options-row-label">Thickness</span>
                    <select id="display-opt-planner-today-thickness" class="form-input display-options-select">${thickOpts}</select>
                </label>
            </div>
        `;
    },

    plannerKanbanFlavourRowHtml(flavourId) {
        const active = normalizeKanbanFlavour(flavourId);
        const options = [
            { id: 'release', label: 'Release', titles: KANBAN_FLAVOURS.release.join(' · ') },
            { id: 'workflow', label: 'Workflow', titles: KANBAN_FLAVOURS.workflow.join(' · ') }
        ];
        const rows = options.map((o) => {
            const checked = o.id === active ? ' checked' : '';
            return `<label class="display-options-row" for="display-opt-kanban-${o.id}">
                <input type="radio" class="display-options-radio" id="display-opt-kanban-${o.id}" name="display-opt-kanban-flavour" value="${o.id}"${checked}>
                <span class="display-options-row-label">${escapeHtml(o.label)}</span>
                <span class="display-options-row-hint">${escapeHtml(o.titles)}</span>
            </label>`;
        }).join('');
        return `<div class="display-options-check-row" role="radiogroup" aria-label="Kanban column titles">${rows}</div>`;
    },

    bindStepper(root, { idPrefix, onOut, onIn, disabled = false }) {
        if (disabled) return;
        root.querySelector(`#${idPrefix}-out`)?.addEventListener('click', (e) => {
            e.stopPropagation();
            onOut();
            this.syncModalUi(root);
        });
        root.querySelector(`#${idPrefix}-in`)?.addEventListener('click', (e) => {
            e.stopPropagation();
            onIn();
            this.syncModalUi(root);
        });
    },

    buildModalHtml() {
        const opts = this.options;
        /* Fresh read so cross-tab changes made while the modal was closed are
           reflected the moment it reopens. */
        const sidebarModules = readSidebarModules();
        opts.sidebarModules = sidebarModules;
        const noteScalePct = `${Math.round(NoteFontScale.getScale() * 100)}%`;
        const desktopZoomPct = `${Math.round(DesktopZoom.getScale() * 100)}%`;
        const desktopZoomEnabled = this.isDesktopZoomEnabled();

        /* Build theme token rows */
        const themeTokenRows = TOKEN_KEYS.map((key, index) => {
            return this.themeTokenRow(`theme-token-${index}`, key, THEME_TOKEN_LABELS[key]);
        }).join('');

        const matchingThemeId = findMatchingThemeId();
        const selectedThemeId = matchingThemeId || 'dark';

        return `
            <div class="modal modal--wide display-options-modal">
                <div class="display-options-header">
                    <h2 id="display-options-title" class="display-options-title">Display options</h2>
                    <button type="button" class="card-act card-act--close display-options-close" id="display-opt-close" title="Close" aria-label="Close">${CARD_ICONS.close}</button>
                </div>
                <div class="display-options-body modal-body">
                    <div class="display-options-list">
                        <div class="display-options-section display-options-section--theme">
                            <h3 class="display-options-heading">Theme</h3>
                            ${this.themeRowHtml(selectedThemeId)}
                            <p class="display-options-subheading">Colors</p>
                            <div class="display-options-bg-row-group">
                                ${themeTokenRows}
                            </div>
                            <p class="display-options-subheading">Site icon</p>
                            <div class="brand-icon-list">${buildBrandIconOptionsHtml(opts.brandIconId)}</div>
                        </div>
                        <div class="display-options-section display-options-section--typography">
                            <h3 class="display-options-heading">Typography</h3>
                            <div class="note-font-select-wrapper">${this.noteFontSelectHtml(opts.noteFontId)}</div>
                            <div class="display-options-scale-row">
                                ${this.stepperRow({
                                    idPrefix: 'display-opt-note-scale',
                                    label: 'Text size',
                                    valuePercent: noteScalePct
                                })}
                                ${this.stepperRow({
                                    idPrefix: 'display-opt-desktop-zoom',
                                    label: 'Desktop zoom',
                                    valuePercent: desktopZoomPct,
                                    disabled: !desktopZoomEnabled,
                                    disabledHint: desktopZoomEnabled ? '' : 'Desktop only'
                                })}
                            </div>
                        </div>
                        <div class="display-options-section display-options-section--notes">
                            <h3 class="display-options-heading">Notes on desktop</h3>
                            <div class="display-options-check-row">
                                ${this.optionRow('display-opt-category-band', 'Category color band', opts.showCategoryBand)}
                                ${this.optionRow('display-opt-category', 'Category name', opts.showCategoryName)}
                                ${this.optionRow('display-opt-use-category-colors', 'Use category colors', opts.useCategoryColors)}
                                ${this.optionRow('display-opt-created', 'Created date', opts.showCreatedDate)}
                                ${this.optionRow('display-opt-note-size', 'Note size', opts.showNoteSize)}
                                ${this.optionRow('display-opt-note-lines', 'Number of lines', opts.showLineCount)}
                            </div>
                            <p class="display-options-subheading">Desktop appearance</p>
                            <div class="display-options-check-row display-options-check-row--inline">
                                ${this.optionRow('display-opt-gradient', 'Gradient background', opts.desktopGradient)}
                                ${this.optionRow('display-opt-grid-lines', 'Show grid lines', opts.desktopGridLines)}
                                ${this.optionRow('display-opt-ruler-h', 'Horizontal ruler', opts.showRulerHorizontal)}
                                ${this.optionRow('display-opt-ruler-v', 'Vertical ruler', opts.showRulerVertical)}
                                ${this.optionRow('display-opt-bg-animations', 'Background animations', opts.backgroundAnimations !== false)}
                            </div>
                            <p class="display-options-row-hint">Twinkling stars and nebula glow. Off keeps the material but freezes it; system reduced-motion always wins.</p>
                            <p class="display-options-subheading">Note background</p>
                            ${this.surfaceSelectHtml('card')}
                            <p class="display-options-row-hint">Texture for every note. Any single note can still override it from its toolbar.</p>
                            <p class="display-options-subheading">Desktop material</p>
                            ${this.surfaceSelectHtml('desktop')}
                            <p class="display-options-row-hint">Texture painted on the workspace behind the notes.</p>
                            <p class="display-options-subheading">Desktops</p>
                            ${this.desktopsTilesHtml()}
                        </div>
                        ${this.fileCabinetBgRowHtml()}
                        <div class="display-options-section display-options-section--planner">
                            <h3 class="display-options-heading">Planner</h3>
                            <p class="display-options-subheading">Today line (chart)</p>
                            ${this.plannerTodayLineRowHtml(opts.plannerTodayLine)}
                            <p class="display-options-subheading">Kanban columns</p>
                            ${this.plannerKanbanFlavourRowHtml(opts.plannerKanbanFlavour)}
                        </div>
                        <div class="display-options-section display-options-section--popout">
                            <h3 class="display-options-heading">Pop-out windows</h3>
                            <p class="display-options-subheading">Window style</p>
                            <div class="display-options-check-row" role="radiogroup" aria-label="Pop-out window style">
                                <label class="display-options-row" for="display-opt-popout-pip">
                                    <input type="radio" class="display-options-radio" id="display-opt-popout-pip" name="display-opt-popout" value="pip"${opts.popoutMode === 'pip' ? ' checked' : ''}>
                                    <span class="display-options-row-label">Floating window (no browser frame)</span>
                                </label>
                                <label class="display-options-row" for="display-opt-popout-window">
                                    <input type="radio" class="display-options-radio" id="display-opt-popout-window" name="display-opt-popout" value="window"${opts.popoutMode === 'window' ? ' checked' : ''}>
                                    <span class="display-options-row-label">Browser window</span>
                                </label>
                            </div>
                            <p class="display-options-row-hint">Chrome/Edge show notes and sidebar modules in a frameless, always-on-top floating window. Other browsers automatically fall back to a normal browser window.</p>
                        </div>
                        <div class="display-options-section display-options-section--sidebar">
                            <h3 class="display-options-heading">Sidebar</h3>
                            <p class="display-options-subheading">Modules</p>
                            <div class="display-options-check-row">
                                ${SIDEBAR_MODULE_TOGGLES.map(({ id, label }) => this.optionRow(
                                    `display-opt-module-${id}`,
                                    label,
                                    sidebarModules[id] !== false
                                )).join('\n                                ')}
                            </div>
                            <p class="display-options-row-hint">Off hides the module and stops its background work — radio/TV playback, casts and weather updates.</p>
                            <p class="display-options-subheading">Opacity</p>
                            ${this.sliderRow({
                                id: 'display-opt-undock-opacity',
                                label: 'Undocked module opacity',
                                valuePercent: `${Math.round((opts.undockedModuleOpacity ?? 1) * 100)}%`,
                                min: 0.1,
                                max: 1,
                                step: 0.05
                            })}
                            ${this.sliderRow({
                                id: 'display-opt-dock-opacity',
                                label: 'Desktop switcher opacity',
                                valuePercent: `${Math.round((opts.desktopDockOpacity ?? 1) * 100)}%`,
                                min: 0.1,
                                max: 1,
                                step: 0.05
                            })}
                            <p class="display-options-subheading">Transitions</p>
                            <div class="file-cabinet-bg-select-wrapper">
                                <select id="display-opt-transitions" class="file-cabinet-bg-select" aria-label="UI transitions">
                                    <option value="smooth"${normalizeTransitionsMode(opts.transitionsMode) === 'smooth' ? ' selected' : ''}>Smooth</option>
                                    <option value="off"${normalizeTransitionsMode(opts.transitionsMode) === 'off' ? ' selected' : ''}>Off</option>
                                </select>
                            </div>
                            <p class="display-options-row-hint">Smooth morphs File Cabinet expand and Focus enter/exit. System reduced-motion always disables animations.</p>
                        </div>
                    </div>
                </div>
                <div class="display-options-footer">
                    <button type="button" class="btn btn--compact btn--icon display-options-reset-theme" id="display-opt-reset-theme" title="Reset theme" aria-label="Reset theme">${ACTION_ICONS.appTheme}</button>
                    <button type="button" class="btn btn--compact display-options-reset-desktops" id="display-opt-reset-desktops" title="Reset desktops to defaults (3 desktops, standard colors)">Reset desktops</button>
                    <button type="button" class="btn btn--compact btn--icon display-options-reset" id="display-opt-reset" title="Reset to defaults" aria-label="Reset to defaults">${ACTION_ICONS.resetCustomization}</button>
                </div>
            </div>
        `;
    },

    bindModalInteractions(root) {
        const bindToggle = (id, key) => {
            root.querySelector(`#${id}`)?.addEventListener('change', (e) => {
                e.stopPropagation();
                this.setOptions({ [key]: e.target.checked });
            });
        };

        bindToggle('display-opt-category-band', 'showCategoryBand');
        bindToggle('display-opt-category', 'showCategoryName');
        bindToggle('display-opt-created', 'showCreatedDate');
        bindToggle('display-opt-note-size', 'showNoteSize');
        bindToggle('display-opt-note-lines', 'showLineCount');
        bindToggle('display-opt-gradient', 'desktopGradient');
        bindToggle('display-opt-grid-lines', 'desktopGridLines');
        bindToggle('display-opt-ruler-h', 'showRulerHorizontal');
        bindToggle('display-opt-ruler-v', 'showRulerVertical');
        bindToggle('display-opt-use-category-colors', 'useCategoryColors');
        bindToggle('display-opt-bg-animations', 'backgroundAnimations');

        SIDEBAR_MODULE_TOGGLES.forEach(({ id }) => {
            root.querySelector(`#display-opt-module-${id}`)?.addEventListener('change', (e) => {
                e.stopPropagation();
                this.setOptions({ sidebarModules: { [id]: e.target.checked } });
            });
        });

        root.querySelectorAll('input[name="display-opt-popout"]').forEach((radio) => {
            radio.addEventListener('change', (e) => {
                e.stopPropagation();
                this.setOptions({ popoutMode: e.target.value === 'window' ? 'window' : 'pip' });
            });
        });

        const fcBgSelect = root.querySelector('#display-opt-fc-bg');
        if (fcBgSelect) {
            fcBgSelect.addEventListener('change', (e) => {
                e.stopPropagation();
                this.setOptions({ fileCabinetBg: e.target.value });
            });
        }

        /* Surface pickers — stored by themeSurfaces.js, not by display options. */
        root.querySelectorAll('.display-options-surface-select').forEach((select) => {
            select.addEventListener('change', (e) => {
                e.stopPropagation();
                const kind = select.dataset.surfaceKind;
                if (!kind) return;
                setSurface(kind, e.target.value);
                this.syncButtonState();
                this.onChange?.(this.options);
            });
        });

        const undockOpacityInput = root.querySelector('#display-opt-undock-opacity');
        if (undockOpacityInput) {
            const updateOpacity = () => {
                const value = parseFloat(undockOpacityInput.value);
                if (!Number.isFinite(value)) return;
                this.setOptions({ undockedModuleOpacity: value });
                const label = root.querySelector('#display-opt-undock-opacity-value');
                if (label) label.textContent = `${Math.round(value * 100)}%`;
            };
            undockOpacityInput.addEventListener('input', updateOpacity);
            undockOpacityInput.addEventListener('change', updateOpacity);
        }

        const dockOpacityInput = root.querySelector('#display-opt-dock-opacity');
        if (dockOpacityInput) {
            const updateDockOpacity = () => {
                const value = parseFloat(dockOpacityInput.value);
                if (!Number.isFinite(value)) return;
                this.setOptions({ desktopDockOpacity: value });
                const label = root.querySelector('#display-opt-dock-opacity-value');
                if (label) label.textContent = `${Math.round(value * 100)}%`;
            };
            dockOpacityInput.addEventListener('input', updateDockOpacity);
            dockOpacityInput.addEventListener('change', updateDockOpacity);
        }

        const transitionsSelect = root.querySelector('#display-opt-transitions');
        if (transitionsSelect) {
            transitionsSelect.addEventListener('change', (e) => {
                e.stopPropagation();
                this.setOptions({ transitionsMode: normalizeTransitionsMode(transitionsSelect.value) });
            });
        }

        const todayStyle = root.querySelector('#display-opt-planner-today-style');
        if (todayStyle) {
            todayStyle.addEventListener('change', (e) => {
                e.stopPropagation();
                this.setOptions({ plannerTodayLine: { style: e.target.value } });
            });
        }
        const todayThickness = root.querySelector('#display-opt-planner-today-thickness');
        if (todayThickness) {
            todayThickness.addEventListener('change', (e) => {
                e.stopPropagation();
                this.setOptions({ plannerTodayLine: { thickness: Number(e.target.value) } });
            });
        }
        root.querySelector('#display-opt-planner-today-color')?.addEventListener('click', (e) => {
            e.stopPropagation();
            const btn = e.currentTarget;
            const current = normalizeTodayLine(this.options.plannerTodayLine);
            ColorPicker.open({
                anchor: btn,
                presets: PALETTE_NOTE,
                value: resolveNoteColor(current.color),
                onSelect: (color) => {
                    const hex = resolveNoteColor(color);
                    this.setOptions({ plannerTodayLine: { color: hex } });
                    const swatch = btn.querySelector('.display-options-swatch');
                    if (swatch) swatch.style.background = hex;
                }
            });
        });

        root.querySelectorAll('input[name="display-opt-kanban-flavour"]').forEach((input) => {
            input.addEventListener('change', (e) => {
                e.stopPropagation();
                if (!input.checked) return;
                this.setOptions({ plannerKanbanFlavour: normalizeKanbanFlavour(input.value) });
            });
        });

        root.querySelectorAll('.app-theme-option').forEach((btn) => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const newThemeId = btn.dataset.theme;
                const newTheme = getThemeById(newThemeId);
                
                /* Overwrite user theme with preset tokens */
                if (newTheme && newTheme.tokens) {
                    writeUserTheme(newTheme.tokens);
                }
                
                AppTheme.setTheme(newThemeId);
                this.syncModalUi(root);
            });
        });

        root.querySelector('#display-opt-note-font')?.addEventListener('change', (e) => {
            e.stopPropagation();
            this.setNoteFont(e.target.value);
            this.syncModalUi(root);
        });

        root.querySelectorAll('.brand-icon-option').forEach((btn) => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                this.setOptions({ brandIconId: btn.dataset.brandIcon });
                this.syncModalUi(root);
            });
        });

        /* Theme token color pickers */
        TOKEN_KEYS.forEach((key, index) => {
            const btn = root.querySelector(`#theme-token-${index}`);
            if (btn) {
                btn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const picker = createThemePicker({
                        storageKey: 'matrix_custom_theme_tokens',
                        tokenKey: key,
                        defaultColor: DEFAULT_TOKENS[key],
                        presets: [
                            { value: '#000000', label: 'Black' },
                            { value: '#121214', label: 'Default' },
                            { value: '#2d3748', label: 'Slate' },
                            { value: '#718096', label: 'Cool Gray' },
                            { value: '#e53e3e', label: 'Muted Red' },
                            { value: '#dd6b20', label: 'Warm Orange' },
                            { value: '#d69e2e', label: 'Soft Amber' },
                            { value: '#38a169', label: 'Sage Green' },
                            { value: '#319795', label: 'Teal' },
                            { value: '#3182ce', label: 'Soft Blue' },
                            { value: '#805ad5', label: 'Muted Purple' },
                            { value: '#b7791f', label: 'Sand' },
                            { value: '#f7fafc', label: 'Off-White' },
                            { value: '#edf2f7', label: 'Light Gray' },
                            { value: '#feebc8', label: 'Soft Peach' },
                            { value: '#ffffff', label: 'White' }
                        ],
                        cssVar: key,
                        ariaLabel: THEME_TOKEN_LABELS[key],
                        onApply: (value) => {
                            const userTheme = readUserTheme();
                            userTheme[key] = value;
                            writeUserTheme(userTheme);
                            applyUserTheme({ [key]: value });
                            this.syncButtonState();
                        }
                    });
                    picker.openPicker(btn);
                });
            }
        });

        /* Reset theme button - resets to default theme */
        root.querySelector('#display-opt-reset-theme')?.addEventListener('click', (e) => {
            e.stopPropagation();
            AppTheme.setTheme('dark');
            this.rebuildModal();
        });

        this.bindStepper(root, {
            idPrefix: 'display-opt-note-scale',
            onOut: () => NoteFontScale.step(-NoteFontScale.SCALE_STEP),
            onIn: () => NoteFontScale.step(NoteFontScale.SCALE_STEP)
        });

        this.bindStepper(root, {
            idPrefix: 'display-opt-desktop-zoom',
            disabled: !this.isDesktopZoomEnabled(),
            onOut: () => DesktopZoom.step(-DesktopZoom.ZOOM_STEP),
            onIn: () => DesktopZoom.step(DesktopZoom.ZOOM_STEP)
        });

        root.querySelectorAll('.display-opt-desktop-tile').forEach((tile) => {
            const toggle = () => {
                const id = Number(tile.dataset.desktopId);
                const items = this.getItems?.() || [];
                const count = DesktopManager.getDesktopCount();
                // Removing the last enabled desktop — confirm if it has notes
                if (id === count && id > 1) {
                    if (!this.confirmRemoveDesktopWithNotes(id, items)) return;
                }
                DesktopManager.toggleDesktopSlot(id, items);
                this.syncDesktopTiles(root);
            };
            tile.addEventListener('click', (e) => {
                e.stopPropagation();
                if (e.target.closest('[data-desktop-color], [data-desktop-style]')) return;
                toggle();
            });
            tile.addEventListener('keydown', (e) => {
                if (e.key !== 'Enter' && e.key !== ' ') return;
                if (e.target.closest('[data-desktop-color], [data-desktop-style]')) return;
                e.preventDefault();
                e.stopPropagation();
                toggle();
            });
        });

        root.querySelectorAll('[data-desktop-style]').forEach((btn) => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                e.preventDefault();
                DesktopAppearanceMenu.open({
                    anchor: btn,
                    desktopId: Number(btn.dataset.desktopStyle)
                });
            });
        });

        root.querySelectorAll('[data-desktop-color]').forEach((btn) => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                e.preventDefault();
                const id = Number(btn.dataset.desktopColor);
                ColorPicker.open({
                    anchor: btn,
                    presets: PALETTE_DESKTOP,
                    value: DesktopManager.getDesktopColor(id),
                    align: 'start',
                    onSelect: (color) => {
                        DesktopManager.setDesktopColor(id, color);
                        this.syncDesktopTiles(root);
                    }
                });
            });
        });

        root.querySelector('#display-opt-chrome-bg')?.addEventListener('click', (e) => {
            e.stopPropagation();
            ChromeBackground.openPicker(e.currentTarget);
        });

        root.querySelector('#display-opt-desktop-bg')?.addEventListener('click', (e) => {
            e.stopPropagation();
            DesktopBackground.openPicker(e.currentTarget);
        });

        root.querySelector('#display-opt-reset')?.addEventListener('click', (e) => {
            e.stopPropagation();
            if (!resetCustomizationToDefaults()) return;
            this.options = readDisplayOptions();
            applyDisplayOptions(this.options);
            this.onChange?.(this.options);
            this.rebuildModal();
        });

        root.querySelector('#display-opt-reset-desktops')?.addEventListener('click', (e) => {
            e.stopPropagation();
            const items = this.getItems?.() || [];
            if (!this.confirmResetDesktopsWithNotes(items)) return;
            DesktopManager.resetDesktopsToDefaults(items);
            this.syncDesktopTiles(root);
        });

        root.querySelector('#display-opt-close')?.addEventListener('click', (e) => {
            e.stopPropagation();
            this.closeModal();
        });
    },

    rebuildModal() {
        const overlay = this.ensureOverlay();
        const body = overlay.querySelector('.display-options-body');
        const scrollTop = body?.scrollTop ?? 0;

        /* The tray is anchored to a tile that this rebuild replaces. */
        DesktopAppearanceMenu.close();
        overlay.innerHTML = this.buildModalHtml();
        this.bindModalInteractions(overlay);
        this.syncModalUi(overlay);

        const newBody = overlay.querySelector('.display-options-body');
        if (newBody) {
            newBody.scrollTop = scrollTop;
        }
    },

    openModal(anchor) {
        const savedAnchor = anchor || this.activeAnchor;
        const target = savedAnchor || this.triggerBtn;
        if (!target && !this.isOpen()) return;

        const wasOpen = this.isOpen();
        if (!wasOpen) {
            this.activeAnchor = savedAnchor || null;
        }

        const overlay = this.ensureOverlay();
        /* A rebuild replaces the tiles the tray is anchored to. */
        DesktopAppearanceMenu.close();
        overlay.innerHTML = this.buildModalHtml();
        this.bindModalInteractions(overlay);
        this.syncModalUi(overlay);

        overlay.classList.remove('is-hidden');
        target?.setAttribute('aria-expanded', 'true');

        if (!this.backdropHandler) {
            this.backdropHandler = (e) => {
                if (e.target !== overlay) return;
                this.closeModal();
            };
            overlay.addEventListener('mousedown', this.backdropHandler);
        }

        if (!this.keyHandler) {
            this.keyHandler = (e) => {
                if (e.key === 'Escape') this.closeModal();
            };
            document.addEventListener('keydown', this.keyHandler);
        }

        if (!wasOpen) {
            overlay.querySelector('#display-opt-close')?.focus();
        }
    },

    toggleModal() {
        this.toggleFrom(this.triggerBtn);
    },

    togglePopover() {
        this.toggleModal();
    },

    toggleFrom(anchor) {
        if (!anchor) return;
        if (this.isOpen() && this.activeAnchor === anchor) {
            this.closeModal();
        } else {
            this.openModal(anchor);
        }
    },

    closePopover() {
        this.closeModal();
    },

    openPopover(anchor) {
        this.openModal(anchor);
    }
};

function escapeHtml(str) {
    if (!str) return '';
    return str.replace(/&/g, '&').replace(/</g, '<').replace(/>/g, '>');
}