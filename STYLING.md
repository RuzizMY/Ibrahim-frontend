# STYLING.md — Ibrahim × Tempo × Lucent

How to move Ibrahim's UI onto a blend of two reference dashboards:

| Reference | URL | What we take from it |
|---|---|---|
| **Tempo** (task manager) | https://tempo-tasks.reui.io/home | The **shell**: a dark zinc sidebar that stays dark in both themes, a 50px header, a joined KPI strip, a 1.5fr / 1fr two-column body, and a floating detail sheet |
| **Lucent** (DevOps console) | https://lucent-devops.reui.io/ | The **content**: Frame "trays" (a grey tray holding white panels), the data grid, compact badges, line tabs, a `max-w-7xl` container query layout, avatar groups and the `⌘K` search |

The values below come from the two sites' built CSS (`/assets/styles-*.css`) and their rendered markup or JS bundles, pulled on 2026-10-28. They are measured, not guessed. If either site changes, re-pull it the same way (see [§11](#11-re-pulling-the-references)).

> **Licence.** Both sites are ReUI templates built on shadcn/ui. This doc copies the *design language*: token values, sizes and class recipes. Do not paste their source files, illustrations or brand assets into this repo without checking the ReUI licence for that template.

---

## 0. TL;DR: what changes

| Concern | Ibrahim today | Target (blend) |
|---|---|---|
| Palette | Indigo-tinted dark (`#0B0D11` / `#12131C`) and a blue canvas in light mode | **Neutral grayscale** (shadcn "neutral", chroma 0) in both themes |
| Brand colour | Indigo `#6E7BE0` (dark), blue `#1D4ED8` (light) | **Blue-600/500** as the single accent: CTA, active nav marker, focus ring |
| Font | Geist (CLAUDE.md still says Figtree; that line is stale) | **Inter** (both references use it) + JetBrains Mono for code |
| Radius | `--radius: 0.75rem` | `--radius: 0.625rem` (10px) |
| Depth | Surface steps, no shadows | Surface steps **plus `shadow-xs`** on panels inside a Frame |
| Sidebar | 60px icon rail + 240px tree, transparent on the canvas | **250px dark zinc-900 sidebar** (Tempo) that collapses to a 48px icon rail |
| Header | `h-11`, transparent | **`h-[50px]`**, `bg-background`, sticky, breadcrumb · ⌘K · avatars |
| Content frame | `.app-frame` floats as a card on the canvas | Flush `bg-background` main, content in `max-w-7xl @container` |
| Grouping | `Frame` = window chrome with three dots | `Frame` = **Lucent tray**: `bg-muted/50` border shell holding white `FramePanel`s |
| Status | ok · info · warn · error · deploy | Unchanged names; hues re-stepped to ReUI's emerald · sky · amber · red · violet |

These rules stay: **colour means state only**, no UPPERCASE + letter-spacing labels, `tabular-nums` on every number, and `font-mono` only for real code.

### Implementation status (2026-10-28)

All eight rollout steps (§8) are in. `tsc` and `npm run build` pass. Where the code departs from the spec below:

| Spec | What shipped | Why |
|---|---|---|
| §3.1 sidebar | **Tempo's composition, piece for piece** (`Sidebar.tsx` + `sidebar-parts.tsx`): logo + bell header · ⌘K search field and dialog · "Platform" nav whose groups expand into hairline sub-menus · "Needs attention" (Tempo's Saved Views) with four live counts in the success / info / warning / destructive badge tones · Ibrahim's connection and API-collection trees as two more collapsible groups · the ingest-quota card pinned to the bottom (Tempo's Usage Limit) · the workspace + account switcher in the footer · the two-bar collapse handle on the edge. One tree animates from 250px to 48px through `data-state`, and the choice is remembered in `localStorage` | Every Tempo block is backed by real data: counts come from alerts, cases, incidents and nodes, the card from `/telemetry/usage`, and the bell from firing alerts. The list routes carry no total, so a count past one page reads `99+`. On the icon rail a group opens as a flyout, because a hidden sub-menu cannot be reached there |
| §3.2 header: ⌘K search, avatar group, Invite | A 50px sticky header with a **breadcrumb** (`navCrumbs()`), kill-switch, network, assistant and launcher. ⌘K, the workspace picker, theme and account moved into the sidebar, as in Tempo | No avatar group or Invite: there is no member presence to show |
| §5.1 crumbs leave the Frame | `Frame` keeps `crumbs`: the last one is the semibold title and earlier ones are muted context | Over 50 call sites pass crumbs, and they still say something useful |
| §5.2 KPI value `text-lg` | `text-xl` | `KpiTile` also serves as a hero number on detail pages, where `text-lg` read too small |
| §3.3 `max-w-7xl` wrapper | Applied to the root of **60** pages whose wrapper was the standard `p-3 sm:p-4 space-y-*` | Full-bleed pages (`flex h-full …`) and pages behind a `<Suspense>` boundary kept their own layout |

---

## 1. Tokens: `app/globals.css`

Both references use **stock shadcn neutral** (chroma 0) plus ReUI's three extra tones (`--success`, `--info`, `--warning`). The values below keep Ibrahim's token *names*, so no component has to change a class name. Only the values move.

### 1.1 Light (`:root`)

```css
:root {
  --radius: 0.625rem;

  /* surfaces — white page, white cards, grey trays */
  --background: oklch(1 0 0);            /* #FFFFFF */
  --foreground: oklch(0.145 0 0);        /* #0A0A0A */
  --card: oklch(1 0 0);
  --card-foreground: oklch(0.145 0 0);
  --popover: oklch(1 0 0);
  --popover-foreground: oklch(0.145 0 0);
  --muted: oklch(0.97 0 0);              /* #F5F5F5 — Frame tray is muted/50 */
  --muted-foreground: oklch(0.556 0 0);  /* #737373 — 4.7:1 on white */
  --secondary: oklch(0.97 0 0);
  --secondary-foreground: oklch(0.205 0 0);
  --accent: oklch(0.97 0 0);             /* hover surface, not brand */
  --accent-foreground: oklch(0.205 0 0);
  --border: oklch(0.922 0 0);            /* #E5E5E5 */
  --input: oklch(0.922 0 0);
  --ring: oklch(0.708 0 0);

  /* primary button = near-black (both refs). Brand lives in --brand. */
  --primary: oklch(0.205 0 0);
  --primary-foreground: oklch(0.985 0 0);
  --destructive: oklch(0.577 0.245 27.325);

  /* Ibrahim extras, re-stepped onto neutral */
  --elev-2: oklch(0.97 0 0);             /* nested panel, table head */
  --elev-3: oklch(0.94 0 0);             /* hover row, active chip, track */
  --border-strong: oklch(0.87 0 0);
  --fg-subtle: oklch(0.556 0 0);
  --grid-line: rgb(0 0 0 / 0.04);
  --chrome: oklch(1 0 0);

  /* the one accent */
  --brand: oklch(0.546 0.245 262.881);   /* blue-600 */
  --brand-foreground: oklch(0.985 0 0);

  /* status inks — -700 steps so 11px chip text passes AA on its own 10% tint */
  --ok: oklch(0.508 0.118 165.612);      /* emerald-700 */
  --info: oklch(0.5 0.134 242.749);      /* sky-700 */
  --warn: oklch(0.555 0.163 48.998);     /* amber-700 */
  --error: oklch(0.505 0.213 27.518);    /* red-700 */
  --deploy: oklch(0.491 0.27 292.581);   /* violet-700 */

  /* sidebar: Tempo keeps it dark in light mode too (see §1.3) */
}
```

### 1.2 Dark (`.dark`)

```css
.dark {
  --background: oklch(0.145 0 0);        /* #0A0A0A */
  --foreground: oklch(0.985 0 0);
  --card: oklch(0.205 0 0);              /* #171717 */
  --card-foreground: oklch(0.985 0 0);
  --popover: oklch(0.205 0 0);
  --popover-foreground: oklch(0.985 0 0);
  --muted: oklch(0.269 0 0);             /* #262626 */
  --muted-foreground: oklch(0.708 0 0);
  --secondary: oklch(0.269 0 0);
  --secondary-foreground: oklch(0.985 0 0);
  --accent: oklch(0.269 0 0);
  --accent-foreground: oklch(0.985 0 0);
  --border: oklch(1 0 0 / 0.1);
  --input: oklch(1 0 0 / 0.15);
  --ring: oklch(0.556 0 0);

  /* white primary — already Ibrahim's dark-mode rule, now it is the token */
  --primary: oklch(0.922 0 0);
  --primary-foreground: oklch(0.205 0 0);
  --destructive: oklch(0.704 0.191 22.216);

  --elev-2: oklch(0.235 0 0);
  --elev-3: oklch(0.269 0 0);
  --border-strong: oklch(1 0 0 / 0.16);
  --fg-subtle: oklch(0.6 0 0);
  --grid-line: rgb(255 255 255 / 0.04);
  --chrome: oklch(0.145 0 0);

  --brand: oklch(0.623 0.214 259.815);   /* blue-500 */
  --brand-foreground: oklch(0.985 0 0);

  --ok: oklch(0.765 0.177 163.223);      /* emerald-400 */
  --info: oklch(0.746 0.16 232.661);     /* sky-400 */
  --warn: oklch(0.828 0.189 84.429);     /* amber-400 */
  --error: oklch(0.704 0.191 22.216);    /* red-400 */
  --deploy: oklch(0.702 0.183 293.541);  /* violet-400 */
}
```

Add `--color-brand: var(--brand);` and `--color-brand-foreground: var(--brand-foreground);` to `@theme inline` so `bg-brand` and `text-brand` exist.

**Keep** the `--chart-1..8` categorical palette and `--method-*` verb colours. Both are validated as a set (CVD order, AA on white). The references draw charts in grayscale `--chart-1..5`; that works for a template and fails for an ops tool that overlays eight series.

### 1.3 Chrome tokens (sidebar + topbar, both themes)

The sidebar and the topbar are **one chrome**: the same deep warm charcoal, `#1F1E1D`, in light and dark mode. The page is a panel set into it (§3.3). Charcoal replaced the deep navy (`#03061B`) on 2026-12-14 — the navy was hard on the eyes; the palette follows Claude's dark mode. There are no `zinc-*` classes inside the rail.

```css
/* :root only — the chrome does not follow the theme, so .dark does not override these */
--sidebar: #1f1e1d;                    /* chrome surface */
--sidebar-foreground: #f5f4ef;
--sidebar-border: oklch(1 0 0 / 0.08);
--sidebar-accent: #2f2e2c;             /* hover / active row, search field */
--sidebar-accent-foreground: #f5f4ef;
--sidebar-primary: #ecebe6;
--sidebar-primary-foreground: #1f1e1d;
--sidebar-ring: #8a877f;
```

Raised surfaces in the chrome are the same warm grey stepped lighter. Muted text there is `#b0ada4`.

`.app-rail` (sidebar) and `.app-chrome` (topbar) share one rule in `globals.css` that re-points the generic tokens (`--background`, `--foreground`, `--accent`, `--muted-foreground`, `--border`, `--border-strong`, the status inks …) onto this palette. Anything rendered inside either reads ordinary classes (`bg-accent`, `text-muted-foreground`, `border-border-strong`) and comes out right in both themes. Never hardcode a grey there. Menus and flyouts portal out and keep the page theme.

| | Chrome | Page (`main`) |
|---|---|---|
| Light | `#1F1E1D` | `#F5F4EF` (warm paper) |
| Dark | `#1F1E1D` | `#262624` — one step lighter, plus the hairline and the rounded corner |

**Dark mode is warm charcoal all the way down** (since 2026-12-14; supersedes the navy of 2026-12-10 and the neutral values in §1.2). Three soft steps (option B): chrome `#1f1e1d` → page and Frame trays `#262624` → cards `#2b2b29`. A card groups by its tone, so borders stay faint (7% white); popovers and hover step up from there. Text is off-white, not pure white, to keep contrast comfortable.

| Token | Value |
|---|---|
| chrome (`--sidebar`) | `#1f1e1d` |
| `--background` | `#262624` |
| `--card` | `#2b2b29` |
| `--popover` | `#30302e` |
| `--elev-2` | `#313130` |
| `--muted` · `--accent` · `--secondary` | `#353533` |
| `--elev-3` | `#3a3a37` |
| `--foreground` | `#ecebe6` |
| `--muted-foreground` | `#a8a59c` |
| `--fg-subtle` | `#8f8c84` |

Borders are white at 7% / 16%, status inks, the blue brand and chart colours are unchanged. Light mode (since 2026-12-14) is warm paper rather than pure white, for the same reason: page `#f5f4ef`, cards `#faf9f6`, popovers `#fbfaf7`, muted/accent `#ecebe5`, elev-2 `#f0efe9`, elev-3 `#e8e6df`, borders `#e2e0d8` / `#d3d0c6`, text `#2b2a27`, muted text `#67645d` (≈ 4.9:1 on muted surfaces). Chrome stays charcoal.

### 1.4 Delete when migrating

- `.app-canvas` blue field (`#1C63F1`) and the dark radial glow.
- `:root:not(.dark) .app-rail { … }`: the white-on-blue re-pointing. The rail now sits on `--sidebar` in both themes, so use the sidebar tokens.
- `.dark [data-slot="button"].bg-primary:not(.cta)` overrides: `--primary` is white in dark mode by token now. Re-point `.cta` to `bg-brand text-brand-foreground`.
- `.app-frame` floating card (see §3.3).

---

## 2. Typography

| | Value | Source |
|---|---|---|
| Family | **Inter** (variable, `wght 100..900`) | Both: `--font-sans: "Inter", "Inter Fallback"` |
| Mono | JetBrains Mono, unchanged | Ibrahim. Both refs fall back to system mono |
| Weights in use | 400 · 500 · 600 · 700 | Both |

```ts
// app/layout.tsx
import { Inter, JetBrains_Mono } from "next/font/google";
const sans = Inter({ subsets: ["latin"], variable: "--font-ui-sans" });
```

The variable name `--font-ui-sans` stays, so `globals.css` needs no change for the font.

### Type scale (exact classes from the references)

| Role | Classes | Seen in |
|---|---|---|
| Page title | `text-lg leading-tight font-semibold tracking-tight` | compact — laptop / iPad first |
| Section / card title | `text-base font-semibold` | Lucent `h3` |
| Frame panel title | `text-sm font-semibold` | Lucent `frame-panel-title` |
| Body / table cell | `text-sm` | both |
| Label / meta | `text-xs text-muted-foreground` | both |
| KPI value (strip) | `text-lg font-semibold tabular-nums` | Tempo |
| KPI value (hero) | `text-2xl font-bold tabular-nums` | Lucent |
| Micro axis/legend | `text-[10px] leading-none text-muted-foreground tabular-nums` | Lucent |
| Sidebar group label | `text-xs font-medium text-sidebar-foreground/70` | both |
| Sidebar item | `text-sm` (h-8) · `text-xs` (h-7 sub-item) | Lucent |
| ID / code chip | `font-mono text-xs` inside `Badge variant="secondary"` | Tempo |

Tempo uses one `uppercase tracking-wide` micro-label. **Do not copy it.** Ibrahim's no-caps rule stands.

Drop `.rail-label` (13px), `.rail-section` (11.5px) and `.rail-tag`. The sidebar uses the scale above.

---

## 3. App shell

```
┌──────────────┬──────────────────────────────────────────────────────────┐
│ ▣ Ibrahim    │ [AB] acme ⌄ / billing-api ⌄        ⟳  🔔  ◉  ▦            │ ← 50px, chrome: scope switchers
│              ╭──────────────────────────────────────────────────────────┤
│ Workspace    │  Page title                                 [actions]    │
│ ▸ Overview   │  One muted sentence.                                     │
│   Apps       │  ┌KPI─┬KPI─┬KPI─┬KPI─┐  (Tempo joined strip)             │
│   Infra      │  └────┴────┴────┴────┘                                   │
│              │  ┌Frame tray ─────────┐ ┌Frame tray ───┐                 │
│ Services     │  │ ┌panel──────────┐ │ │ ┌panel─────┐ │                 │
│ ● api   ok   │  │ └───────────────┘ │ │ └──────────┘ │                 │
│              │  └───────────────────┘ └──────────────┘                 │
│  ⚙   ☀   ⎋  │                                                          │
└──────────────┴──────────────────────────────────────────────────────────┘
 180px chrome     main: bg-background, hairline top + left, rounded top-left
```

The sidebar and the topbar are one L-shaped chrome. The page sits in its corner as a panel.

### 3.1 Sidebar (`components/layout/Sidebar.tsx`)

| Part | Classes / value |
|---|---|
| Width | `SIDEBAR_WIDTH` 180px; collapsed `SIDEBAR_RAIL_WIDTH` 48px (both in `sidebar-parts.tsx` — the rail, the edge handle and nothing else hardcode them) |
| Container | `fixed inset-y-0 h-svh w-(--sidebar-width) border-r border-sidebar-border bg-sidebar text-sidebar-foreground` |
| Header / footer | `flex flex-col gap-2 p-2` (footer `pb-3`) |
| Group label | `flex h-8 items-center rounded-md px-2 text-xs font-medium text-sidebar-foreground/70` |
| Item | `flex h-8 w-full items-center gap-2 rounded-md p-2 text-sm [&_svg]:size-4 hover:bg-sidebar-accent` |
| Item, active | `data-active:bg-sidebar-accent data-active:font-medium` plus a 2px `bg-brand` bar at the left edge (Ibrahim's marker, kept) |
| Sub-item | `h-7 text-xs` |
| Collapsed item | `size-8! p-2!`, label hidden, tooltip on hover |
| Service status rows | `StatusDot` + name + `text-xs text-sidebar-foreground/70` state, as in Lucent's "Services" list |
| Footer | `SidebarAccountBar`: Settings · light/dark · Sign out as three plain icons, one click each, no menu. A row when open, a stack on the rail. The workspace switcher is NOT here — it is top-left of the topbar (§3.2) |

**Ibrahim-specific:** the two-level nav (60px rail plus a 240px tree of ES indices, SQL tables and API routes) folds into **one** 250px sidebar with collapsible groups. The connection trees become `SidebarGroup`s with `Collapsible`. Collapsing to icon mode replaces the old 60px rail, and the flyouts (`.rail-flyout`) become tooltips plus a `DropdownMenu` on the group icon.

### 3.2 Header (`components/layout/Topbar.tsx`)

```tsx
<header className="app-chrome app-type z-20 flex h-[50px] shrink-0 items-center justify-between gap-2 px-3 sm:px-4.5">
  <MobileMenuButton />                   {/* md:hidden */}
  <WorkspaceSwitcher />                  {/* [AB] acme ⌄ — workspaces + Manage workspace */}
  {entity && <> / <entity.nav.Crumb id={entity.id} /> </>}   {/* billing-api ⌄ — switch to a sibling */}
  <div className="flex flex-1 items-center justify-end gap-2">
    <KillSwitchIndicator /> <NetworkStatus /> <Refresh /> <Assistant /> <AppLauncher />
  </div>
</header>
```

- Same surface and tokens as the sidebar (`.app-chrome`), no border of its own. The page's top hairline is the divider.
- **The left is scope, not a path.** `workspace ⌄` always; on an object's pages `/ name ⌄` beside it, where the menu lists that object's siblings (other apps, nodes, clusters, zones) and a link to the full list. A switch lands on the sibling's overview. The crumb comes from the object's `EntityNavDescriptor.Crumb` (shared `EntityCrumb` in `EntityNav.tsx`), and its list query runs only while the menu is open.
- **No page breadcrumb.** The sidebar marks where you are and the page `h1` names it. See CLAUDE.md → "Say where you are once".
- It is not `sticky`: it sits outside the scrolling `main`, so it never moves.

### 3.3 Main area

```tsx
<div className="flex h-screen w-full overflow-hidden bg-sidebar">     {/* the chrome shows through the corner */}
  <Sidebar />
  <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
    <Topbar />
    <main className="flex min-h-0 flex-1 flex-col overflow-y-auto border-t border-border bg-background md:rounded-tl-xl md:border-l">
      {children}
    </main>
  </div>
</div>
```

- `main` is the only surface on `bg-background`. Its top-left corner is rounded (`rounded-tl-xl`) where the two bars meet; below `md` there is no sidebar, so no corner and no left hairline.
- Pages are full width: `@container w-full space-y-5 p-3 sm:p-4`. No `max-w-*` on a page root (forms included). Full-bleed tools use `flex h-full flex-col overflow-hidden`.

### 3.4 Page header

Use `PageHeader` from `components/ops` — never a hand-written `<h1>`. The title is `text-lg`: screen
space on a laptop or iPad goes to the content, not the heading.

```tsx
<PageHeader
  title="My Apps"
  description="Everything you run — source, builds, environments and deployments in one place."
  empty={!isLoading && apps.length === 0}
  actions={<Button size="sm" className="cta">New Application</Button>}
/>
```

**The subtitle is for a reader with nothing on the page yet.** It is drawn under the title only when
`empty` is true (the main data has LOADED and is empty). Otherwise — data present, still loading, a
detail page, an editor — it moves into an ⓘ tooltip (`InfoTip`) beside the title. A subtitle that
is dynamic DATA (a trace's service and duration, a run's status) is not an explanation: keep it
visible as `children`.

---

## 4. Layout grids

| Pattern | Classes | From |
|---|---|---|
| Dashboard row of three | `grid min-w-0 items-stretch gap-5 @5xl:grid-cols-3` | Lucent |
| Main + aside | `grid min-w-0 gap-4.5 lg:grid-cols-[minmax(0,1.5fr)_minmax(300px,1fr)]` | Tempo |
| KPI strip | `grid items-stretch sm:grid-cols-2 lg:grid-cols-4` (cells divided, see §5.2) | Tempo |
| Sub-stats in a panel | `grid gap-3 sm:grid-cols-3` | Tempo |
| Donut + legend | `grid gap-5 md:grid-cols-[8.25rem_minmax(0,1fr)] md:items-center` | Lucent |
| Label/value list | `grid grid-cols-[6.5rem_1fr] items-center gap-3 px-4 py-2.5 text-sm` | Tempo sheet |
| Row with trailing meta | `grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 py-2.5` | Lucent |

Use **container queries** (`@container` on the page wrapper, `@5xl:` on grids) rather than viewport breakpoints. Ibrahim's right panel and a collapsed sidebar change the content width without changing the viewport.

---

## 5. Components

### 5.1 Frame, the Lucent tray (`components/ops/frame.tsx`)

The core content unit in Lucent: a **grey tray** with a hairline border, holding one or more **white panels** that each carry `shadow-xs`. It replaces Ibrahim's three-dot window chrome.

```tsx
// Frame — the tray
<div data-slot="frame"
  className="relative flex flex-col gap-0 rounded-xl border border-border bg-muted/50 bg-clip-padding p-0
             [--frame-panel-radius:var(--radius-xl)]">
  {/* optional header sitting ON the tray, not in a panel */}
  <header data-slot="frame-panel-header"
    className="flex shrink-0 items-center justify-between gap-3 px-4 py-1.5">
    <h3 data-slot="frame-panel-title" className="text-sm font-semibold">Deploy frequency</h3>
    {/* right: Tabs (segmented) / Select h-7 / ghost Button h-6 */}
  </header>

  {/* FramePanel — the white card inside */}
  <div data-slot="frame-panel"
    className="relative -mx-px -mb-px overflow-hidden rounded-xl border border-border bg-card bg-clip-padding p-4 shadow-xs
               dark:bg-clip-border">
    …
  </div>
</div>
```

Rules:
- Panels sit at `-mx-px` so their border overlaps the tray's border, which reads as one object.
- Stacked panels in one tray: `mt-1` between them (`data-spacing="default"`), `mt-0.5` (sm) or `mt-2` (lg).
- Panel padding: `p-4` default, `p-3.5` compact KPI, `p-5` hero chart.
- Crumbs move out of the Frame and into the header breadcrumb (§3.2). `Frame` keeps `right` as the header's right slot.
- `Panel` (nested, `bg-elev-2`) becomes `FramePanel`. `Widget` becomes a `Frame` with one panel.
- `surface-highlight` is dropped in light mode. In dark mode the panel's `before:shadow-white/5` inset does the same job.

#### Titled cards use the tray too

A card with a title gets the same treatment as Tempo's "Completion Pace" card. The header sits on the grey tray: a semibold title, a muted description under it (`gap-px`), and a legend or actions on the right. The content is a white panel inset into the tray. Its sides and bottom merge with the tray's edge, so only its top edge and rounded corners show.

```tsx
<Panel
  title="Completion pace"
  description="Tasks completed vs target"
  meta={<LegendDots items={[
    { label: "Completed", color: "var(--chart-1)" },
    { label: "In progress", color: "var(--chart-5)" },
    { label: "Target", color: "var(--muted-foreground)" },
  ]} />}
>
  …
</Panel>
```

- `Panel`, `Widget`, `Frame`, `PanelHeader` and `LedgerCard` all take `description`, `empty` and `detail`. `description` explains the section: it sits in an ⓘ tooltip beside the title and is drawn under it only when `empty` (data loaded, nothing in it). `detail` is data about the section (count, window, source) and is always drawn. A `Panel` or `Widget` **without** a title stays a plain card.
- shadcn `Card` gets the same look from `globals.css` whenever a `CardHeader` is directly followed by `CardContent`. The tray and panel surfaces are unlayered rules. The paddings sit in `@layer components`, so a `p-0` or `pt-0` at the call site still wins.

### 5.2 KPI strip, Tempo (`components/ops/kpi.tsx`)

Four metrics as one joined card, not four floating cards:

```tsx
<div className="grid items-stretch overflow-hidden rounded-xl border border-border bg-card shadow-xs
                sm:grid-cols-2 lg:grid-cols-4
                [&>*]:border-border max-lg:[&>*:nth-child(-n+2)]:border-b sm:[&>*:nth-child(odd)]:border-r lg:[&>*]:border-r lg:[&>*:last-child]:border-r-0">
  <div className="flex min-w-0 flex-col gap-1.5 p-4">
    <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
      <Rocket className="size-3.5 shrink-0" /> Pipeline runs
    </div>
    <div className="flex items-baseline gap-1.5">
      <span className="text-lg font-semibold tabular-nums">925</span>
      <span className="text-xs font-medium text-ok">+5.2%</span>
    </div>
    {/* optional: Progress h-1.5, or a 32px sparkline */}
  </div>
  …
</div>
```

- Delta: `text-xs font-medium text-ok` (good) / `text-error` (bad). The **direction of good** decides the tone, not the sign of the number.
- A KPI with a hero number (Lucent "Runbook coverage 70%") uses `text-2xl font-bold` inside a `FramePanel` with `p-3.5`.

### 5.3 Badge / StatusPill (`components/ops/status.tsx`)

ReUI badge, measured from Lucent:

```
base:   inline-flex h-5 min-w-5 items-center justify-center gap-1 rounded-sm border px-1.25 py-0.5
        text-xs font-medium whitespace-nowrap [&_svg]:size-3
outline: border-border bg-transparent dark:bg-input/32
tone:    border-{tone}/15 bg-{tone}/10 text-{tone}  dark:border-{tone}/25 dark:bg-{tone}/15
```

```tsx
<StatusPill status="ok">healthy</StatusPill>
// → border-ok/15 bg-ok/10 text-ok dark:border-ok/25 dark:bg-ok/15 h-5 rounded-sm px-1.25 text-xs
```

- Radius changes from `rounded-full` to **`rounded-sm`** (4px). This is the most visible "ReUI" tell.
- In a list, the fixed-width rule stays (`w-[74px] justify-center`).
- Counts in chips (`All 12 · Live 4`): outline badge plus `tabular-nums`.

### 5.4 Status dot and legend

```tsx
<span className="size-2 rounded-full bg-ok" />                       {/* StatusDot */}
<span className="size-2.5 shrink-0 rounded-full bg-(--swatch)" />    {/* chart legend swatch */}
<div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">…</div>
```

### 5.5 Tabs

Two variants, both from Lucent:

| Use | List | Trigger |
|---|---|---|
| **Segmented** (time range, Public/Internal/mTLS) | `h-8 rounded-lg bg-muted p-[3px]` | `rounded-md px-1.5 text-sm font-medium text-foreground/60 data-active:bg-background data-active:text-foreground data-active:shadow-sm dark:data-active:bg-input/30 dark:data-active:border-input` |
| **Line** (page sections) | `h-10 gap-5 bg-transparent p-0` | `px-0 text-sm` with active underline `after:h-0.5 after:bg-foreground after:-bottom-[2px]` |

Remove the `.dark [data-slot="tabs-list"][data-variant="default"]` "filter chip" override. The segmented style above replaces it.

**Active tab (both variants):** a solid `--brand` segment with `--brand-foreground` text, applied in
`globals.css` by `data-slot` so `components/ui/tabs.tsx` stays untouched; the line variant's underline is
off, the fill says it. This is the one deliberate exception to "one blue CTA per screen". **Tabs carry
text only — never an icon** in a `TabsTrigger`; a count or a `StatusPill` after the label is fine.

### 5.6 Data grid / table

Lucent's data grid, measured:

```
thead:  sticky top-0 z-15 bg-background/90 backdrop-blur-xs
th:     h-8 px-2 text-left align-middle font-medium text-foreground       (first: ps-4, last: pe-4)
td:     px-2 py-1.5 align-middle                                          (first: ps-4, last: pe-4)
tr:     hover:bg-muted/40 data-[state=selected]:bg-muted/50 [&:not(:last-child)>td]:border-b
footer: "Rows per page" Select h-7 w-16 + numbered pagination, inside the same FramePanel
```

- Header text becomes **`text-foreground font-medium`** at `text-sm`. This replaces Ibrahim's 11px `fg-subtle` heads.
- Hover changes from `bg-elev-3` to **`bg-muted/40`**.
- The table lives **inside a FramePanel with `p-0`**. The tray header carries the title, filter chips and actions.
- Cell kinds: owner = `Avatar size-6` + name; readiness = number + `Progress h-1.5`; enabled = `Switch size=sm`; time = `text-xs text-muted-foreground tabular-nums`.

Update the `[data-slot="table-*"]` rules in `globals.css` to these, for both themes, not dark only.

### 5.7 Buttons

| Variant | Classes (delta from shadcn) |
|---|---|
| Default | `h-8 rounded-lg px-2.5 text-sm font-medium`, near-black (light) / white (dark) by token |
| Outline | `border-border bg-background hover:bg-muted dark:bg-input/30` |
| Ghost (toolbar) | `h-6 rounded-md px-2 font-normal text-secondary-foreground/80 hover:bg-secondary hover:text-foreground` |
| Icon | `size-8 p-0 text-muted-foreground hover:bg-muted` |
| Link-ish row title | `h-auto p-0 text-sm font-medium text-foreground hover:underline underline-offset-4` |
| **CTA** (one per screen) | `className="cta"` → `bg-brand text-brand-foreground hover:bg-brand/90` |
| Press | `active:not-aria-[haspopup]:translate-y-px` (both refs) |

### 5.8 Inputs, Select, Switch, Checkbox

```
Select trigger: h-8 (sm: h-7) rounded-lg border-input bg-background py-2 pr-2 pl-2.5 text-sm dark:bg-input/30 dark:hover:bg-input/50
Input:          same box as Select
Switch:         h-[18.4px] w-[32px] (sm: h-[14px] w-[24px]) data-checked:bg-primary data-unchecked:bg-input
Checkbox:       size-4 rounded-[4px] border-input data-checked:bg-primary
Focus:          focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50
```

### 5.9 Progress

```tsx
<span className="block h-1.5 min-w-12 flex-1 overflow-hidden rounded-full bg-muted">
  <span className="block h-full rounded-full bg-ok" style={{ width: "70%" }} />
</span>
```

The track changes from `bg-elev-3` to **`bg-muted`**. The fill uses a status tone or `bg-primary`, never a decorative colour.

### 5.10 Avatars

```
Avatar:       size-8 (sm: size-6, lg: size-10) rounded-full, after:border after:border-border (mix-blend-darken / dark: lighten)
Fallback:     text-[10px] initials on bg-muted
AvatarGroup:  flex -space-x-2 *:data-[slot=avatar]:ring-2 *:data-[slot=avatar]:ring-background
```

### 5.11 Icon tile / list media

```
IconTile (round, brand): size-8 rounded-full bg-primary text-primary-foreground [&_svg]:size-4
ItemMedia (lifted):      size-9 rounded-lg border-2 border-background bg-muted shadow-[0_1px_3px_0_rgba(0,0,0,0.14)] dark:border
```

Use for list rows such as deployments awaiting approval and certificate alerts: media, then title `text-sm font-medium`, then meta `text-xs text-muted-foreground`, then a trailing action.

### 5.12 Kbd

`inline-flex h-5 min-w-5 items-center justify-center rounded-sm bg-muted px-1 font-sans text-xs font-medium text-muted-foreground`

### 5.13 Detail sheet, Tempo's floating drawer

Ibrahim's right panel (`setRightPanel`) changes from a docked `w-80` column to a floating sheet:

```
inset-y-4 right-4 left-auto flex h-[calc(100svh-2rem)] w-[min(29rem,calc(100vw-2rem))] flex-col
overflow-hidden rounded-xl border bg-popover shadow-lg
header: flex items-center justify-between border-b border-border/40 px-4 py-3
body:   flex min-h-full flex-col px-6 pt-8 pb-6   → title text-2xl font-semibold, then a [6.5rem_1fr] property list
```

Width grows from 320px to 464px. Panels that relied on `w-80` must be checked for wrapping.

### 5.14 Charts (`lib/chart-theme.ts`)

Lucent's chart wrapper, measured:

```
text-xs
[&_.recharts-cartesian-axis-tick_text]:fill-muted-foreground
[&_.recharts-cartesian-grid_line]:stroke-border/50
[&_.recharts-curve.recharts-tooltip-cursor]:stroke-border
[&_.recharts-rectangle.recharts-tooltip-cursor]:fill-muted
[&_.recharts-radial-bar-background-sector]:fill-muted
```

- `chartGrid` → `stroke: var(--border)` at 50% opacity, horizontal lines only.
- `chartAxis` → `fill: var(--muted-foreground)`, 12px, no axis line, no tick line.
- `chartTooltip` → `min-w-28 rounded-lg border bg-popover p-2.5 shadow-sm`, value `text-sm font-semibold tabular-nums`.
- Donut: `size-[8.25rem]` with a legend list beside it (`grid-cols-[8.25rem_minmax(0,1fr)]`).
- Series colours stay Ibrahim's `--chart-1..8`.

---

## 6. Depth and shadow (rule change)

Ibrahim currently says "depth is a hairline, not a shadow". The references use **exactly one** shadow level, so the rule becomes:

| Layer | Treatment |
|---|---|
| Page | `bg-background` |
| Tray (Frame) | `bg-muted/50` + `border` (no shadow) |
| Panel in tray, KPI strip | `bg-card` + `border` + **`shadow-xs`** |
| Popover, tooltip | `bg-popover` + `border` + `shadow-sm` |
| Sheet, dialog | `shadow-lg` |

Nothing else gets a shadow. No coloured glows: `GlowCard` and `.tone-wash` stay only where a status *is* the content (an incident banner, for example), never as decoration.

---

## 7. `components/ops` migration map

| Component | Change |
|---|---|
| `Frame` | Becomes the Lucent tray (§5.1). Drop the three dots and the crumbs; keep `right` |
| `Panel` | Becomes `FramePanel`: `bg-card shadow-xs rounded-xl p-4`, not `bg-elev-2` |
| `Widget` | Becomes a `Frame` with one `FramePanel` |
| `PanelHeader` | Becomes `frame-panel-header`: `px-4 py-1.5`, title `text-sm font-semibold` |
| `KpiTile` | Becomes a cell of the joined strip (§5.2); add a `KpiStrip` wrapper |
| `StatusPill` | `rounded-sm h-5 px-1.25`, tone `/10` light and `/15` dark, border `/15` and `/25` |
| `StatusDot` | Unchanged (`size-2`) |
| `Pill`, `FilterChips` | Outline badge plus count; the active chip uses the segmented-tab active style |
| `ProgressBar` | `h-1.5 rounded-full bg-muted` |
| `FocusRow` | `py-2.5`, hover `bg-muted/40`, selected `bg-muted/50` |
| `Notice` | `rounded-lg border-{tone}/15 bg-{tone}/10`, matching the badge tint math |
| `EmptyState` | Keep `grid-backdrop`; title `text-base font-semibold` |
| `PageHeader` | Shape in §3.4 |
| `Eyebrow` | `text-xs font-medium text-muted-foreground`, plain case |
| `Kbd` | §5.12 |
| `GlowCard` | Restrict to status content (§6) |

`components/ui/*` stays unedited, per CLAUDE.md. Primitive changes go through the `[data-slot=…]` rules in `globals.css`.

---

## 8. Rollout order

Each step builds and ships on its own. Run `npm run build` after each one, because type errors fail the build.

1. **Tokens + font** (§1, §2): `globals.css` values, Inter in `app/layout.tsx`, add `--brand`. Every page shifts to neutral at once. Check `/` and `/infrastructure`, the reference pages.
2. **Shell** (§3): the sidebar consolidation (the largest change, because the rail and tree merge), the 50px header, the flush main and `max-w-7xl`. Delete `.app-canvas`, `.app-frame` and `.app-rail` re-pointing.
3. **Primitive overrides** (§5.5–5.8 via `data-slot`): tables, tabs, buttons, inputs.
4. **Ops kit** (§7): `Frame`/`Panel`/`KpiTile`/`StatusPill`. One PR. Every page using the kit updates with it.
5. **Charts** (§5.14): `lib/chart-theme.ts`.
6. **Right panel** (§5.13): the floating sheet; audit `w-80` content.
7. **Page sweep**: replace the `p-6 space-y-6` wrappers, hand-rolled cards, and stray `rounded-full` chips.
8. **Docs**: update CLAUDE.md "Status", "CSS variables" and "Adding a new page", plus its font line (it says Figtree; the code is Geist and will be Inter).

---

## 9. Quick reference (copy-paste)

```tsx
// page
<div className="@container mx-auto flex w-full max-w-7xl flex-col gap-5">

// title
<PageHeader title="…" description="…" empty={!isLoading && rows.length === 0} />

// tray + panel
<Frame title="Deployments" right={<Button variant="ghost" size="xs">View all</Button>}>
  <FramePanel className="p-0"><DataGrid … /></FramePanel>
</Frame>

// KPI strip
<KpiStrip>{kpis.map(k => <KpiTile key={k.id} {...k} />)}</KpiStrip>

// chip
<StatusPill status={statusTone(s)}>{s}</StatusPill>

// row meta
<span className="text-xs text-muted-foreground tabular-nums">2m ago</span>

// one CTA
<Button className="cta">Deploy</Button>
```

| Token | Light | Dark |
|---|---|---|
| `background` | `#FFFFFF` | `#0A0A0A` |
| `card` | `#FFFFFF` | `#171717` |
| `muted` / tray base | `#F5F5F5` | `#262626` |
| `border` | `#E5E5E5` | `white/10` |
| `muted-foreground` | `#737373` | `#A1A1A1` |
| `sidebar` | `#18181B` | `#18181B` |
| `brand` | blue-600 | blue-500 |
| `radius` | 10px | 10px |

---

## 10. Things deliberately *not* copied

- **Grayscale charts.** Ibrahim overlays up to eight series, so it keeps its categorical palette.
- **Uppercase tracked micro-labels** (Tempo has one).
- **The violet `info` tone.** ReUI's `--info` is violet. Ibrahim's `deploy` is already violet, and two violet states would collide. `info` stays sky.
- **Tempo's borderless header.** Long scrolling tables need the edge.
- **Template content and illustrations.** Only the design language is copied.

---

## 11. Re-pulling the references

```bash
D=$(mktemp -d)
curl -sL https://lucent-devops.reui.io/ -o $D/lucent.html          # server-rendered → classes in HTML
curl -sL https://tempo-tasks.reui.io/home -o $D/tempo.html          # client-rendered → classes in JS
# stylesheets (theme tokens live in :root / .dark)
LC_ALL=C grep -aoE '/assets/styles-[^"]+\.css' $D/*.html
# Tempo route chunks: the home chunk is named in index-*.js (home-*.js)
# per-component classes in Lucent:
LC_ALL=C grep -aoE '<[a-z]+ [^>]*data-slot="badge"[^>]*>' $D/lucent.html | grep -oE 'class="[^"]*"' | sort | uniq -c
```
