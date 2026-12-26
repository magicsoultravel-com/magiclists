# Notes

Notes are the product. One schema, several templates, several blocks, three renderers. Read this
before touching anything under `js/note*`, `js/sheet.js`, `js/planner*.js`, or `js/magicFocus/`.

## One schema

`js/noteModel.js` owns the item shape, `normalizeItemForSave` and `createNoteId`. Field ownership and
migration live in `js/noteFieldOwnership.js`. Renderers never invent fields — if a field is not in
the model it does not exist.

| field | values | ownership | painted by |
| --- | --- | --- | --- |
| `cardSurface` | `''` (theme default) · `'none'` (flat) · card material id (`js/themeSurfaces.js`) | shared (live-authoritative, `SHARED_FIELDS`) | `applyItemCardSurface` on board card, modal shell and focus shell; tray in `js/noteQuickActions.js` |

## Templates

`resolveNoteTemplate(item)` in `js/sheet.js` returns exactly one of:

| template | body model | meaning |
| --- | --- | --- |
| `default` | `item.note` (rich text) | plain note; checklist/handwriting/attachments allowed |
| `sheet` | `item.sheet` | grid template, cells + column widths owned by `js/sheet.js` |
| `meeting` | `item.sheet` | sheet with meeting chrome |

## Blocks (magicFocus)

`BLOCKS` in `js/magicFocus/model.js`, in order: `text`, `checklist`, `table`, `chart`, `kanban`,
`wbs`, `media`, `canvas`. `PRESET_META` in the same file holds the pane presets (Halves, Stack,
3 columns, 3 rows, 1 over 2, 2 over 1, Quad).

**Planner views are not blocks.** `js/planner.js` is the schedule-sheet model; its views are
`js/plannerSheetUi.js` (table), `js/plannerChartUi.js`, `js/plannerKanban.js`, `js/plannerWbs.js`,
`js/plannerCalendar.js`, and `js/plannerGantt.js` — **Gantt is a planner view, never a block id.**
Adding a block id without a planner view (or vice versa) is the most common mistake here.

## Three renderers, one model

| renderer | entry | markup |
| --- | --- | --- |
| board card | `js/noteSurface.js` | `js/noteSurfaceHtml.js` (facade over `js/noteSurfaceHtml/*`) |
| modal editor | `js/editor.js` | `js/noteSurfaceEditing.js` + `js/editorModalChrome.js`, same builders |
| focus pane | `js/magicFocus.js` via `js/magicFocus/paneMarkup.js` | planner + attachment renderers load lazily so focus never enters the boot graph |
| canvas layer | `js/noteCanvasRenderer.js` | draws `item.canvas` only |

Rule: **a new visible field must land in every renderer that shows it**, plus
`normalizeItemForSave`. Card and modal share the builders in `js/noteSurfaceHtml/`; the focus pane
does not, so it is the one that silently falls behind.

## Content plumbing

| concern | module |
| --- | --- |
| inline rich text | `js/richText.js` |
| inline text highlights (content + step-text only) | `js/richText.js` (whitelist), `js/noteHighlightPalette.js` (selection palette + range wrap) |
| checklist ops, drag, collapse | `js/noteSurfaceChecklist.js` + `js/noteSurfaceChecklist/` |
| sheet ↔ text conversion | `js/noteBodyConversion.js` |
| attachments UI | `js/noteAttachmentsUi.js` + `js/mediaAttachments.js` |
| paste handling | `js/notePasteContext.js` + `js/mediaPasteCatcher.js` |
| fonts / emoji / scale | `js/noteFont.js`, `js/noteEmojis.js`, `js/noteFontScale.js` |
| quick actions tray | `js/noteQuickActions.js` |

## Inline highlights (v1)

Notes can carry inline text highlights as `<mark data-hl="yellow|green|blue|pink">…</mark>` inside
`item.content` and checklist step text. The sanitizer (`js/richText.js`) is the contract: only the
whitelisted tokens survive; everything else (styles, classes, other tags) is unwrapped. The title
is excluded in v1. The selection palette (`js/noteHighlightPalette.js`) binds to the content and
step-text fields only; applying a change goes through the normal commit funnel (DOM wrap, then
`syncInlineFieldToItem` + `emitItemMutation`), so it is one undo entry and autosaves like typing.
All renderers (board card, modal, focus pane, popout) render the sanitized markup, so highlights
are visible everywhere; plain-text consumers (`stripRichText`) drop them. The palette only appears
for a non-collapsed selection inside the content or step-text field (a collapsed caret never opens
it): one trigger circle above the selection, whose hover/focus/click rolls out a single row of the
four colour dots plus Clear. When a new selection overlaps existing highlights, the overlapped
parts are absorbed into the new single highlight; Clear removes every highlight in the target
field. Placement comes from `positionPopoverAboveRect` in `js/popoverPosition.js`.

## Invariants

- Derived values are computed, never stored: the sheet preview comes from `sheetFirstCellText`, so
  do not persist a copy.
- `item.canvas` is only painted by `js/noteCanvasRenderer.js`.
- Heavy renderers stay lazy inside focus; importing `js/planner*.js` from the card path breaks boot.
- Deleting a note must still leave the board layout, media refs and links consistent — those live
  in `js/layoutStorage.js`, `js/mediaLibrary.js`, `js/linksStore.js`.
