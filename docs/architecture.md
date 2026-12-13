# Architecture

Read this before moving code between modules. For a file-by-file index use the generated
`docs/architecture-map.md` — do not duplicate it here.

## Layers

| # | layer | lives in | rule |
| --- | --- | --- | --- |
| 1 | shell | `index.html`, `popout.html`, `css/*.css` | markup skeleton, inline `importmap`, `?v=` stamps, boot overlay `#app-boot`. The `<link>` order in `index.html` **is** the cascade: `base.css` → `shell-*.css` → `ui-transitions.css` → feature sheets → `themes.css` → `tools.css` + `tool-<id>.css` → panel sheets last. Append new sheets at the end, never in the middle. |
| 2 | application | `js/app.js` + `js/app/` (`state.js`, `services.js`, `listeners.js`, `viewChrome.js`, `drawingMode.js`) | `app.js` is the facade: init order, mode switches, delegation. `AppState` is the shared state seam; `services` builds the singletons; `listeners` binds DOM events. |
| 3 | surfaces | `js/ui.js` + `js/ui/`, `js/board/`, `js/fileCabinet.js` + `js/fileCabinet/`, `js/hamburger.js`, `js/toolsManager.js`, `js/desktopManager.js`, `js/magicFocus.js` + `js/magicFocus/`, `js/drawingBoard.js` | each surface has **one facade** and private split modules. Nothing imports the split modules except its facade. |
| 4 | domains | notes (`js/noteModel.js`, `js/noteSurface*.js`, `js/sheet.js`, `js/planner*.js`), media (`js/mediaLibrary*.js`, `js/media*/`), links (`js/linksModel.js`, `js/linksStore.js`, `js/linksOverlay.js`), categories, backups/exports, canvas | store + UI pairs; they announce changes with events, they do not reach into other domains. |
| 5 | persistence | `js/api.js` (items, `matrix_database`), `js/layoutStorage.js`, `js/storage/indexedDbStore.js`, `indexedDbCanvasStore.js`, `indexedDbMediaStore.js`, `js/sync.js` | the only layer that touches storage. Cross-tab sync is a `BroadcastChannel` in `js/sync.js`. |

## Naming law

| pattern | meaning |
| --- | --- |
| `<domain>.js` | facade or model for a domain. The public surface. |
| `<domain>/` | private split modules owned by that facade (`js/ui/`, `js/board/`, `js/fileCabinet/`, `js/magicFocus/`, `js/noteSurfaceChecklist/`). |
| `<domain>Overlay.js` | floating manager panel (`.overlay .modal`). |
| `<domain>Manager.js` | lifecycle owner for a set of surfaces (`desktopManager`, `toolsManager`, `mediaLibrary`). |
| `<domain>Ui.js` / `<domain>Html.js` | rendering helpers, never state. |
| `<domain>Chrome.js` | CSS class toggles for one surface, never business logic. |

## Event bus

`document.dispatchEvent(new CustomEvent(name, { detail }))`. Add an event only when a second
domain genuinely needs to react; otherwise call the facade. Declare used events in the module
header's `events` array so they show up in the map. The high-traffic channels:

| event | emitter | listeners |
| --- | --- | --- |
| `item:selected_for_edit` | board / quick actions | `js/editor.js`, `js/magicFocus.js` |
| `item:mutation_requested` | note surfaces | `js/app.js` → `js/api.js` |
| `board:visibility_changed` | mode switches, overlays | `js/ui.js`, `js/hamburger.js` |
| `desktop:changed`, `desktop:zoom_changed`, `desktop:count_changed`, `desktop:appearance_changed` | `js/desktopManager.js` | board, dock, layout storage, `js/desktopAppearance.js` (repaints the canvas) |
| `tools:desktop_bounds_changed`, `tools:request_close` | `js/toolsManager.js` | panels, sidebar |
| `sidebar:width_changed`, `sidebar:modules_changed` | sidebar modules | `js/ui.js`, `js/shellResize.js` |
| `category:*` | `js/categories.js` | board, sidebar, file cabinet |
| `links:changed`, `links:previews_changed`, `links:quick_mono_changed` | `js/linksStore.js` | `js/linksOverlay.js`, sidebar |
| `calendar:add_note`, `calendar:items_changed` | tool `calendar` | `js/app.js` → note creation |

## Invariants

- Module graph stays acyclic at the domain level; a cycle means the split is wrong.
- `js/ui.js`, `js/fileCabinet.js`, `js/app.js` are facades — re-export and delegate, keep them thin.
- Nothing writes `localStorage` outside layer 5, and every key is namespaced (`matrix_*`).
- A new module without an `@module` header is invisible to `docs/architecture-map.md` and fails
  `npm run check:docs`.
