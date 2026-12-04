# docs

Reference detail for agents and contributors. `AGENTS.md` is the contract; these files are the
explanation behind it. Nothing here restates the README: `README.md` holds the post-mortems and the
*why it is weird* engineering notes.

| file | read it when |
| --- | --- |
| `architecture.md` | you need the layer model, the naming law, or the event catalogue |
| `surfaces.md` | you are adding or changing anything in the shell: board, sidebar, file cabinet, FAB, desktops, focus, tools |
| `notes.md` | you are touching note content, templates, blocks, or any of the three renderers |
| `managers.md` | you are touching media, categories, links, exports or backups |
| `design-system.md` | **required** before HTML/CSS work — tropes, buttons, overlays, chips, tokens |
| `architecture-map.md` | generated — file ownership, CSS load order, tool registry |
| `code-manifest.json` | generated — every tracked source path |
| `tools-list.json` | generated — the tool registry metadata |

## Generated files

`architecture-map.md`, `code-manifest.json` and `tools-list.json` are written by
`scripts/build-architecture-map.mjs` and `scripts/build-tools-list.mjs`. Do not edit them by hand;
the pre-commit hook rebuilds and stages them.

## Status legend

Every table carries a `status` column:

| status | meaning |
| --- | --- |
| `locked` | load-bearing and cross-cutting. Change it only with an explicit request, and expect to touch several surfaces. |
| `stable` | the contract is settled. Extend it; do not reshape it silently. |
| `in flux` | still being designed. Reshaping is expected — but say what you changed. |

## Checks

`npm run check:docs` validates this folder against the code: documented paths must exist, the
retired Cursor rule files must not be referenced, `status` values must be in the legend, the
generated map must match the module headers, and every newly added `js/` module must carry an
`@module` header or be named in one of these files (the pre-commit hook runs it with `--staged`).
