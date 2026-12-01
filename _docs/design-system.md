# Design system

Direction from the brainstorm: **premium investigation workspace** — dark navy surfaces, restrained cyan accents, crisp type, dense but readable data. Not a generic SaaS landing page: no big gradients, no glassmorphism, no decorative AI imagery.

## References

| Reference | What we take |
|---|---|
| Linear | Dense lists, keyboard-friendly, quiet status pills, sidebar navigation |
| Maltego / i2 Analyst's Notebook | Entity graph: typed nodes, labelled directed edges, a detail panel |
| GitHub Security advisories | Severity shown as **text + colour**, never colour alone |
| Stripe Radar | Risk explanation as a list of triggered rules with their weight |

## Themes

Dark is the default; light is a full theme, not an inversion. The user picks Light / Dark / System in the account
menu (or `T`); the choice is stored in `localStorage` (`retrace_theme`) and applied before first paint by a small
script in `index.html`. Density (Comfortable / Compact) changes row and panel padding only. Every colour in CSS goes
through tokens, and tints use `color-mix()` on the token, so both themes stay consistent. The printable report is
always light.

| Token | Dark | Light |
|---|---|---|
| `--bg` / `--surface` / `--surface-2` | `#0b1220` / `#111a2e` / `#17223a` | `#f5f7fb` / `#ffffff` / `#f2f5fa` |
| `--text` / `--text-2` / `--muted` | `#e6edf7` / `#9aa8c2` / `#6b7a93` | `#0f172a` / `#475569` / `#64748b` |
| `--accent` | `#22d3ee` | `#0891b2` |
| `--low` / `--medium` / `--high` | `#34d399` / `#fbbf24` / `#f87171` | `#059669` / `#b45309` / `#dc2626` |

## Tokens (`frontend/src/styles.css`)

- Background `#0b1220`, surface `#111a2e`, surface-2 `#17223a`, border `#24324f`.
- Text `#e6edf7`, secondary `#9aa8c2`, muted `#64748b`.
- Accent cyan `#22d3ee`; links and focus rings use it.
- Risk: low `#34d399`, medium `#fbbf24`, high `#f87171` — always with the word (Низкий / Средний / Высокий).
- Verification: confirmed green, unverified grey, disputed amber.
- Font: Inter 400–700; monospace (JetBrains Mono) for identifiers, URLs, card numbers.
- Radius 10px, spacing scale 4 / 8 / 12 / 16 / 24 / 32.

## Components

App shell (top bar + side nav on desktop, bottom nav on phones), case card, status pill, risk badge, evidence row, entity chip with type icon, graph canvas with detail panel, rule list, report sheet (printable, light), forms, dialogs for destructive actions, toasts.

### Added components

Command palette, shortcuts dialog, confirm dialog (`lib/confirm.tsx`), account menu with theme/density, chips with
counts, search box with `/` hint, skeleton rows, avatar, copy button, highlight, risk meter and gauge, progress
checklist, suggestion chips ("found in text"), graph toolbar and legend, toasts with an action (Undo / Open).

### Keyboard

`Ctrl/⌘ K` palette · `?` shortcuts · `/` search · `N` new case · `G C` cases · `G A` admin · `T` theme ·
`1…6` case tabs · `←/→/Home/End` on tabs · `Ctrl/⌘ Enter` save a form · `Esc` close a form or dialog.
Single-key shortcuts never fire while typing in a field.

## States every screen must have

Loading (skeleton or spinner), empty (what to do next), error with Retry, confirmation before delete, disabled busy buttons.

## Wording

- Confirmed facts, unverified observations and system assessments are visually distinct.
- The risk panel always ends with: «Это индикатор риска, а не доказательство мошенничества».
- Demo data shows a «Демо-данные» badge.
