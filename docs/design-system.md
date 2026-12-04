# Design system

**Read before writing HTML, CSS, or UI JavaScript.** The goal is one visual language across every
surface and across the sibling sites. When in doubt, copy an existing trope instead of inventing one.

## Cross-site principles

- Minimal and lightweight: no icon fonts, no UI libraries, no CSS frameworks. Inline SVG + CSS.
- Dark by default, but every surface must survive all themes.
- Smooth, modern motion: short transitions, no bounce, no layout shift on hover/reveal.
- Large tap targets, readable at small sizes, `:focus-visible` respected everywhere.
- **Minimise new CSS classes.** Reuse a trope from the tables below. If nothing fits, stop and ask.

## Tokens

Everything visual starts from `:root` in `css/base.css`. Do not hardcode colours, radii, or grid
metrics — add a token next to its siblings instead.

| group | tokens |
| --- | --- |
| surfaces | `--bg-primary`, `--bg-surface`, `--bg-card` |
| ink | `--text-main`, `--text-muted` |
| lines | `--border-color` |
| identity | `--accent` |
| notes | `--note-font-scale` |
| grid / tiles | `--tile-*`, `--grid-cell-s`, `--grid-gap`, `--grid-stride-x/y`, `--placement-stride-*`, `--board-area-inset*` |
| scrollbars | `--scrollbar-size`, `--scrollbar-thumb`, `--scrollbar-thumb-hover` |

Themes layer two attributes on `<html>`: `data-app-theme` (palette, `css/themes.css`) and
`data-theme-skin` (surface skins, applied by `js/themeSkins.js`). A new theme means a new
`html[data-app-theme="…"]` block that redefines the surface/ink tokens only — never a second sheet.

## Buttons

One scale, `css/shell-core.css`.

| class | use |
| --- | --- |
| `.btn` | base: tinted fill, `.active` state, `:disabled` dimming |
| `.btn--compact` | dense rows: sidebar, editor toolbar, tray |
| `.btn--icon` | square icon-only button (always paired with `aria-label` + `title`) |
| `.btn--accent` / `.btn--danger` / `.btn--operator` | intent |
| `.btn--grow` / `.btn--flex-1` / `.btn--block` | layout inside a row |

Rules: never restyle a `.btn` with a one-off class; add a modifier. Toggle buttons carry
`aria-pressed`. Icon-only buttons carry both `aria-label` and `title`.

## Overlays and panels

All managers share one shell from `css/overlays.css`: `.overlay` (backdrop) → `.modal` (card) →
`.collapsable-header` / `.collapsable-toggle` for collapsible sections. Overlays are mounted outside
the board so they never inherit board transforms, and they are positioned/clamped by
`js/desktopFloatChrome.js` + `js/popoverPosition.js`.

Do not build a second dialog shape. If a panel needs to float without a backdrop, it is a panel —
not an overlay — and it belongs to `js/desktopFloatChrome.js`.

## Cards, chips, FABs

| trope | class | notes |
| --- | --- | --- |
| note / item card | `.mini-card` (`css/cards.css`) | shared by board cards and list previews |
| floating tool chip | `.tool-chip` (`css/tools.css`) | states: `.is-dragging`, `.is-desktop-front`, `.is-hidden` |
| FAB | `.fab-create` (`css/shell-core.css`) | one per corner, never stacked |
| quick action | `.quick-act-header-btn` | shared tray on board + modal + media |
| collapse to chip | chip action hidden inside the popout window | |

Utility states: `.is-hidden` (display guard, always preferred over inline styles),
`.is-file-cabinet-shut`, `.desktop-surface--file-cabinet`, `[data-drawing-mode]` on `#workspace-shell`.

## Per-tool CSS

Each tool owns exactly one sheet, `css/tool-<id>.css`, linked in `index.html` after `css/tools.css`
and never imported by another tool. Shared tool layout lives in `css/tools.css`; a tool that needs a
shared widget extends that file instead of duplicating rules.

## Motion

`css/ui-transitions.css` holds the shared transitions. Animate `transform`/`opacity` only; respect
`prefers-reduced-motion`; no transition longer than the shared token values.

## Accessibility

- Interactive elements are `<button>`/`<a>`, never a clickable `<div>`.
- `aria-label` + `title` on icon-only controls, `aria-pressed` on toggles, `aria-live` on
  `#tools-desktop` and status text.
- Keep focus rings visible inside modals; trap nothing that blocks the FABs.
