# T9 UI screenshots

Before/after captures for T9 (UI look-and-feel and theming). The spec is in
[`docs/plans/t9-ui-theming.md`](../plans/t9-ui-theming.md), §9. "Before" shots were captured
manually and exist only in dark, the single pre-T9 theme. "After" shots were captured at the exact
viewport below (1× scale) from the nginx build, in one live game of *Computer Hardware
Fundamentals* (CS639) with three guest players, in light and dark. Token contrast results are in
[`contrast-report.md`](contrast-report.md).

| Stem | Screen | Viewport | Before | After (light) | After (dark) |
|---|---|---|---|---|---|
| `player-join` | Player `/join` | 390×844 | [before](before/player-join.png) | [light](after/light/player-join.png) | [dark](after/dark/player-join.png) |
| `player-question-mc` | MC question (before: image options; after: letter-only A–D tiles, answer text is on the Host) | 390×844 | [before](before/player-question-mc.png) | [light](after/light/player-question-mc.png) | [dark](after/dark/player-question-mc.png) |
| `player-question-click-region` | click_region with a tap placed | 390×844 | [before](before/player-question-click-region.png) | [light](after/light/player-question-click-region.png) | [dark](after/dark/player-question-click-region.png) |
| `player-results` | Per-question result | 390×844 | [before](before/player-results.png) | [light](after/light/player-results.png) | [dark](after/dark/player-results.png) |
| `host-home` | Host `/home` | 1920×1080 | [before](before/host-home.png) | [light](after/light/host-home.png) | [dark](after/dark/host-home.png) |
| `host-lobby` | Lobby with QR and a few players | 1920×1080 | [before](before/host-lobby.png) | [light](after/light/host-lobby.png) | [dark](after/dark/host-lobby.png) |
| `host-question` | MC question with the A–D answer grid (no game in the database has a prompt image) | 1920×1080 | [before](before/host-question.png) | [light](after/light/host-question.png) | [dark](after/dark/host-question.png) |
| `host-question-click-region` | click_region question with its image large on the projector (after only) | 1920×1080 | — | [light](after/light/host-question-click-region.png) | [dark](after/dark/host-question-click-region.png) |
| `host-results-click-region` | Results heatmap with legend | 1920×1080 | [before](before/host-results-click-region.png) | [light](after/light/host-results-click-region.png) | [dark](after/dark/host-results-click-region.png) |
| `host-question-editor` | Editor with a click_region question open | 1920×1080 | [before](before/host-question-editor.png) | [light](after/light/host-question-editor.png) | [dark](after/dark/host-question-editor.png) |
| `admin-sessions` | Admin `/sessions` | 1440×900 | [before](before/admin-sessions.png) | [light](after/light/admin-sessions.png) | [dark](after/dark/admin-sessions.png) |
| `admin-roster` | A course roster table | 1440×900 | [before](before/admin-roster.png) | [light](after/light/admin-roster.png) | [dark](after/dark/admin-roster.png) |
| `admin-question-editor` | Editor with an image-option MC open | 1440×900 | [before](before/admin-question-editor.png) | [light](after/light/admin-question-editor.png) | [dark](after/dark/admin-question-editor.png) |

The "before" heatmap shot has no legend because the legend was added in T9.
