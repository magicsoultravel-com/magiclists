# AGENTS.md — magiclists

This file guides automated agents and contributors editing this repository. It is the contract;
`docs/` holds the reference detail. Keep it short.

## Project type

- **Static ES-module app** for GitHub Pages. No build step, no package manager at runtime, no backend.
- Vanilla JS + CSS only. Do not introduce frameworks, bundlers, or server-side code.
- Entry points are `index.html` and `popout.html`; they carry an inline `importmap` and a content
  hash (`?v=`) on every module and stylesheet. Never hand-edit those hashes.
- Boot contract: `#app-boot` overlay + the inline watchdog. `js/bootProgress.js` sets
  `window.__magicnotesBooted`; a broken module graph sets `window.__magicnotesBootFailed`.
- Local preview: `python3 -m http.server 8000`, then open `http://localhost:8000`.

## Commands

| command | what it does |
| --- | --- |
| `npm run verify` | `check:assets` + `check:modules` + `check:docs` + `npm test`. Run before finishing. |
| `npm run assets:stamp` | rewrite the `?v=` hashes. Required after touching anything in `js/` or `css/`. |
| `npm run check:docs` | validate this file and `docs/` against the code. |
| `npm run hooks:install` | install the pre-commit guard (needed once per clone). |

## Architecture (read before structural changes)

- Read `docs/architecture.md` for the layer model, the naming law and the event catalogue.
- Read `docs/architecture-map.md` — **generated** file ownership: CSS load order, every module's
  `owns`/`related`/`events`, and the tool registry. Search it instead of grepping the whole tree.
- Cross-module talk goes through `CustomEvent` on `document`, not direct imports of unrelated
  domains. Existing channels: `item:selected_for_edit`, `item:mutation_requested`,
  `board:visibility_changed`, `desktop:changed`, `tools:desktop_bounds_changed`,
  `category:*`, `links:changed`, `calendar:add_note`.
- Per-desktop backgrounds: `js/desktopManager.js` stores the override, `js/desktopAppearance.js` is
  the only writer of `html[data-has-desktop-image]` / `--desktop-image*` / the desktop `--desktop-bg`
  override, `js/desktopAppearanceMenu.js` is the per-tile tray in Display Options (one shared popover
  behind every desktop's background button). Picking a picture goes
  through `MediaLibraryOverlay.openPicker`.

## Design (required for all UI work)

Read `docs/design-system.md` before changing HTML, CSS, or JS that affects the UI.

Cross-site principles:
- Minimal, lightweight, smooth, modern. Dark default, multi-theme support.
- **Minimise new CSS classes — reuse the existing tropes.** If no trope fits, say so and ask.
- Elements share the same tropes across surfaces: one tray, one overlay shell, one button scale.
- UX first: sensible layout, large tap targets, no layout shift on hover/reveal.

## Notes (required before touching note rendering)

Read `docs/notes.md`. One note schema, three renderers (board card, modal editor, focus pane).
A new note field must land in the model **and** every renderer that shows it.

## Managers

Read `docs/managers.md`. A manager is `<domain>.js` (model/store) + `<domain>Overlay.js` (panel) +
shared chrome. Do not invent a fourth shape.

## Conventions

- Every new module starts with a header: `/** @module {"owns":"…","related":[…],"events":[…]} */`.
  CSS files use `@css`, tool files use `@tool` + `@tool-icon`. A module without a header is
  invisible to the generated map, and the pre-commit run of `check:docs --staged` rejects a newly
  added module that has neither a header nor a mention in these docs.
- Style: match the existing files — 2-space indent, single quotes, semicolons, 100 columns
  (`js/`, `css/`) and 4-space indent in `scripts/`.
- Prefer small, targeted edits. Preserve existing class/ID names and event names.
- Never hand-edit generated files: `docs/architecture-map.md`, `docs/code-manifest.json`,
  `docs/tools-list.json`, `js/tools/registry.js`, the `?v=` stamps.
- Update `docs/` in the same commit as the code change it describes; `npm run check:docs` enforces
  that documented paths still exist.

## Adding a note block

1. Add the id to `BLOCKS` in `js/magicFocus/model.js`.
2. Body renderer: `js/magicFocus/paneMarkup.js`.
3. Card preview: `js/noteSurfaceHtml.js` (canvas layers: `js/noteCanvasRenderer.js`).
4. Model/normalisation: `js/noteModel.js` + `js/noteFieldOwnership.js`.
5. Table row in `docs/notes.md`.

## Adding a tool

1. Create `js/tools/<id>.js` with `@tool {…}` and `@tool-icon …` headers.
2. `node scripts/build-tools-list.mjs` → regenerates `js/tools/registry.js`, `docs/tools-list.json`.
3. Add `css/tool-<id>.css` and link it in `index.html` last, then `npm run assets:stamp`.

## Adding a manager

1. `<domain>.js` for model/store, `<domain>Overlay.js` for the panel, reuse `.overlay .modal`
   plus `js/desktopFloatChrome.js`.
2. Emit a `domain:changed`-style event; never reach into another manager's store.
3. Add a row to `docs/managers.md`.

## Local verification checklist

- `npm run verify` — all four stages green.
- Open `index.html` over `http.server`; console must be clean.
- Spot-check the surfaces you touched: board (grid + freeform), file cabinet (open/closed/empty),
  FAB create + scribble, desktop switch + pin, modal editor save, focus enter/exit.
