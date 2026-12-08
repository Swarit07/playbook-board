# Design system

Playbook's look is "liquid chrome": a near-black canvas, smoked-glass panes, one ice-blue accent, and a quiet animated glyph field behind everything. Dark only. The values below were read from the mockup source in [`design/mockup-source/`](../design/mockup-source/). They are implemented once, as CSS variables in `src/styles/tokens.css`, and exposed to Tailwind through `@theme`. Components never contain raw values.

## 1. Principles

1. **Glass for structure, solid for content.** Panes, the drawer, menus, and toasts are translucent. Task cards are solid so text stays sharp and scrolling stays fast.
2. **One accent.** Ice blue marks the primary action, focus, selection, and the drop target. Nothing else competes with it.
3. **Mono for facts.** Numbers, task keys, dates, and tags use Geist Mono with tabular figures. Everything else is Geist.
4. **Shape carries meaning, color supports it.** A status is a small square, a label is a solid tag, a date is mono text with an icon when urgent. Two hues are shared between roles (section 3), so shapes must stay exact.
5. **Motion explains.** Things move to show where they came from or where they went. Nothing moves to decorate, apart from the background. Its resting field stays under 6% opacity; glyphs lit by a glow, the pointer trail, or a ripple may be brighter, briefly.

## 2. Color

| Token | Value | Use |
| --- | --- | --- |
| `--canvas` | `#060708` | Page background |
| `--sidebar` | `rgba(9,10,12,.86)`, right border `rgba(255,255,255,.05)` | Navigation rail |
| `--pane` | `linear-gradient(180deg, rgba(30,33,38,.56), rgba(14,16,19,.52))` with `backdrop-filter: blur(14px) saturate(150%)` | KPI panes, board pane, Insights widgets |
| `--float` | `rgba(22,25,29,.66)` with `blur(16px) saturate(160%)` | Command menu, menus, toasts. The drawer is `rgba(20,23,27,.8)` and the Sign in card `rgba(20,23,27,.6)` |
| `--header` | `rgba(6,7,8,.5)` with `blur(12px) saturate(140%)` | Sticky top bar |
| `--well` | `rgba(4,5,6,.55)` with an inset `rgba(255,255,255,.05)` ring and `inset 0 1px 0 rgba(0,0,0,.4)` | Columns, chart insets, the drawer's property block. The description field is `.5` |
| `--card` / `--card-hover` | `#181B1F` / `#22262C` | Task cards |
| `--text-1` | `#F0F2F4` | Primary text |
| `--text-2` | `#A7AFBA` | Secondary text |
| `--text-3` | `#8C95A1` | Hints, counts, placeholders |
| `--text-faint` | `#4B525C` | Decorative only: separators, dots. Never for text that must be read |
| `--accent` / `--accent-ink` | `#91C4FF` / `#0B1520` | Primary button, focus ring, active nav, drop line |
| `--accent-tint` | `rgba(145,196,255,.12)` fill, `.35` ring | Active filter. Drag target column uses `.06` fill and `.45` ring; the sidebar's current page `.10`; the command menu's selected option `.15` |
| `--success` | `#5FD08F` | Done, progress, confirmations |
| `--warning` | `#FFB800` | Due soon |
| `--danger` | `#F2777A` | Overdue, urgent, errors |

**Pane depth** comes from one shadow recipe: `0 40px 80px -40px rgba(0,0,0,.9)`, `inset 0 1px 0 rgba(255,255,255,.11)`, `inset 0 0 0 1px rgba(255,255,255,.06)`. Floating surfaces (drawer, command menu) use `--shadow-float`: `0 24px 60px -16px rgba(0,0,0,.75)`, `0 2px 8px rgba(0,0,0,.35)`, `inset 0 1px 0 rgba(255,255,255,.14)`, `inset 0 0 0 1px rgba(255,255,255,.07)`.

**Fallback.** Where `backdrop-filter` is unsupported, panes use solid `#14171A`, floating layers `#1C1F24`, and the header `#0B0C0E`, through `@supports`.

## 3. Status, priority, and labels

| Status | Color | | Label color | Fill | Ink |
| --- | --- | --- | --- | --- | --- |
| To Do | `#8C95A1` | | `violet` | `#8B3DFF` | `#FFFFFF` |
| In Progress | `#FFB800` | | `gray` | `#B8B8B8` | `#0A0B0C` |
| In Review | `#8B3DFF` | | `orange` | `#FF5A1F` | `#0A0B0C` |
| Done | `#5FD08F` | | `green` | `#7CFC5A` | `#0A0B0C` |
| | | | `amber` | `#FFB800` | `#0A0B0C` |
| | | | `blue` | `#91C4FF` | `#0A0B0C` |

- **Status** is an 8 px square with a 2 px radius, always next to its name.
- **Label** is a solid tag: 18 px tall, 5 px radius, 10 px Geist Mono, uppercase, weight 600. The six label colors are the values stored in `labels.color`.
- **Priority** is a three-bar meter plus the word: Low (one bar), Medium (two), High (three), Urgent (three in the danger color). Stored as `low`, `normal`, `high`, `urgent`.
- Amber is shared by In Progress, a label color, and "due soon". Violet is shared by In Review and a label color. The square, the tag, and mono date text keep them apart.

### Due dates

| State | Rule | Appearance |
| --- | --- | --- |
| Overdue | Before today, and the task is not Done | Danger color, alert icon, the word "Overdue" |
| Due today | Today | Warning color, clock icon, "Today" |
| Due soon | Within the next 3 days | Warning color, clock icon, the date |
| Later | Anything else | `--text-2`, the date as "Dec 8" |
| Done | Any date | `--text-3`, no urgency |

Comparisons use the viewer's local calendar date.

## 4. Type

Geist and Geist Mono, self-hosted as variable fonts.

| Role | Size | Weight | Notes |
| --- | --- | --- | --- |
| Page title | 28 px / 1.15 | 600 | tracking -0.02em |
| KPI number | 44 px mono (56 px on Insights) | 500 | tracking -0.04em (-0.05em on Insights) |
| Pane title | 17 px | 600 | |
| Drawer title | 20 px / 1.3 | 600 | tracking -0.01em |
| Card title | 14 px / 1.4 | 500 | `--text-2` on Done cards |
| Body | 14 px | 400 | Line height `normal`, the font's own; roles with a ratio above set their own |
| Controls and nav | 13 px | 400 to 500 | |
| Meta | 12 to 12.5 px | 400 | |
| Label tag | 10 px mono, uppercase | 600 | tracking .02em |
| Task key | 11 px mono | 400 | |

## 5. Shape and layout

| Element | Radius | Size |
| --- | --- | --- |
| Panes and widgets | 26 px | Padding 18 to 22 px |
| Drawer, command menu, columns | 18 px | Column padding 6 px, min height 380 px |
| Wells | 14 to 16 px | |
| Cards, toasts, menus | 12 px | Card padding 11 × 12 px, 6 px gap |
| Buttons and inputs | 8 px | 32 px tall in the top bar, 28 px filters |
| Sidebar | | 216 px, 56 px collapsed, a slide-in drawer under 768 px |
| Top bar | | 52 px, sticky |
| Task drawer | | 420 px, floating 10 px from the right and bottom, 60 px from the top. Full width minus 20 px on phones |
| Command menu | | 600 px wide, 14vh from the top |
| Page grid | | 12 columns, 14 px gap, 1400 px max width |

Under 768 px every pane stacks to full width and the four columns scroll sideways with scroll snapping. Interactive targets are at least 24 × 24 px, and 44 px on touch.

## 6. Motion

How motion is chosen, in order:

1. **Should it move at all?** Something opened many times a day, or from the keyboard, does not animate: the command menu appears and closes at once, and a card, widget or subtask moved by keyboard lands on each step. Occasional layers (popovers, the drawer, toasts) animate. Decoration on a frequent surface is removed.
2. **Which curve?** Anything entering or leaving, and every press, uses `--ease-out`, a strong ease-out that answers at once. Movement across the screen (sorting shifts, a drop, a progress fill) uses `--ease-in-out`. Colour-only hover changes may use the default. Nothing enters or leaves on an ease-in or the browser's default.
3. **How long?** Presses 100 to 160 ms, small popovers 125 to 200, menus 150 to 250, the drawer up to 500. Everything else stays under 300 ms. Every duration is a token.
4. **From where?** An anchored layer grows out of its trigger: it scales up from `--scale-popover` at the origin Base UI computes at the trigger, so it is right on every side and after a flip. A centred dialog stays centred. Nothing grows from zero.
5. **What moves?** Only transform and opacity where possible. Nothing animates `width` or `height`, and no animated blur passes 20 px. `will-change` is not used.
6. **Can it be interrupted?** Things that can be toggled quickly (toasts, the drawer, the phone sidebar, popovers) use transitions, which reverse from where they are. Keyframes are kept for one-off entrances, the skeleton and the rim sweep.
7. **Does it press?** Every pressable scales to `--press-scale` while held, on any pointer. List rows and cards do not: a row's highlight is its feedback, and a card is a drag source. Hover fills apply only where the device hovers.
8. **Does it shift?** Counts use the mono face, so digits keep their width. Fallback faces are sized to Geist, so text does not reflow when it arrives. The page keeps room for a scrollbar where scrollbars take space. Skeletons match the layout they stand in for.

| Moment | Spec |
| --- | --- |
| Hover and press | 120 ms `--ease-out`. Press scales to 0.97 |
| Popovers (status menu, date, pickers, label editor) | 180 ms `--ease-out`, fade plus a scale from 0.96, out of the trigger |
| Toasts | Enter in 180 ms `--ease-out` with a 6 px rise; leave with a 150 ms fade, silent and out of reach |
| Command menu | No motion: it appears and closes at once |
| Drawer | 240 ms `--ease-out`, fade plus 16 px slide from the right |
| Sidebar collapse | At once on desktop; the phone sidebar slides in 200 ms |
| Card drop | By pointer or touch, the overlay settles in about 200 ms `--ease-in-out` and neighbours slide. By keyboard, each step and the drop land at once |
| Rim sweep | A 1 px light streak crosses the top edge of the status menu and the Sign in card once on open, 1 s |
| Cursor edge light | A 220 px radial highlight on the border of panes and cards follows the pointer, `#A0CDFF` at 55%, 140 ms fade in |
| Skeleton | 1.2 s linear shimmer between `#16181B` and `#1F2226` |
| Insights entrance | 300 ms `cubic-bezier(.22,1,.36,1)`, 8 px rise, 30 ms stagger. Bars grow over 600 ms |

Curves: `--ease-out` is `cubic-bezier(.23,1,.32,1)`, `--ease-in-out` is `cubic-bezier(.77,0,.175,1)`.

**Reduced motion.** With `prefers-reduced-motion: reduce`, every item above becomes a plain fade or is removed: distances, the press and popover scales and the toast's exit collapse, and the glyph field draws one static frame of resting glyphs.

## 7. The glyph field

A full-page canvas behind the interface: a 15 px grid of dim mono characters at 3 to 6% opacity, lit by three slowly drifting glows, a trail behind the cursor, a ripple on click, and occasional sparkles, at about 30 frames per second. One shared component on every route. Lit glyphs are capped by `--glyph-lit-max` (0.55), which keeps a page title on the bare canvas at 3:1 even over the brightest glyph. Under reduced motion the single static frame shows the resting field only. It has `pointer-events: none` and `aria-hidden`, pauses when the tab is hidden, and must never cost the board its 60 frames per second while dragging.

## 8. Components

| Component | Notes |
| --- | --- |
| Button | Primary (accent fill, dark ink), secondary (well), ghost, icon-only (always with `aria-label` and a tooltip) |
| Task card | Top: up to two label tags then "+N", task key. Hover or touch: move-left and move-right arrows. Title. Bottom: priority meter and name, due date, subtask count "3/5", then assignee avatars (20 px, overlapping, at most three then "+N") |
| Column | A well with the status square, name, count, and a "+" button. Empty state: "Nothing here yet. Drag a card in or press +." |
| Drag state | Source card at 40% opacity, target column with accent tint and ring, a glowing 2 px accent line at the landing position |
| Task drawer | Sticky header (key, status, Delete, Close). Editable title, property block (Status, Priority, Due, Assignees, Labels), Description, Subtasks with progress, Comments, Activity. Comment composer pinned to the bottom |
| Command menu | Grouped results: Actions, Quick answers, Tasks, Go to. Arrow keys, Enter, Escape |
| Toast | Bottom-center glass pill. Green check for success with Undo where possible, red icon for errors with Retry. 4.5 s, pauses on hover and focus. An Undo toast stays 10 s, and Ctrl or ⌘+Z runs it outside text fields; its key shows beside Undo where there is a keyboard |
| Date picker | A real calendar popover in the float style. Stores a date |
| Pickers | Assignee and label pickers are searchable multi-selects with "create" inline |
| Avatar | Initials on the member's color, with the name as a tooltip and accessible name |
| Skeleton | Four columns of three shimmering cards, matching the real layout so nothing shifts when data arrives |
| Full-page card | A centered glass card used for Sign in, a failed launch, and the first-visit empty board |

## 9. Accessibility

Target: WCAG 2.2 AA.

| Area | Requirement |
| --- | --- |
| Contrast | Body text at least 4.5:1 and large text and essential icons at least 3:1, measured against the darkest and lightest backdrop a glass pane can sit on. `--text-faint` is decorative only |
| Keyboard | Every action is reachable. Tab order follows reading order. Escape closes the top layer and returns focus to what opened it |
| Dragging | Three paths: pointer drag, keyboard drag (Space to lift, arrows to move, Space to drop, Escape to cancel), and the arrow buttons or Status menu. This satisfies the "dragging movements" criterion |
| Focus | A 2 px accent ring with a 2 px offset on every control, never removed, never hidden under the sticky top bar. A non-interactive element the app focuses for screen readers, such as a full-page card's title, shows no ring |
| Names and roles | Columns are labelled regions or lists with their count. Cards are named by title. Icon buttons have labels |
| Announcements | A polite live region announces moves, saves, failures, and filter result counts |
| Color | Status, priority, labels, and due urgency always pair color with text or an icon |
| Zoom and reflow | Usable at 200% zoom and at 320 px width without two-way scrolling, except the board itself, which scrolls sideways by design |
| Motion | Reduced motion is honored everywhere |
| Forms | Visible labels, errors tied to their field, nothing cleared on error |

### Measured contrast

`tests/e2e/contrast.spec.ts` measures every text and essential-icon colour against every surface it can sit on, as the browser resolves the tokens, and fails below the bars above. Glass is composited over the darkest backdrop, the bare canvas, and the lightest, the canvas under the densest glyph lit as far as `--glyph-lit-max` allows, averaged over its cell as the glass's blur averages it. Each row is a colour's lowest ratio and where it occurs. To rewrite the table, run the spec with `CONTRAST_TABLE=<file>` set.

Lightest backdrop: `#202224`, the canvas under "▒" (21% of its cell) lit to 0.55. Darkest: `#060708`. Glass is the lower of the two; each ratio is the worst over both backdrops and, for `--pane`, both gradient stops.

| Colour | Use | Needs | Lowest | On |
| --- | --- | --- | --- | --- |
| `--text-1` | Primary text | 4.5 | 11.34 | `--control-selected` |
| `--text-description` | Description text | 4.5 | 12.12 | `--card-hover` |
| `--text-2` | Secondary text | 4.5 | 6.86 | `--card-hover` |
| `--text-3` | Hints, counts, placeholders | 4.5 | 5.01 | `--card-hover` |
| `--accent` | Links, active filter text | 4.5 | 8.36 | `--card-hover` |
| `--danger` | Overdue, urgent, errors | 4.5 | 5.57 | `--card-hover` |
| `--warning` | Due today and soon | 4.5 | 8.76 | `--card-hover` |
| `--success` | Done, confirmations | 4.5 | 7.89 | `--card-hover` |
| `--accent-ink` | Primary button | 4.5 | 10.11 | `--accent` |
| `--label-violet-ink` | Label tag | 4.5 | 4.99 | `--label-violet` |
| `--label-gray-ink` | Label tag | 4.5 | 9.93 | `--label-gray` |
| `--label-orange-ink` | Label tag | 4.5 | 6.32 | `--label-orange` |
| `--label-green-ink` | Label tag | 4.5 | 14.94 | `--label-green` |
| `--label-amber-ink` | Label tag | 4.5 | 11.36 | `--label-amber` |
| `--label-blue-ink` | Label tag | 4.5 | 10.83 | `--label-blue` |
| `--accent` | Focus ring | 3 | 6.99 | `--control-selected` |
| `--priority-bar` | Lit priority bars | 3 | 11.34 | `--control-selected` |
| `--danger` | Urgent bars, overdue icon | 3 | 4.66 | `--control-selected` |
| `--warning` | Due-soon icon | 3 | 7.33 | `--control-selected` |

The keyboard path, the screen reader's view of create, move and comment, and contrast are checked in the end-to-end suite (`docs/architecture.md` section 8). axe checks every screen and state for WCAG 2.2 A and AA on each screen size (`tests/e2e/axe.spec.ts`). A pass with a real screen reader is still to come.

## 10. Writing

Sentence case. Verbs on buttons ("New task", "Add member"). Errors say what happened and what to do next ("Could not save the move. Check your connection and retry."). No exclamation marks. The first column is "To Do".
