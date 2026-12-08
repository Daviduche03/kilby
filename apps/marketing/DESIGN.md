# Design system

Two anchors, everything else derived from them:

1. **One action color.** `blue-600` (`#2563eb`) is the only primary; its hover/active steps are the
   same hue. Nothing else in the UI competes with it.
2. **Warm canvas.** Content sits on `#f1f1ef`, the same cream as the header. Structure comes from
   spacing, type, and one slate fill; no decorative borders and no gradients.

Buttons are pills (`rounded-button`). Inputs, cards, and panels are gently rounded so the pill is
the one shape that reads as "action".

Tokens live in [`src/styles/index.css`](./src/styles/index.css) as Tailwind theme variables. Use the
semantic names (`bg-primary`, `text-ink-soft`, `border-line`, `rounded-button`); do not reach for the
raw palette outside this file.

## Color

### Brand

| Token       | Value     | Use                                     |
| ----------- | --------- | --------------------------------------- |
| `brand-50`  | `#eff6ff` | Tinted backgrounds, selected rows       |
| `brand-100` | `#dbeafe` | Selection, focus halo                   |
| `brand-200` | `#bfdbfe` | Borders on tinted surfaces              |
| `brand-500` | `#3b82f6` | Illustrations, charts                   |
| `brand-600` | `#2563eb` | **Primary action, links, active state** |
| `brand-700` | `#1d4ed8` | Hover                                   |
| `brand-800` | `#1e40af` | Active/pressed                          |
| `brand-900` | `#1e3a8a` | Text on tinted blue                     |

### Surfaces

| Token            | Value     | Use                                       |
| ---------------- | --------- | ----------------------------------------- |
| `canvas`         | `#ffffff` | Page background, cards, inputs            |
| `surface`        | `#f8fafc` | Section bands, hovered rows, muted blocks |
| `surface-strong` | `#f1f5f9` | Pressed rows, table headers               |
| `line`           | `#e2e8f0` | Default borders and dividers              |
| `line-strong`    | `#cbd5e1` | Input borders, emphasis dividers          |

### Ink

| Token         | Value     | Contrast on white  | Use                              |
| ------------- | --------- | ------------------ | -------------------------------- |
| `ink`         | `#0f172a` | 17.8:1             | Headings, primary copy           |
| `ink-soft`    | `#475569` | 7.5:1              | Body copy                        |
| `ink-muted`   | `#64748b` | 4.8:1              | Captions, metadata, placeholders |
| `ink-inverse` | `#ffffff` | 5.2:1 on `primary` | Text on primary                  |

### Actions and feedback

| Token                                          | Value                             | Use                            |
| ---------------------------------------------- | --------------------------------- | ------------------------------ |
| `primary` / `primary-hover` / `primary-active` | `#2563eb` / `#1d4ed8` / `#1e40af` | Default / hover / pressed      |
| `primary-soft`                                 | `#eff6ff`                         | Badges, callouts, selected nav |
| `success`                                      | `#059669`                         | Success fills, icons           |
| `success-text`                                 | `#047857`                         | Success copy (AA on white)     |
| `warning`                                      | `#d97706`                         | Warning fills, icons           |
| `warning-text`                                 | `#b45309`                         | Warning copy (AA on white)     |
| `danger`                                       | `#dc2626`                         | Destructive fills, errors      |
| `danger-text`                                  | `#b91c1c`                         | Destructive copy               |
| `danger-soft`                                  | `#fef2f2`                         | Error background               |

Rules:

- Never put `ink-muted` on `surface-strong` for anything smaller than 14px.
- No decorative borders or gradients. If two areas need separation, use white against `surface`.
- Use `-text` variants for colored copy. The base steps are for fills, icons, and borders.
- Borders use `line`; `line-strong` is reserved for interactive boundaries (inputs, toggles).

## Shape

| Token           | Value    | Use                              |
| --------------- | -------- | -------------------------------- |
| `radius-button` | `9999px` | Every button, chip, and pill tab |
| `radius-input`  | `8px`    | Inputs, selects, small controls  |
| `radius-card`   | `12px`   | Cards, media, list groups        |
| `radius-panel`  | `16px`   | Dialogs, sheets, large surfaces  |

The pillar rule: if it is clickable and submits, it is a pill. If it holds content, it is a rounded
rectangle. Never mix.

## Type

General Sans (variable 200–700, self-hosted), with the system sans stack as fallback. Sizes in `rem`, line heights in parentheses.

| Role    | Size                  | Weight | Tracking            |
| ------- | --------------------- | ------ | ------------------- |
| Display | 3rem / 48px (1.05)    | 600    | `-0.02em`           |
| H1      | 2.25rem / 36px (1.15) | 600    | `-0.02em`           |
| H2      | 1.5rem / 24px (1.3)   | 600    | `-0.01em`           |
| H3      | 1.125rem / 18px (1.4) | 600    | normal              |
| Body    | 1rem / 16px (1.6)     | 400    | normal              |
| Small   | 0.875rem / 14px (1.5) | 400    | normal              |
| Caption | 0.75rem / 12px (1.4)  | 500    | `0.04em`, uppercase |

The hero scales down to `44px` on phones, `60px` at `sm`, and `64px` at `lg`.

Use `font-mono` only for code, IDs, and numeric tables.

## Spacing and layout

4px base. The only steps in normal use: `1, 2, 3, 4, 6, 8, 12, 16, 24` (`4px` to `96px`).

- Header: `64px` tall, sticky, `canvas` background, no border. Nav links `14px/400` in `#323232`
  on a `32px` row; the action button is the shared `Button` (`40px`/`12px`, icon optional); the brand is a
  `22px` mark plus `16px/500` wordmark.
- Page gutter: `20px` mobile, `24px` desktop.
- Page frame: `72rem` (`max-w-6xl`) for the header and hero section.
- Measure: `48rem` for headlines, `36rem` for hero subcopy.
- Header height: `64px`.
- Section rhythm: `64px` between blocks, `96px` for hero-to-content.
- Stack spacing inside a form: `16px`; label-to-input `8px`.

## Components

Class recipes; components wrap these when they exist.

**Button, primary**

```
inline-flex h-10 items-center gap-2 rounded-button bg-primary px-5 text-sm font-semibold text-white
hover:bg-primary-hover active:bg-primary-active disabled:opacity-50
```

Flat by design: no shadow, no bevel, no lift. Hover and press change the fill only.

**Button, hero action**

```
class="btn-action"   // charcoal, 40px, 12px radius
class="btn-glass"    // its secondary sibling
```

`Button` in `src/components/ui/button.tsx` is the shared primary action: 40px height, 12px radius,
14px/500 label, `.btn-action` surface (white top gradient, inset ring, soft shadow) in `primary`
blue, hovering to `primary-hover`. Pass `icon` for a leading 16px icon; omit it for a label-only
button. It renders a router `Link`, an anchor, or a `<button>` depending on the props. The glass
sibling (`btn-glass`) keeps the same geometry on a cream fill.

**Button, secondary**

```
inline-flex h-10 items-center gap-2 rounded-button bg-surface px-5 text-sm font-medium text-ink
hover:bg-surface-strong active:bg-surface-strong disabled:opacity-50
```

**Button, ghost**

```
inline-flex h-10 items-center gap-2 rounded-button px-5 text-sm font-medium text-ink-soft
hover:bg-surface hover:text-ink
```

**Button, destructive**

```
inline-flex h-10 items-center gap-2 rounded-button bg-danger px-5 text-sm font-medium text-white
hover:bg-danger-text disabled:opacity-50
```

**Input**

```
h-10 w-full rounded-input bg-surface px-3 text-sm text-ink placeholder:text-ink-muted
```

**Card**

```
rounded-card bg-surface p-6
```

**Hero background shader**

`GlassBackground` in `src/components/glass-background.tsx` uses the `shaders/react` WebGPU
components: a `Swirl` (lavender ambient), `ChromaFlow` (cursor chroma), and `FlutedGlass` (the
diagonal glass streaks). It is lazily imported so the 1.3 MB runtime stays out of the first bundle;
the cream shows until it loads, and it stays transparent on GPUs that cannot run it. Palette: brand-100/300
for the ambient swirl, `#2563eb` plus its 400/700/800 steps for ChromaFlow.

**Footer**

Canvas (`#f1f1ef`) with ink copy and a `line` top border, matching the rest of the page. Brand and tagline left; two link columns right
(`11px` tracked labels, `14px` links at 60% white). A decorative `Kilby` wordmark is stamped: brand-300 fill, dark upper edge and a white lower edge (a reversed button bevel), above a `line` hairline.

**Final CTA**

A rounded 32px card on the canvas, filled with the hero's `GlassBackground` (isolated stacking
context), a white rim, and no drop shadow. Copy is left-aligned in ink; the platform list sits
in a frosted white panel. The Download button is the primary variant.

**Download card**

Light-blue (`brand-50`) tiles with a white glass edge, a mono format chip (`.dmg`, `.exe`), and a
blue "Get the build" link. Requirements and the unsigned-beta note sit in a white glass strip below.

**Code window**

`The board is code` section: a white glass editor card with a three-dot title bar, a mono filename
(`agent-light.kilby`), an uppercase `TSX` tag, and a hand-tokenised snippet (blue tags, brand-700
attributes, success-text strings, ink-muted comments). It pairs with the rendered sheet in a glass
frame.

**Provider tile**

```
flex items-center gap-2.5 rounded-[14px] border border-white/85 bg-white/65
px-4 py-4 text-[15px] font-medium backdrop-blur-sm
```

A blue 6px dot leads the name. Tiles sit in a 3×2 grid.

**FAQ row**

Native `<details>` rows on hairline dividers: `15px/500` question, `14px/24` answer in
`ink-soft`, and a plus icon that rotates 45° when open. No outer border. The answer animates open over
220ms (`::details-content` height, 4px lift, fade); reduced-motion users get no motion.

**Bento card**

A light-blue (`brand-100`) tile holding a screenshot in the glass frame, with the title and
description on the canvas below it:

```
rounded-panel bg-brand-100 p-3
```

The screenshot inside uses the glass frame at a smaller scale (`rounded-[18px]`, `p-1.5`,
`border-white/80`) and a fixed `h-72` so every tile in a row aligns.

**Glass frame**

The hero's product shot. 28px outer radius, 8px frosted padding, a 1px `white/80` border, white
inset highlights, a hairline outer ring, and a 20px inner radius with its own ring around the
screen:

```
rounded-[28px] border border-white/80 bg-white/45 p-2 backdrop-blur-md ring-1 ring-black/[0.06]
shadow-[inset_0_1px_0_#fff,inset_0_0_0_1px_rgba(255,255,255,0.65),0_18px_50px_-18px_rgba(26,26,26,0.35)]
```

**Badge**

```
inline-flex items-center rounded-button bg-primary-soft px-2.5 py-0.5 text-xs font-medium text-brand-700
```

Size the primary and secondary buttons `h-10` (default), `h-8` (small), `h-12` (large). Padding is
`px-5` default, `px-3` small, `px-6` large.

## States

| State    | Treatment                                                                |
| -------- | ------------------------------------------------------------------------ |
| Hover    | One step darker (`primary-hover`, `surface` on neutral controls)         |
| Active   | Two steps darker (`primary-active`, `surface-strong`)                    |
| Focus    | 2px `primary` outline, 2px offset (global `:focus-visible`)              |
| Disabled | 50% opacity, no hover change, cursor not allowed                         |
| Loading  | Keep the label, swap the leading icon for a spinner; do not change width |
| Selected | `primary-soft` background, `brand-700` text, no border change            |

## Do not

- Add a second accent hue. Status colors are the only exception.
- Use blue for large background sections; tint with `primary-soft` at most.
- Use `rounded-md` on buttons, or `rounded-full` on cards.
- Use a colored border to indicate focus; the outline does it.
- Ship dark mode until it is designed as a separate palette (this system is light-only).
