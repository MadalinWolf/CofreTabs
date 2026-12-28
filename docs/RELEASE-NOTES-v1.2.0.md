# CofreTabs v1.2.0 — Release Notes

**Release date:** 2026-12-28
**Package:** `CofreTabs-v1.2.0.zip` → `CofreTabs-v1.2.0/` (load unpacked)
**Manifest:** v3, Chrome 102+, local-only. No build step, no server, no accounts.

## Highlights

### Blush and Obsidian themes

- **Blush** brings soft pastel pink surfaces, rose accents, rounded folder
  cards, gentle shadows and tasteful heart/star details.
- **Obsidian** is a premium monochrome dark theme with near-black backgrounds,
  graphite surfaces, white typography and subtle gray borders.
- Existing Dark and Light themes remain available and unchanged as defaults.

### Theme persistence and synchronization

- The selected theme persists in localStorage and the existing vault metadata
  store.
- The injected panel follows library theme changes live.
- Preferences restore after closing and reopening the extension or restarting
  the browser.
- A small bootstrap applies the saved theme before first paint.

### Website page

- A static CofreTabs page is prepared for
  `https://madwolfstudios.com/cofretabs`.
- The page offers Dark, Light, Blush and Obsidian in a selector at the top next
  to the navigation, using the same palette families as the extension.
- The page contains no analytics, remote fonts or third-party requests.

### Branding

- All current source, documentation and website copy identifies **MadalinWolf**.
- In-app website links were removed; the library links to its local privacy page
  and the GitHub repository.

## Install

1. Download `CofreTabs-v1.2.0.zip` from this release and extract it.
2. Open `chrome://extensions`.
3. Enable **Developer mode**.
4. Choose **Load unpacked** and select the extracted `CofreTabs-v1.2.0/`
   folder.
5. Existing tabs, folders, Trash, favorites and theme preferences remain in the
   local IndexedDB vault.

## Previous releases

Older packages remain available for users who need them:

- [v1.1.0](https://github.com/MadalinWolf/CofreTabs/releases/tag/v1.1.0)
- [v1.0.0](https://github.com/MadalinWolf/CofreTabs/releases/tag/v1.0.0)

## Verification

- `npm test` — 110/110 tests passing.
- `npm run build` — deterministic build succeeds.
- `npm run package` — reproducible ZIP and SHA-256 metadata generated.
- Actual unpacked-extension checks in Chrome 159 covered theme selection,
  restart persistence, live library/panel synchronization and demo vault
  interactions.
- Screenshots and machine-readable checks are stored under
  `docs/screenshots/task-001/`.

## Notes

- No permissions, cloud services, accounts, analytics or telemetry were added.
- Theme selection changes only presentation metadata; saved tabs, folders,
  notes, favorites and Trash records are untouched.
