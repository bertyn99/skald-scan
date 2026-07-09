# Skald Scan Design System — "Ember Raven"

> **Status**: Source of truth for all visual decisions in the reader app. No component is written without reading this first.

---

## 1. Atmosphere & Identity

A futuristic archive terminal buried in a Norse longhouse. Dark surfaces cut by warm amber light, every edge precision-lased, every overlay a HUD readout. The product feels like a command center for a scanlation archive — dense when you need it, quiet when you don't.

**The signature is the HUD manga card**: each cover sits inside an angular frame — corner brackets, a faint grid texture, a scan-line that sweeps on hover. It reads as a surveillance feed monitoring a story, not a bookstore shelf. That tension between warm manga art and cold operational chrome is the entire identity.

**Ember Raven** names the dual impulse: *Raven* for Odin's messengers (knowledge, memory, the skald's domain), *Ember* for the warm amber glow that cuts through the darkness. The product is a forge for stories — dark, hot, precise.

**Design lineage**: Neo-Norse geometry (runic angularity, straight cuts, no curves) × Futuristic HUD (scan-lines, grid overlays, monospace data readouts, clip-path angular corners). The bar is Linear's operational clarity meeting a Dark Souls inventory screen's atmosphere.

---

## 2. Color

### Palette

All colors are defined as CSS custom properties on `[data-theme]`. Four themes ship: `dark` (default), `light`, `amber`, `contrast`.

#### Core Tokens

| Role | Token | Dark | Light | Amber | Contrast | Usage |
|------|-------|------|-------|-------|----------|-------|
| Surface/base | `--bg` | `#0A0A0B` | `#FAFAF9` | `#1A0F00` | `#000000` | Page background |
| Surface/elevated | `--surface` | `#131316` | `#FFFFFF` | `#241700` | `#0A0A0A` | Cards, panels |
| Surface/raised | `--surface-2` | `#1C1C20` | `#F5F5F4` | `#2D1E00` | `#141414` | Hover surface, inputs |
| Surface/hud | `--hud` | `#0F0F12` | `#F0F0EF` | `#1A1000` | `#050505` | HUD overlay backgrounds |
| Text/primary | `--text` | `#FAFAF9` | `#0A0A0B` | `#FEF3C7` | `#FFFFFF` | Headlines, body |
| Text/secondary | `--text-muted` | `#A1A1AA` | `#52525B` | `#D4A574` | `#CCCCCC` | Captions, metadata |
| Text/dim | `--text-dim` | `#71717A` | `#A1A1AA` | `#8B6F47` | `#999999` | Disabled, timestamps |
| Border/default | `--border` | `#27272A` | `#E4E4E7` | `#3D2A10` | `#333333` | Dividers, card borders |
| Border/hud | `--border-hud` | `rgba(217,119,6,0.3)` | `rgba(217,119,6,0.4)` | `rgba(245,158,11,0.5)` | `rgba(255,200,0,0.5)` | HUD corner brackets |
| Accent/primary | `--accent` | `#D97706` | `#D97706` | `#F59E0B` | `#FFCC00` | CTAs, links, active states |
| Accent/glow | `--glow` | `rgba(217,119,6,0.4)` | `rgba(217,119,6,0.25)` | `rgba(245,158,11,0.5)` | `rgba(255,204,0,0.5)` | Hover glow, focus rings |
| Accent/hot | `--accent-hot` | `#F59E0B` | `#F59E0B` | `#FBBF24` | `#FFDD33` | Hover accent (brighter) |

#### Status Colors

| Role | Token | Value (dark) | Usage |
|------|-------|-------------|-------|
| Status/read | `--status-read` | `#22C55E` | Chapter read indicator |
| Status/reading | `--status-reading` | `#3B82F6` | Currently reading indicator |
| Status/downloaded | `--status-dl` | `#D97706` | Chapter downloaded indicator |
| Status/error | `--status-error` | `#EF4444` | Errors, destructive |
| Status/new | `--status-new` | `#8B5CF6` | New/unread indicator |

### Rules

- **Accent is interactive only.** Amber `--accent` appears on CTAs, active filter pills, focus rings, HUD corner brackets, and progress fills. Never on decorative elements or body text.
- **Surfaces separate by tonal shift, not borders.** `--bg` → `--surface` → `--surface-2` creates depth without heavy outlines. Borders are reserved for HUD framing (`--border-hud`).
- **Status colors carry text labels.** Never communicate status by color alone — every badge has text ("READ", "DL", "READING").
- **No color outside this table.** Extend the table first, then use the token.
- **Contrast**: all text/background pairs meet WCAG AA (4.5:1). The `contrast` theme targets WCAG AAA (7:1).

---

## 3. Typography

### Font Stack

- **Display + Body**: `Chakra Petch` — a geometric Thai-Latin typeface with futuristic angular cuts that match the Neo-Norse identity. Loaded via Google Fonts (`weight: 300,400,500,600,700`).
- **Mono/HUD**: `JetBrains Mono` — for chapter numbers, percentages, timestamps, and all HUD data readouts.
- **Fallback**: `Chakra Petch, system-ui, -apple-system, sans-serif` / `JetBrains Mono, Fira Code, monospace`

### Scale

| Level | Size | Weight | Line Height | Tracking | Font | Usage |
|-------|------|--------|-------------|----------|------|-------|
| Display | 48px / 3rem | 700 | 1.1 | -0.02em | Chakra Petch | Hero title, page title |
| H1 | 36px / 2.25rem | 700 | 1.2 | -0.015em | Chakra Petch | Section headers |
| H2 | 28px / 1.75rem | 600 | 1.3 | -0.01em | Chakra Petch | Subsection headers |
| H3 | 22px / 1.375rem | 600 | 1.4 | 0 | Chakra Petch | Card titles, manga titles |
| Body/lg | 18px / 1.125rem | 400 | 1.6 | 0 | Chakra Petch | Lead paragraphs |
| Body | 16px / 1rem | 400 | 1.6 | 0 | Chakra Petch | Default text |
| Body/sm | 14px / 0.875rem | 400 | 1.5 | 0 | Chakra Petch | Secondary info |
| Caption | 12px / 0.75rem | 500 | 1.4 | 0.02em | Chakra Petch | Labels, metadata |
| Overline | 11px / 0.6875rem | 600 | 1.3 | 0.12em | Chakra Petch | Section labels, uppercase |
| HUD/mono | 13px / 0.8125rem | 500 | 1.4 | 0.05em | JetBrains Mono | Chapter numbers, percentages, data |

### Gradient Text Fill

Display and H1 headings use a gradient fill on the text itself (not a background):

```css
.heading-gradient {
  background: linear-gradient(135deg, var(--text) 0%, var(--accent) 100%);
  -webkit-background-clip: text;
  background-clip: text;
  -webkit-text-fill-color: transparent;
}
```

### Rules

- **Max 2 font families.** Chakra Petch (display + body) + JetBrains Mono (HUD data). No more.
- **Body text never below 14px.** Caption (12px) is for labels and metadata only.
- **Uppercase + tracking on operational labels.** Overline and HUD elements use `text-transform: uppercase; letter-spacing: 0.08em+` for a terminal-readout feel.
- **Angular accent bar.** Section headers are preceded by a 4px × 24px amber bar with a 45-degree cut, not an underline.
- **Headings that wrap to 4+ lines are too large** — use `clamp()`.

---

## 4. Spacing & Layout

### Base Unit

All spacing derives from a base of **4px**.

| Token | Value | Usage |
|-------|-------|-------|
| `--space-1` | 4px | Tight: icon-to-label, badge padding |
| `--space-2` | 8px | Compact: list items, inline groups |
| `--space-3` | 12px | Default: filter pill padding, badge gaps |
| `--space-4` | 16px | Standard: card padding, input height |
| `--space-5` | 20px | Comfortable: section inner spacing |
| `--space-6` | 24px | Generous: card padding (default), grid gaps |
| `--space-8` | 32px | Separated: between card groups |
| `--space-10` | 40px | Sections within a page |
| `--space-12` | 48px | Major section breaks |
| `--space-16` | 64px | Page-level vertical rhythm |
| `--space-20` | 80px | Hero spacing |

### Grid

- **Max content width**: `1280px` (reader app), `1536px` (dashboard admin)
- **Manga card grid**: `grid-template-columns: repeat(auto-fill, minmax(180px, 1fr))` with `gap: var(--space-6)`
- **Continue reading list**: single-column horizontal cards, `gap: var(--space-3)`
- **Chapter list**: single column, `padding: var(--space-3) var(--space-4)` per row
- **Reader pages**: full-bleed image carousel (desktop) / vertical scroll (mobile)

### Breakpoints

| Name | Width | Layout change |
|------|-------|---------------|
| `sm` | 640px | Mobile: single column, vertical reader scroll |
| `md` | 768px | Tablet: 2-3 column grid, horizontal carousel |
| `lg` | 1024px | Desktop: 4-5 column grid, full HUD detail |
| `xl` | 1280px | Wide: 5-6 column grid, sidebar visible |
| `2xl` | 1536px | Max: dashboard only |

### Border Radius

- **Max 4px.** The Neo-Norse identity is angular — no pill shapes, no `rounded-lg`.
- `2px` on inputs, badges, filter pills
- `4px` on cards, panels, modals
- `0px` on buttons (clip-path cuts handle the angular corner)
- HUD corner brackets are 90-degree angles, no radius

### Rules

- **No magic numbers.** Every spacing value maps to a token.
- **clip-path, not border-radius** for angular corners on interactive elements (buttons, pills).
- **Consistent grid gaps.** `--space-6` for card grids, `--space-3` for lists.

---

## 5. Components

### Manga Card

The signature component. Displays a manga cover with HUD overlay.

- **Structure**:
  ```html
  <article class="manga-card">
    <div class="manga-cover">
      <img class="cover-img" src="..." alt="Title" />
      <div class="cover-grid" />          <!-- HUD grid texture -->
      <div class="scan-line" />           <!-- Hover-only scan sweep -->
      <span class="corner bracket-tl" />  <!-- 4 corner brackets -->
      <span class="corner bracket-tr" />
      <span class="corner bracket-bl" />
      <span class="corner bracket-br" />
      <span class="manga-badge badge-ongoing">Ongoing</span>
      <div class="manga-progress-overlay">
        <div class="manga-progress-text">
          <span class="mono">Ch. 162</span>
          <span class="mono">78%</span>
        </div>
        <div class="manga-progress-bar">
          <div class="manga-progress-fill" style="width: 78%" />
        </div>
      </div>
    </div>
    <div class="manga-info">
      <h3 class="manga-title">Vinland Saga</h3>
      <p class="manga-meta">207 ch · 78% read</p>
    </div>
  </article>
  ```
- **Variants**: grid card (default), list card (horizontal, for continue reading)
- **Spacing**: `--space-4` padding on info section, `--space-3` gap between cover and info
- **States**:
  - Default: HUD overlay at low opacity, corner brackets visible
  - Hover: card lifts (`translateY(-4px)`), scan-line sweeps (1.5s), amber glow on brackets
  - Focus-visible: `outline: 2px solid var(--accent); outline-offset: 2px`
  - Active: card scales to `0.98`
  - Empty: placeholder with amber grid pattern and "No cover" text
- **Accessibility**: entire card is a `<a>` or has `role="link"`; alt text on cover image; status badge has `aria-label`
- **Motion**: hover lift `200ms ease-out`, scan-line `1.5s ease-in-out` (hover only, never infinite)

### Button

Angular, clip-path cut corners, inner glow sweep.

- **Variants**:
  - `btn-primary`: amber background, black text, clip-path angular cut on bottom-right
  - `btn-outline`: transparent bg, amber border, amber text, same clip-path
  - `btn-ghost`: no border, no clip-path, text-only with amber glow on hover
  - `btn-lg` / `btn-sm`: size modifiers
- **Structure**:
  ```html
  <button class="btn btn-primary btn-lg">
    <span>Explore System</span>
  </button>
  ```
- **States**:
  - Default: base color
  - Hover: `--accent-hot` background (primary), inner glow sweep (clip-path reveal slides across)
  - Focus-visible: `outline: 2px solid var(--accent); outline-offset: 4px`
  - Active: scale `0.97`, darker bg
  - Disabled: `opacity: 0.5; cursor: not-allowed`
- **Accessibility**: minimum 44px touch target; `aria-disabled` when disabled; keyboard activates with Enter/Space
- **Motion**: glow sweep `300ms ease-out`, active press `100ms`

### Filter Pill

Angular chip for search filtering.

- **Structure**: `<button class="filter-pill active">Action</button>`
- **Variants**: `active` (amber bg + glow), default (transparent + border)
- **States**: default → hover (subtle amber tint) → active (full amber) → focus-visible (outline)
- **Spacing**: `--space-3` horizontal, `--space-2` vertical
- **Motion**: `200ms ease-out` on all state changes

### Status Badge

Color-coded chapter status indicator.

- **Structure**: `<span class="chapter-status-badge status-read">Read</span>`
- **Variants**:
  - `status-read`: green dot + "READ" text
  - `status-reading`: blue dot + "READING" text
  - `status-downloaded`: amber dot + "DL" text
  - `status-new`: purple dot + "NEW" text
- **Shape**: clip-path angular cut on left side (chevron-like), `2px` padding, mono font
- **Accessibility**: always has text label (never color alone), `aria-label` with full status

### Progress Bar

Reading progress with text + fill.

- **Structure**:
  ```html
  <div class="manga-progress-overlay">
    <div class="manga-progress-text">
      <span class="mono">Ch. 162</span>
      <span class="mono">78%</span>
    </div>
    <div class="manga-progress-bar">
      <div class="manga-progress-fill" style="width: 78%" />
    </div>
  </div>
  ```
- **Variants**: bar (default), segments (HUD-style segmented indicator)
- **States**: fill has amber gradient + glow, bar background is `--surface-2`
- **Motion**: width transition `400ms ease-out` when progress updates

### Search Input

Text input with amber focus glow.

- **States**: default (border) → focus (amber border + outer glow) → error (red border)
- **Accessibility**: `aria-label="Search manga"`, visible label or placeholder

### Chapter List Row

Single chapter entry in the detail page list.

- **Structure**:
  ```html
  <div class="chapter-row">
    <span class="chapter-num mono">207</span>
    <span class="chapter-title">Chapter 207</span>
    <span class="chapter-status-badge status-read">Read</span>
    <button class="download-btn-small">Download</button>
  </div>
  ```
- **States**: default → hover (`--surface-2` bg) → active (amber left border)
- **Accessibility**: keyboard navigable, download button has `aria-label`

### Download Bar

Batch chapter download selector.

- **Structure**: selector dropdown (All/Range/Unread) + "Download Selected" button
- **States**: same as button + filter pill patterns

---

## 6. Motion & Interaction

### Timing

| Type | Duration | Easing | Usage |
|------|----------|--------|-------|
| Micro | 100ms | ease-out | Button press, toggle |
| Standard | 200ms | ease-out | Hover states, card lift, filter pill |
| Emphasis | 300ms | ease-in-out | Glow sweep, progress fill, panel transitions |
| Scan | 1500ms | ease-in-out | Scan-line sweep on card hover (hover-triggered only) |
| Reveal | 600ms | cubic-bezier(0.16, 1, 0.3, 1) | Scroll-triggered section reveal |

### Rules

- **Only animate `transform`, `opacity`, `filter`, `clip-path`.** Never animate `width`, `height`, `top`, `left`, `margin`, `padding` — these trigger layout reflow.
- **Every interactive element has hover + active + focus-visible states.** No exceptions.
- **Scan-line is hover-triggered, never infinite.** The old infinite scan animation was rejected — it distracted from the content. Now it sweeps once on hover entry.
- **Scroll-triggered reveals use `IntersectionObserver`**, not scroll listeners.
- **Reduced motion**: respect `prefers-reduced-motion` — disable scan-line, card lifts, and reveal animations. Keep color/state transitions (200ms).
- **No slop animation.** Every animation maps to a real interaction or state change. A hover that changes nothing, motion on a non-interactive element, or decorative micro-animation with no informational purpose is forbidden.

### Key Animations

```css
/* Card hover lift */
.manga-card { transition: transform 200ms ease-out; }
.manga-card:hover { transform: translateY(-4px); }

/* Scan-line sweep (hover only) */
.manga-card .scan-line { opacity: 0; }
.manga-card:hover .scan-line {
  animation: scan-sweep 1.5s ease-in-out;
}
@keyframes scan-sweep {
  0% { transform: translateY(-100%); opacity: 0; }
  20% { opacity: 1; }
  80% { opacity: 1; }
  100% { transform: translateY(400%); opacity: 0; }
}

/* Button glow sweep */
.btn-primary::after {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(90deg, transparent, var(--glow), transparent);
  clip-path: inherit;
  transform: translateX(-100%);
}
.btn-primary:hover::after {
  animation: glow-sweep 300ms ease-out;
}
```

---

## 7. Depth & Surface

### Strategy: Mixed

The design uses **tonal-shift for surface hierarchy** + **borders for HUD framing** + **subtle shadows for elevation**.

### Surface Hierarchy (Tonal Shift)

Surfaces separate by subtle tonal shifts, not borders:
- `--bg` (darkest) → page background
- `--surface` → cards, panels
- `--surface-2` → hover states, inputs
- `--hud` → HUD overlay backgrounds (on covers)

This creates depth you feel more than see — layers of darkness, each slightly raised.

### HUD Framing (Borders)

Borders are reserved for HUD elements:
- Corner brackets: `2px solid var(--border-hud)` at each corner of a manga cover, forming an L-bracket
- Grid texture: `1px` lines at `rgba(255,255,255,0.04)` in a `20px × 20px` grid
- Active states: amber left-border on chapter rows, amber outline on focus

### Elevation (Shadows)

| Level | Value | Usage |
|-------|-------|-------|
| Rest | `none` | Cards at rest — tonal shift only |
| Hover | `0 4px 16px rgba(0,0,0,0.4)` | Card hover, dropdown open |
| Elevated | `0 8px 24px rgba(0,0,0,0.5)` | Modals, popovers |
| Glow | `0 0 16px var(--glow)` | Active accent elements, focus rings |

### clip-path Angular Cuts

The signature angular geometry uses `clip-path` on interactive elements:

```css
/* Button angular cut (bottom-right corner) */
.btn-primary {
  clip-path: polygon(0 0, calc(100% - 12px) 0, 100% 12px, 100% 100%, 0 100%);
}

/* Status badge chevron cut (left side) */
.chapter-status-badge {
  clip-path: polygon(6px 0, 100% 0, 100% 100%, 6px 100%, 0 50%);
}
```

### Rules

- **Tonal shift for depth, borders for HUD identity.** Don't use borders to separate cards — use `--surface` vs `--bg`.
- **Corner brackets are structural, not decorative.** They frame the cover as a surveillance target.
- **Glow is accent, not ambient.** Amber glow appears only on hover, active, and focus — never at rest.
- **Shadows are dark, not amber.** Elevation shadows use `rgba(0,0,0,...)`, not amber-tinted shadows.

---

## Implementation Notes

### Target Stack

- **Framework**: Nuxt 4 (reader app: `apps/reader/`)
- **UI Library**: Nuxt UI v4 (`@nuxt/ui`)
- **CSS**: Tailwind v4 via Nuxt UI
- **Fonts**: Chakra Petch + JetBrains Mono via `@nuxt/fonts` or Google Fonts

### Token Integration

CSS custom properties (`--bg`, `--accent`, etc.) map to Tailwind v4 `@theme` tokens:

```css
/* apps/reader/app/assets/css/main.css */
@theme {
  --color-base: #0A0A0B;
  --color-surface: #131316;
  --color-accent: #D97706;
  --color-text: #FAFAF9;
  --font-display: "Chakra Petch", sans-serif;
  --font-mono: "JetBrains Mono", monospace;
}
```

### Nuxt UI Customization

Override Nuxt UI's default tokens in `app.config.ts`:

```typescript
export default defineAppConfig({
  ui: {
    colors: {
      primary: "amber",
      neutral: "zinc"
    }
  }
})
```

### Migration from Showcase

The showcase (`output/brand-showcase.html`) is the visual contract. Implementation steps:
1. Extract CSS custom properties into `main.css` `@theme` block
2. Build `MangaCard.vue` component first — it's the signature primitive
3. Build `StatusBadge.vue`, `FilterPill.vue`, `ProgressBar.vue` as shared components
4. Apply theme to `app/layouts/default.vue` (header + footer)
5. Page-level: `pages/index.vue` (browse grid), `pages/manga/[id].vue` (detail), `pages/read/[id]/[chapter].vue` (reader)

---

## Validation Checklist

After every component implementation:

- [ ] All colors reference tokens from Section 2. No raw hex outside this file.
- [ ] All font sizes match Section 3 scale. No arbitrary sizes.
- [ ] All spacing values are multiples of `--space-1` (4px). No magic numbers.
- [ ] Interactive elements have all required states (default, hover, active, focus-visible, disabled).
- [ ] Depth treatment matches Section 7 strategy.
- [ ] Component reused 2+ times? Documented in Section 5.
- [ ] Motion follows Section 6 timing. No arbitrary durations.
- [ ] `prefers-reduced-motion` respected.
- [ ] Status indicators have text labels, not color alone.
- [ ] No emojis as icons. SVG icon sets only (Lucide via Nuxt UI).
- [ ] Max 4px border-radius. Angular cuts via clip-path.
- [ ] Visual QA passed at 375 / 768 / 1280px breakpoints.
