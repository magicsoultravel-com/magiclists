# Managers

A manager is the app's phrase for "a domain the user can open and operate". Every manager has the
same three parts, and no manager gets a fourth shape.

| part | file | responsibility |
| --- | --- | --- |
| store / model | `<domain>.js` (+ `<domain>Model.js` for pure logic) | data, persistence, one `<domain>:changed` event |
| panel | `<domain>Overlay.js` | the floating manager UI, `.overlay .modal` + `.collapsable-*` |
| chrome | `<domain>Chrome.js` / `js/desktopFloatChrome.js` | drag, clamp, collapse, float |

| manager | store | panel | persistence | status |
| --- | --- | --- | --- | --- |
| media library | `js/mediaLibrary.js`, `js/mediaMetadata.js`, `js/mediaTransform.js` | `js/mediaLibraryOverlay.js`, staging via `js/mediaStagingDialog.js` | IndexedDB blobs via `js/storage/indexedDbMediaStore.js` | stable |
| categories | `js/categories.js` (`DEFAULT_CATEGORIES`) | `js/categoriesOverlay.js` | on items + settings keys, via `js/api.js` | locked |
| links library | `js/linksModel.js` + `js/linksStore.js` | `js/linksOverlay.js`, sidebar `js/sidebarLinks.js` | `localStorage` owned by `js/linksStore.js`; up to 4 device-local collapsed-header pins (`matrix_links_pinned_ids`); device-local muted-monochrome collapsed quick icons (`matrix_links_quick_mono`) | stable |
| backup & transfer | `js/backup.js`, `js/checkpointBundle.js` | `js/exportImportOverlay.js`, parts in `js/checkpointPartsUi.js` | files on disk | stable |
| cloud backup | `js/cloudBackup.js` + `js/cloud/` providers | inside `js/exportImportOverlay.js` | MEGA / local folder | in flux |
| scheduled backups | `js/scheduledBackup.js` | inside `js/exportImportOverlay.js` | timer + auto-export | stable |

## Contract

- **The store owns its storage.** No other module reads or writes its keys. Cross-manager needs go
  through the store's exported functions or an event.
- **One panel per manager.** Panels share `.overlay .modal` and `js/desktopFloatChrome.js`; a panel
  that needs a backdrop is an overlay, a panel that floats free is a float.
- **Events, not imports.** `links:changed`, `media:library_changed`, `category:*`,
  `desktop:changed` are the published seams. Declare them in the module header.
- **Backup participation is mandatory for persisted data.** A new store must add its stream to
  `js/backup.js` so export/import and cloud checkpoints stay complete.
- **Sidebar presence is optional** but goes through `js/sidebarModules.js` (undock, re-dock, popout).
  Manager launchers live in the Tools module's Managers group (`js/toolsManager.js`), not in
  Actions — Actions are panel-less toggles. Media/Backup launchers render only while logged in.
- **No manager owns board layout.** Layout is `js/layoutStorage.js` + `js/board/`; managers only
  ask the board to reveal something with `editor:reveal_on_board`.
