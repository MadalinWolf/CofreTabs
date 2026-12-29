# CofreTabs — Trailer Storyboard (v2.0.0 feature set)

**Status:** storyboard complete; **video recording NOT performed**
(the local recording pipeline was not exercised in this batch — no
budget spent rebuilding it). Deliverable: this shot list + the fresh
screenshots in `docs/screenshots/private-vault-update/` and
`docs/screenshots/final-polish/`, which cover every frame's subject.

**Format proposal:** 45–60 s, 1920×1080 @ 30 fps, no music required
(optional retro synth loop, licensed), all text on-screen (no voice).

| # | Duration | Frame (source) | On-screen text |
|---|---|---|---|
| 1 | 3 s | Black → terminal boot: `madalinwolf@studio:~$ open cofretabs` | — |
| 2 | 4 s | `final-polish/01-final-overview.png` (dark, demo vault) | "YOUR TABS. YOUR VAULT. YOUR DEVICE." |
| 3 | 4 s | Panel SAVE & CLOSE (`private-vault-update` flow / `01-save-close-panel.png`) | "SAVE. THEN CLOSE. NEVER THE OTHER WAY AROUND." |
| 4 | 4 s | `final-polish/03-folders-view.png` zoom on nested folders | "NESTED FOLDERS · TAGS · SMART VIEWS" |
| 5 | 4 s | `final-polish/02-command-palette.png` | "CTRL+SHIFT+K — RUN EVERYTHING" |
| 6 | 5 s | Theme cross-fade: dark → porcelain → lavender → midnight (`13-ghost-view-porcelain.png`, `14-library-midnight-locked.png`) | "SEVEN THEMES. YOUR ACCENT." |
| 7 | 5 s | `01-vault-setup.png` → `02-recovery-key.png` | "OPTIONAL PRIVATE VAULT — AES-256-GCM, YOUR PASSWORD" |
| 8 | 5 s | `04-locked-placeholder.png` cursor over `[ LOCKED ]` | "LOCKED: VISIBLE PLACEHOLDER, ENCRYPTED CONTENT" |
| 9 | 6 s | `08-normal-library-concealed.png` → GHOST nav click → `09-ghost-view.png` | "GHOST MODE: GONE UNTIL YOU SAY OTHERWISE" |
| 10 | 4 s | `12-after-emergency-lock.png` (badge flips to `[ LOCKED ]`) | "EMERGENCY LOCK — ONE PRESS, ALL CLEAR" |
| 11 | 4 s | `final-polish/04-statistics.png` + `05-sessions.png` | "SESSIONS · STATISTICS · ENGLISH & ESPAÑOL" |
| 12 | 4 s | `final-polish/01-final-overview.png` + download badge | "100% FREE · OPEN SOURCE · NO ACCOUNTS · NO CLOUD" |
| 13 | 3 s | End card: logo + `madwolfstudios.com/projects/cofretabs` + GitHub | "MIT © MADALINWOLF" |

**Recording steps (when a pipeline is available):**

1. `npm run build` → load `dist/` in a headed Chromium with a demo vault
   (harness seed script in `%TEMP%\opencode\capture-private-vault.mjs`).
2. Capture each frame source at 1920×1080 (CDP `Page.captureScreenshot`
   with `captureBeyondViewport` for full pages).
3. Assemble with the frames above (ffmpeg concat or similar), 0.5 s
   cross-fades between theme shots, no audio track required.
4. Do **not** publish — promotional material stays local until the owner
   explicitly approves publication.

**Never show:** real passwords, real recovery keys, real private URLs —
all demo content must come from disposable fixtures (as in the harness).
