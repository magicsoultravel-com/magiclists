import { applyAppTheme, AppTheme, CUSTOM_THEME_TOKENS_KEY } from './appTheme.js';
import { DisplayOptions } from './displayOptions.js';
import { DesktopBackground } from './desktopBackground.js';
import { DesktopManager } from './desktopManager.js';
import { ChromeBackground } from './chromeBackground.js';
import { ClockStyle } from './clockStyle.js';
import { DesktopZoom } from './desktopZoom.js';
import { NoteFontScale } from './noteFontScale.js';
import { applyTileSmallFootprint } from './tileFootprint.js';
import { initGridMetrics } from './gridDensity.js';
import { DEFAULT_SIDEBAR_MODULES } from './sidebarModulePrefs.js';

const CUSTOMIZATION_KEYS = [
    'matrix_desktop_bg',
    'matrix_chrome_bg',
    'matrix_clock_style',
    'matrix_clock_hidden',
    'matrix_editor_zoom',
    'matrix_note_font',
    'matrix_note_font_scale',
    'matrix_display_options',
    /* Desktop / note / cabinet surface materials */
    'matrix_theme_surfaces',
    'matrix_tile_small_footprint',
    'matrix_grid_fineness',
    'matrix_grid_fineness_migrated',
    'matrix_board_padding',
    /* Floating (detached) sidebar state + geometry */
    'matrix_sidebar_detached',
    /* Desktop dock pin state */
    'magicnotes_desktops_config',
    /* Consolidated theme tokens key */
    CUSTOM_THEME_TOKENS_KEY
];

const DISPLAY_DEFAULTS = {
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
    undockedModuleOpacity: 1,
    desktopDockOpacity: 1,
    popoutMode: 'pip',
    fileCabinetBg: 'smooth',
    transitionsMode: 'smooth',
    backgroundAnimations: true,
    plannerTodayLine: { color: '#e11d48', style: 'dashed', thickness: 1.25 },
    plannerKanbanFlavour: 'release',
    sidebarModules: { ...DEFAULT_SIDEBAR_MODULES }
};

export function resetCustomizationToDefaults() {
    if (!window.confirm('Reset all appearance settings to defaults? Your notes, layouts, and saved views are not affected.')) {
        return false;
    }

    CUSTOMIZATION_KEYS.forEach((key) => {
        try {
            localStorage.removeItem(key);
        } catch {
            /* ignore */
        }
    });

    applyAppTheme('dark');
    AppTheme.currentId = 'dark';

    DesktopBackground.applyStored();
    ChromeBackground.applyStored();
    /* The desktop config key is gone, but the manager still holds its copy in
       memory — clear the per-desktop overrides. That dispatches
       desktop:appearance_changed, which is what repaints the canvas
       (js/desktopAppearance.js) with the default theme + surfaces restored above. */
    DesktopManager.resetAppearances({ persist: false });

    DisplayOptions.setOptions({ ...DISPLAY_DEFAULTS });

    ClockStyle.applyStyle('digital', { silent: true, manual: true });
    ClockStyle.applyHidden(false, { silent: true });

    DesktopZoom.setScale(1);
    NoteFontScale.setScale(1);
    initGridMetrics();
    applyTileSmallFootprint();

    window.dispatchEvent(new CustomEvent('customization:reset'));
    return true;
}
