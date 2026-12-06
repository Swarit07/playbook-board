# Design source

`mockup-source/` holds the original design mockup for Playbook as three source files:

| File | Screen |
| --- | --- |
| `Board.dc.html` | The board: sidebar, top bar, KPI panes, columns and cards, task drawer, command menu, toast |
| `Insights.dc.html` | The Insights page and its draggable widgets |
| `SignIn.dc.html` | The sign-in card shown after a guest session is ended |

These files were exported from a design canvas tool. They do not run in a browser on their own, because they depend on that tool's runtime. They are kept as the exact reference for layout, CSS values, copy, and the animated glyph background.

The values that matter are written out in [`docs/design-system.md`](../docs/design-system.md). The app follows the mockup's appearance and departs from its behavior in a few documented places, listed in [`docs/decisions.md`](../docs/decisions.md).
