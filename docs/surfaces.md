# Surfaces

The shell is a fixed set of surfaces. Every UI change belongs to exactly one of them — find the row,
then work inside its owner modules and reuse its chrome. New surfaces are a last resort; say so first.

| surface | root | owner modules | chrome to reuse | status |
| --- | --- | --- | --- | --- |
| Notes board | `#app-canvas` → `#canvas-viewport` | `js/ui.js` + `js/ui/`, `js/board/`, `js/dragdrop.js` | card trope (`.mini-card`), board rulers, `js/board/gridEngine.js` geometry | locked |
| Modal editor | `#editor-overlay` | `js/editor.js`, `js/noteSurface.js`, `js/editorModalChrome.js` | `.overlay .modal`, `.collapsable-*` | locked |
| Sidebar shell | `#side-panel` | `js/hamburger.js`, `js/sidebarModules.js`, `js/sidebarPrefs.js` | `#sidebar-*` slots, `.btn--compact` | locked |
| Sidebar detached / undock / popout | `#side-panel` (classes) | `js/sidebarDetach.js`, `js/sidebarUndock.js`, `js/sidebarModulePopout.js` | detach + reattach controls; undocked-module resize via `js/desktopFloatChrome.js` ff-handles | stable |
| File cabinet | `#file-cabinet` (runtime) on `#desktop-surface` | `js/fileCabinet.js` + `js/fileCabinet/` | drawer chrome, category rail, `is-file-cabinet-shut` / `desktop-surface--file-cabinet` | locked |
| FABs | `#fab-create`, `#fab-scribble`, `#fab-focus-exit` | `js/app/viewChrome.js`, `js/quickScribble.js`, `js/magicFocus.js` | `.fab-create`, per-FAB guard flags | locked |
| Desktops / multidesktop | `#desktop-surface`, `#desktop-dock-toggle`, `#desktop-dock-drawer` | `js/desktopManager.js`, `js/desktopAppearance.js`, `js/desktopAppearanceMenu.js`, `js/desktopDockComponent.js`, `js/desktopStack.js`, `js/desktopBackground.js` | dock pill + drawer, `js/desktopFloatChrome.js` | stable |
| Tools desktop | `#tools-desktop` | `js/toolsManager.js`, `js/toolPanelChrome.js`, `js/tools/registry.js` | `.tool-chip`, panel chrome, `.is-dragging` / `.is-desktop-front` | in flux |
| magicFocus | `#magic-focus` | `js/magicFocus.js` + `js/magicFocus/` | split panes, splitters, exit FAB | stable |
| Quick action trays | `#quick-actions-header`, `#quick-actions-zone` | `js/noteQuickActions.js`, `js/mediaQuickActions.js` | one tray, `.quick-act-header-btn` | locked |
| Collapsed header shortcuts | `#tools-header-icons`, `[data-links-quick]` | `js/toolsManager.js`, `js/sidebarLinks.js` | Actions header pattern: visible only while collapsed, excluded from the collapse toggle | stable |

Actions are instant in-place toggles with no panel to operate (view mode, File
Cabinet, drawing, undo/redo, fullscreen, auth). Manager launchers (Categories,
Media Library, Backup & Transfer) left Actions for the Tools module's Managers
group — a manager panel is operated, not toggled. The Tools header keeps four
quick registry tools visible while collapsed (calendar, calculator, map,
Cards), and the Links header keeps up to four device-local pinned links
(`matrix_links_pinned_ids`, configured in the Links manager) visible while
collapsed; empty slots render nothing.
| Manager overlays | `#categories-panel`, `#links-panel`, `#media-library-panel`, `#backup-panel` | `js/categoriesOverlay.js`, `js/linksOverlay.js`, `js/mediaLibraryOverlay.js`, `js/exportImportOverlay.js` | `.overlay .modal`, `.collapsable-*`, float chrome | stable |
| Drawing / magicCanvas | `#drawing-board`, `#drawing-canvas` | `js/drawingBoard.js`, `js/canvasDocument.js`, `js/canvasViewport.js`, `js/drawingToolbarMenu.js` | toolbar chip + panel, `data-drawing-mode` on `#workspace-shell` | stable |
| Boot / loading | `#app-boot`, `#app-boot-bar`, `#app-boot-status` | `js/bootProgress.js` | the inline watchdog in `index.html` | locked |

## Desktop backgrounds

Two layers, one default. The **app-wide** desktop material (`js/themeSurfaces.js`, picker in Display
Options) and the theme's desktop colour (`--desktop-bg`, `js/desktopBackground.js`) paint every
desktop. A **single desktop** may override that from the background button on its own tile in Display
Options: a material, a colour, or a media-library picture. One shared tray
(`js/desktopAppearanceMenu.js`) serves every tile — it is anchored to the tile it edits and re-reads
the record on each open, so a multi-desktop save has one control per desktop, not one global block.
The override lives in `magicnotes_desktops_config.appearances` (`js/desktopManager.js`) and
`js/desktopAppearance.js` is the only writer of the resulting attributes
(`html[data-has-desktop-image]`, `--desktop-image*`, `--desktop-bg`) — precedence is image > colour >
material > app default. A stored picture disables the material rows instead of silently dropping the
stored material. Picture picking reuses the media library in pick mode
(`MediaLibraryOverlay.openPicker`), never a second browser. A stored picture offers four fits —
**Fill** (cover, the default), **Fit** (contain), **Stretch** (`100% 100%`) and **Tile** (auto +
repeat); `DESKTOP_IMAGE_FIT_CSS` in `js/desktopAppearance.js` is the single mapping and
`css/themes.css` only consumes the two variables it paints.

Cross-tab: the appearance rides the desktop config key, so a peer window repaints on the next theme
visual refresh, not instantly — the same rule `desktop:colors_changed` already follows.

## Undocked sidebar modules

Undocking a sidebar module (`js/sidebarUndock.js`) floats its root on the canvas. Modules with a
`resize: { minW, minH }` descriptor in `SIDEBAR_MODULES` (`js/sidebarModules.js`) also get the shared
ff-resize chrome (`js/desktopFloatChrome.js`): the `fill` policy — the box resizes at edges/corners,
content reflows, and the body scrolls internally (`.is-undock-sized` in `css/shell-sidebar.css`).
Currently: quick-actions, weather, tools, links, notes-list, history, stats. The size persists in the
module dock record (`w`/`h` in `js/sidebarPrefs.js`, null = auto) and is clamped to the viewport on
restore. Deliberately not resizable: clock (bespoke `scale` resize via `--sidebar-clock-scale`) and
radio/tv (content lives in popovers). Detached whole-sidebar resize (`js/sidebarDetach.js`) is a
separate system — its width routes through `js/shellResize.js` metrics.

## Workspace modes
`AppState.workspaceMode` is `notes` or `drawing`, persisted as `matrix_workspace_mode` and owned by
`js/app/drawingMode.js`. Switching sets `data-drawing-mode` on `#workspace-shell` and hides the
desktop dock. The file cabinet is a *state of the notes board*, not a third mode: it hooks the
`is-file-cabinet-shut` class on the mount and `desktop-surface--file-cabinet` on the surface.

## Rules

- One surface, one owner. If two surfaces need the same behaviour, it belongs in a shared module
  (`js/ui/`, `js/desktopFloatChrome.js`, `css/overlays.css`), not copy-pasted.
- A new surface needs: a row in this table, an id that exists in `index.html` or is created by its
  owner module, and chrome reused from the list above.
- Layering is DOM depth: `#workspace-shell` > `#workspace-main`/`#app-canvas` > desktop surface >
  viewport > text layer. Overlays live outside the board so they never inherit board transforms.
- Do not rename ids or chrome classes: `js/` and the CSS both select on them, and the map's `owns`
  strings reference them.
