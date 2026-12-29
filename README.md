```text
 ____        __         _____     _
/ ___| ___  / _|_ __ __|_   _|_ _| |__  ___
| |   / _ \| |_| '__/ _ \| |/ _` | '_ \/ __|
| |__| (_) |  _| | |  __/| | (_| | |_) \__ \
 \____\___/|_| |_|  \___||_|\__,_|_.__/|___/

  Your tabs. Your vault. Your device.
  [ local only ]  [ no accounts ]  [ no cloud ]
```

# CofreTabs

CofreTabs is a Manifest V3 browser extension that turns the tab you're reading into a permanent, searchable entry in a private local vault. It's built for people who hoard "read later" tabs, research sessions, documentation, and rabbit holes — without handing their browsing collection to a bookmark service.

Everything lives in IndexedDB inside your browser profile. There is no backend, account, or cloud sync.

<p align="center">
  <a href="docs/trailer/cofretabs-trailer-1080p30.mp4">
    <img src="docs/trailer/trailer-preview.gif" alt="CofreTabs 30-second trailer — real in-browser footage, click to watch with sound">
  </a>
</p>
<p align="center"><sub>▶ 30-second trailer — real footage, in-browser. Click it for sound · <a href="docs/trailer/">full resolution + how it was made</a></sub></p>

---

**💾 LOCAL FIRST** · **👤 NO ACCOUNTS** · **☁️ NO CLOUD** · **🚫 NO TRACKING** · **📡 NO TELEMETRY**

<p align="center"><strong>Built independently by <a href="https://madwolfstudios.com/">MadalinWolf 🐺</a></strong></p>

---

---

## 🚀 Get CofreTabs


### 📥 Downloads

**CofreTabs v2.0.0 is available for free!**

Choose whichever platform you prefer. Both provide the same free browser extension, with no premium features, subscriptions, or hidden costs.

| Platform | Availability | Get it |
|:--|:--|:--|
| 💾 GitHub Releases | ✅ v2.0.0 Available | [Download from GitHub](https://github.com/MadalinWolf/CofreTabs/releases/latest) |
| 🛍️ Gumroad | ✅ Available · Pay What You Want | [Download Free on Gumroad](https://madalinwolf.gumroad.com/l/cofretabs) |

**Older versions stay available:** [v1.4.0](https://github.com/MadalinWolf/CofreTabs/releases/tag/v1.4.0) · [v1.3.0](https://github.com/MadalinWolf/CofreTabs/releases/tag/v1.3.0) · [v1.2.0](https://github.com/MadalinWolf/CofreTabs/releases/tag/v1.2.0) · [v1.1.0](https://github.com/MadalinWolf/CofreTabs/releases/tag/v1.1.0) · [v1.0.0](https://github.com/MadalinWolf/CofreTabs/releases/tag/v1.0.0)

**💚 Want to support development?** Gumroad lets you choose your own contribution, including **€0**. You can download CofreTabs completely free, or contribute any amount you wish.

**Note:** CofreTabs currently requires manual installation in a Chromium-based browser. Download the extension ZIP, extract it, enable Developer mode on your browser's extensions page, and select **Load unpacked**.

For the latest updates and source code, visit the [GitHub repository](https://github.com/MadalinWolf/CofreTabs).

**Current version:** `2.0.0`

**Browser compatibility:** Chrome 102+, Microsoft Edge 102+, Brave, Vivaldi, and Opera (Chromium-based browsers supporting Manifest V3).

*Browser compatibility does not mean the extension is available in each browser's official add-on store.*

---

## 🐺 Why CofreTabs Exists

We've all done it.

You open a tab to read later. Then another. Then a documentation page, a project reference, an article, a tutorial, and something that looked interesting at 2 a.m.

Eventually, your browser becomes an archaeological site of unfinished intentions.

Bookmarks can help, but sometimes you want something more focused: a private, searchable place to collect the pages you're actually interested in keeping.

CofreTabs was built for that.

It gives you a dedicated vault for saved tabs, with automatic domain-based organization, search, folders, favorites, notes, Trash, and portable backups — without requiring an account or a cloud vault.

### The idea is simple

💾 **Your data stays local.** Your saved collection lives in IndexedDB inside your browser profile.

🖱️ **You decide what gets saved.** Opening the panel is separate from the explicit save action.

📁 **Your tabs stay organized.** CofreTabs classifies domains automatically and lets you create your own folders.

🔍 **You can find things again.** Search titles, URLs, hostnames, folders, and notes.

🔒 **Privacy comes first.** The extension requests only `activeTab` and `scripting`, with no declared host permissions or automatically running content scripts.

🖥️ **The interface has personality.** A retro terminal-inspired design, phosphor-green accents, and honest status messages, with keyboard and reduced-motion considerations.

CofreTabs isn't trying to become another cloud platform. It's a small, focused tool for keeping track of the things you want to read, research, or revisit.

---

## ✨ Features

CofreTabs is designed to keep tab saving straightforward, predictable, and private.

### 💾 Explicit Saving

A sliding panel on the right side of the page — approximately 20% of the viewport width — shows the page title, hostname, automatic folder, and duplicate status before you commit.

Press **SAVE THIS TAB** when you're ready.

The progress state follows the actual database write. A failed write is reported as a failure, never as a success. Double-clicks and concurrent saves are rejected with a clear message.

### 📁 Automatic Domain-Based Folders

CofreTabs uses a bundled ICANN Public Suffix List to classify domains sensibly.

For example, `news.bbc.co.uk` is filed under **BBC**, not `co.uk`, while the original hostname remains attached to the saved tab.

Domain handling includes `www` prefixes, deep subdomains, IPv4 and IPv6 literals, malformed URLs, and shared hosting domains.

**PSL detail:** Private Public Suffix List rules are intentionally excluded. As a result, shared hosting domains such as `github.io` group by the platform.

### 🔍 Searchable Library

Search by **page title · URL · hostname · folder · notes**.

Sort by **newest · oldest · title · domain · folder**. Filter by folder or Trash.

Folders can be renamed. Deleting a folder moves its active tabs to Trash instead of silently destroying them.

### 🗑️ Trash and Recovery

Move entries to Trash, restore them, or permanently delete them from Trash.

When a tab is restored, it returns to its original folder if that folder still exists. Otherwise, it is re-filed by domain.

Permanent deletion is available only from Trash and requires confirmation.

### ❤️ Favorites

Heart any saved tab to collect it in the built-in **Favorites** view.

Favorites are available in both the library and the panel. Favoriting does not move or duplicate an entry: the tab stays in its existing folder and receives a favorite flag.

The built-in Favorites folder cannot be deleted.

### 📂 Custom Folders

Create folders, rename them, and move saved tabs into them using the inline **MOVE** selector.

Folders can be **nested**: put folders inside other folders (up to six levels), browse the expandable sidebar tree, and jump around with breadcrumbs. Deleting a folder is always safe — its active tabs go to Trash, its subfolders are lifted to the deleted folder's parent, and the whole operation can be undone.

### 🏷️ Tags

Tag any saved page with any number of keywords, independent of its folder. Tags show as compact chips on every row and card (Grid and List), can be filtered from the sidebar with one click, searched with `tag:name`, renamed without losing assignments, and applied in bulk. Tags survive editing, moving, Trash/restore, browser restarts and backup round-trips.

### 📌 Pinned Folders

Pin the folders you use constantly for one-click access. Pins appear in a compact sidebar section and as chips in the injected panel, keep their own manual order, and always reflect the real folder — rename it, recolor it or move it and the pin follows.

### ⚡ Smart Folders

Dynamic collections that update themselves: **Recently Saved**, **Recently Opened**, **Never Opened**, **Untagged**, **Forgotten**, **With Notes** and **Read Later** are built in, and a rule builder lets you create your own from structured conditions (folder, domain, tag, favorite, reading status, Read Later, notes, dates, text) combined with AND/OR. Smart folders never copy or move your pages — they are saved views over the same records.

### 📖 Reading Status and Read Later

Track pages as **Unread → In progress → Completed** (glyph *and* word, never color alone) and mark anything for **Read Later** independently of favorites. Opening a page never marks it read for you. Both survive Trash, restarts and backups, feed the Read Later smart folder, and can be changed in bulk.

### ↩️ Undo

Accidental moves, trashes, tag/favorite/status/pin changes and bulk operations offer **UNDO** directly in the notification — grouped bulk actions reverse as a single step. Undo is session-scoped (bounded to the current library session); permanent deletions are clearly marked as final.

### 🔍 Advanced Search and Filters

Combine plain words with lightweight filters — `documentation tag:python is:favorite status:unread has:notes domain:github.com saved:7d` — or click tags in the sidebar to build removable filter chips with Clear All. Search, chips and smart folders share one filter engine, so Grid, List and smart results always agree. Queries are tokenized, never executed as code or regular expressions.

### 🖱️ Drag & Drop

Drag pages into folders, drag folders into other folders (or back to the root) and reorder pages and folders manually with the **Manual order** sort — with clear valid/invalid drop indicators. Every drag has a non-drag alternative (MOVE menus, the folder Parent select, ↑/↓ buttons), so a mouse is never required.

### ⏹ Save & Close

The injected panel's secondary **SAVE & CLOSE** action stores the page first and only then closes that browser tab — never the other way around. If the page is already saved, the button becomes **CLOSE TAB** so you can close without creating a duplicate, and every outcome (saved, saved-but-not-closed, not-saved) is reported honestly.

### 🗂 Save Multiple Tabs

The **SAVE MULTIPLE** dialog lists your open tabs with current-window and already-saved badges, lets you pick a destination (automatic domain folders, any existing folder, or a new one) and save — or save and close — in one confirmed, counted operation. Incognito and restricted pages are never listed, and the optional `tabs` permission is requested only when you use the feature.

### 🌐 Workspaces

Group pages and folders by project — **Game Development**, **University**, **Work** — with a sidebar switcher, colors/emojis/icons and a scoped library view. Workspaces reference your existing records: nothing is copied, switching never hides anything from **All workspaces**, and deleting a workspace never deletes a page.

### 📕 Browsing Sessions

Capture your current window (or any selection) as a named, workspace-linked **session** — title, URL, order, pinned and active state, nothing else. Edit entries, reorder, duplicate, and restore into the current or a new window with skip/focus/copy handling for pages that are already open.

### 🔖 Bookmark Import

Bring your browser's bookmarks in from an exported **HTML file** or directly from the browser (optional permission, asked only when you press the button). Preview the hierarchy, pick destinations (keep folders, by domain, existing folder, new root), skip duplicates and undo the whole import in one step. Your original bookmarks are never modified.

### ⌨️ Command Palette & Shortcuts

Press **Ctrl+Shift+K** (or the topbar button) for the retro command palette: fuzzy search across commands, saved pages, folders, tags, workspaces and sessions with keyboard navigation. Frequent actions also get configurable in-app shortcuts (conflict-checked, never firing while you type); browser-managed shortcuts link straight to the browser's settings page.

### 📊 Local Statistics

A **STATS** dashboard with summary cards, reading-status distribution, top domains, largest folders and local activity — opened via CofreTabs, never-opened vs unknown history, session and import counters. Everything is derived from your own records on your own device; optional counters can be reset without touching any data.

### 🔐 Private Vault & Ghost Mode *(new in v2.0.0 — independent security review pending)*

Optionally encrypt individual pages and whole folder trees with a master
password (AES-256-GCM, envelope encryption). **LOCKED** items stay visible
as generic placeholders while their titles, URLs, notes and tags are
ciphertext; **GHOST** items vanish from every ordinary surface — library,
search, statistics, palette, workspaces, panel and trash — until you
authenticate into the dedicated Ghost view. Includes auto-lock, Emergency
Lock, an optional recovery key, complete encrypted backups with a
decrypt-before-write restore, and a Privacy & Security dashboard. See
`docs/SECURITY-ARCHITECTURE.md` for the honest threat model: this
protects against casual access while locked — not against malware or a
compromised device.

### 🌐 English & Español

The interface speaks **English** and **Spanish**, switchable in settings (or set to your system language). The choice persists, applies to the library immediately and reaches the panel on its next open. Website titles, folder names, tags and notes are never translated — and the advanced search operators stay English in both languages.

### ▦ Grid/List Views and Density

The library can display saved tabs as the classic **list** or as a **grid** of cards, with a toolbar toggle — and the folders view supports both presentations too. A second toggle switches **Comfortable/Compact density** — compact tightens rows, cards and navigation for large collections. Preferences persist across restarts; the panel follows the density preference while keeping its narrow layout. Both toggles have accessible labels and pressed states.

### 🧩 Compact Folder Grid

The panel displays up to nine folders in a **3×3 grid**, with icons, names, and counts.

When there are more folders, up/down controls move through the grid one row at a time. Tapping a folder **drills down inside the panel** — a path bar with an up control, clickable breadcrumbs and a shortcut to the full library view — and pinned folders stay one tap away as chips.

### 🎨 Themes, Accents and Live Previews

CofreTabs ships **seven themes** — the original Dark and Light looks plus Blush, Obsidian, Porcelain, Lavender Dream and Midnight. The sidebar shows a compact preview chip for every theme (background, surface, text and accent colors) so you can see a theme before selecting it.

The selected theme applies to both the library and the injected panel and persists across launches. Until you choose a theme, CofreTabs defaults to your system preference.

Each theme also has an independent **accent color**: pick one of eight presets (Emerald, Ocean Blue, Rose Pink, Lavender, Amber, Crimson, Pearl, Turquoise), choose a custom color, or type a HEX value. Accents are stored **per theme** — Obsidian can keep a blue accent while Blush keeps lavender — and they drive primary buttons, links, focus rings, selected navigation and highlights. Derived accent shades guarantee readable contrast in every theme, and semantic colors (errors, warnings, success) are never overridden. **RESET** returns a theme to its original accent.

### 🏷️ Folder Colors, Icons and Emojis

Folders can be styled from the folder create/edit dialog: pick a color from the accessible palette (or a custom HEX), choose an emoji icon from the curated set (or type your own), or pick one of **20 graphical icons** from the icon grid (development, work, gaming, education, shopping, music, movies, photography, art, travel, fitness, finance, books, tools, personal, research, documents, entertainment, favorites, default). The customization applies everywhere the folder appears — sidebar, folder cards and rows, tab tags, move/edit menus and the injected panel — is stored with the folder in local storage, and survives backups. Only validated icon ids are ever rendered (no raw SVG/HTML), existing folders keep working unchanged, and folder colors are contrast-adjusted per theme.

### 📝 Editable Titles and Notes

Give saved pages useful context. Edit a noisy page title, add a note explaining why you saved something, or move an entry into another folder.

### 📦 Portable JSON Backups

Export active and trashed entries into a versioned JSON backup.

Import supports **merge** and **replace** modes, validates the entire file before writing, and reports duplicate and invalid entry counts.

Malformed files are rejected before any data is written. Newer, unknown schema versions are refused with an upgrade message.

Backups created by this version (schema v2) also carry the full organization: folder hierarchy, manual order, pins, colors/emojis/graphical icons, tags and their associations, reading status, Read Later, open-history metadata, smart-folder definitions and an appearance snapshot (applied only by a *replace* import). Older schema v1 files still import unchanged. Backups are created locally and do not leave your machine unless you move the exported file yourself.

See [`docs/BACKUP-FORMAT.md`](docs/BACKUP-FORMAT.md) for the format specification and [`docs/ORGANIZATION.md`](docs/ORGANIZATION.md) for the organization semantics.

### 🖥️ Retro Terminal Interface

A high-contrast, phosphor-green terminal-inspired interface — designed to feel like a small utility from a friendlier version of the 1990s.

The interface is scanline-free, keyboard-friendly, and aware of reduced-motion preferences. Status messages use accessible ARIA announcements instead of decorative confetti.

### 🖼️ No Remote Assets

Icons, CSS, and the Public Suffix List are bundled with the extension.

Saved favicons are retained only when the browser supplies an inline `data:image/*` payload. Otherwise, the interface draws a monogram.

CofreTabs does not fetch remote favicon URLs.

### 🔐 Minimal Permissions

CofreTabs requests only:

`activeTab` · `scripting`

It does not declare `tabs`, `history`, or `bookmarks` permissions. It requests no host permissions and has no automatically running content scripts.

See [Why these permissions?](#-privacy) for the explanation of each permission.

---

## 🖥️ Take a Look Inside

The screenshots below were captured from the real v1.3.0 build in headless Chromium, using the actual extension code with a local fixture page and demo data. Every frame shows a **different feature** in a **different theme or accent**, so no two look alike. No personal browsing data is shown. See [`docs/screenshots/README.md`](docs/screenshots/README.md) for capture details and [`docs/screenshots/showcase-verification.json`](docs/screenshots/showcase-verification.json) for the machine-readable checks.

### The library — dark theme

All saved pages with tag chips, reading-status pills and Read Later flags in the classic list view.

![CofreTabs v1.3.0 library in the dark theme with tags and reading status](docs/screenshots/library-v1.3.0.png)

### Nested folders — light theme

Breadcrumbs, the subfolder block and the expandable sidebar tree: Development → Godot / Python.

![CofreTabs v1.3.0 nested folders with breadcrumbs in the light theme](docs/screenshots/folders-nested-v1.3.0.png)

### Search and filters — Obsidian + Ocean Blue

Typed `documentation` combined with a `tag: documentation` filter chip — the same engine backs Grid, List and smart folders.

![CofreTabs v1.3.0 advanced search with a tag filter chip in the Obsidian theme](docs/screenshots/search-filters-v1.3.0.png)

### Bulk selection — Blush

Three pages selected; the contextual toolbar offers move, tag, status, favorites, Read Later, open and Trash as one action.

![CofreTabs v1.3.0 multi-selection with the bulk action toolbar in the Blush theme](docs/screenshots/bulk-selection-v1.3.0.png)

### Smart folder builder — Porcelain

Structured rules — tag has godot, favorite is yes — combined with AND/OR. Rules are data, never code.

![CofreTabs v1.3.0 custom smart folder builder in the Porcelain theme](docs/screenshots/smart-builder-v1.3.0.png)

### Edit dialog — Lavender Dream

Tags with suggestions, reading status and Read Later on the same editing surface.

![CofreTabs v1.3.0 edit dialog with tags and reading status in the Lavender theme](docs/screenshots/edit-dialog-v1.3.0.png)

### Graphical folder icons — Midnight

Twenty whitelisted SVG icons next to emoji and color — only validated ids are ever rendered.

![CofreTabs v1.3.0 graphical folder icon picker in the Midnight theme](docs/screenshots/folder-icons-v1.3.0.png)

### Undo — dark + custom pink accent

Every recoverable action offers UNDO in the toast — here over the card grid view.

![CofreTabs v1.3.0 undo notification over the grid view with a custom pink accent](docs/screenshots/undo-toast-v1.3.0.png)

### Injected panel — drill-down

Pinned chips, the folder path bar (↑ Development › Godot) and reading markers, synced to the library theme.

![CofreTabs v1.3.0 injected panel drilled into a folder with pinned chips](docs/screenshots/panel-drilldown-v1.3.0.png)

> Previous captures stay in [`docs/screenshots/`](docs/screenshots/): the v1.1.0 set (`*-v1.1.0.png`), the v1.0.0 originals (`panel.png`, `panel-saved.png`, `library.png`), plus the task-specific review folders.

---

## ⚡ The 30-second version

1. Build and load the unpacked extension using the instructions below.
2. Browse to a normal `http(s)` page.
3. Click the CofreTabs toolbar icon.
4. Review the page details and press **SAVE THIS TAB**.
5. Open the library to search, organize, edit, restore, or back up your collection.

> **No automatic saving.** Clicking the toolbar icon opens the panel; it does not save the page. The vault is written only after you explicitly press the save button. Success is shown only after IndexedDB confirms the write.

---

## 📥 Installation

CofreTabs supports Chromium-based browsers with Manifest V3: **Chrome 102+ · Edge 102+ · Brave · Vivaldi · Opera**.

### Requirements

- Node.js 20+ (tested on Node 24)
- npm
- A Chromium-based browser for loading and manual checks

### 1. Get the source

Clone or download the repository:

```sh
git clone https://github.com/MadalinWolf/CofreTabs.git
cd CofreTabs
```

Alternatively, download the repository ZIP from GitHub and extract it.

### 2. Build the extension

On Windows PowerShell:

```powershell
npm.cmd install
npm.cmd run build
```

On macOS or Linux:

```sh
npm install
npm run build
```

The build creates `dist/`, a validated copy of the runtime files. No bundler is involved.

If you prefer not to run Node.js, the repository root can also be loaded, but `dist/` is the supported build artifact.

### 3. Load it in your browser

**Chrome:** open `chrome://extensions`  
**Edge:** open `edge://extensions`  
**Brave:** open `brave://extensions`

Then:

1. Enable **Developer mode**.
2. Select **Load unpacked**.
3. Choose the `dist/` folder.
4. Pin CofreTabs to the toolbar.

### 4. Start saving

Open a normal web page and click the CofreTabs toolbar icon.

On restricted browser pages — such as `chrome://` pages, the Web Store, and PDF viewers — Chromium may block panel injection. CofreTabs opens the library instead and explains why the page could not be read. Nothing is saved automatically there either.

> **Windows note:** PowerShell may block the `npm.ps1` script because of the execution policy. Use `npm.cmd` as shown above.

---

## 🧭 Using CofreTabs

### Save the current tab

Click the toolbar icon. The panel shows the page title and hostname, the detected automatic folder, a warning if the exact URL is already active in the vault, and the **SAVE THIS TAB** button.

Press it once. The button enters a progress state while the write is in flight.

- **Success:** the panel confirms the save and offers **OPEN LIBRARY**.
- **Failure:** the panel reports the failure; it does not pretend the save succeeded.
- **Repeated clicks:** double-clicks and concurrent saves are rejected with a clear message.

A second toolbar click closes an already-open panel.

### Use the library

Open the library from the panel, the extension's details page, or the extension's own library page.

From there, you can search and sort the vault, open saved URLs, edit titles and notes, move tabs between folders, use Trash and recovery, add a URL manually if a page could not be injected, and export or import a backup.

### Backup format

Exports use:

- `format: "cofretabs-backup"`
- `schemaVersion: 1`

The file is plain UTF-8 JSON and includes folders, active tabs, and trashed tabs.

Import is **all-or-nothing**: a malformed file is rejected before anything is written. Newer, unknown schema versions are refused with an upgrade message.

See [`docs/BACKUP-FORMAT.md`](docs/BACKUP-FORMAT.md).

### Keyboard and accessibility

`Escape` closes the panel or an open dialog. Focus moves into the panel or dialog and returns when it closes.

Status messages use a polite live region; errors use an assertive one. Animations respect `prefers-reduced-motion: reduce`, and the save flow skips the decorative delay when reduced motion is requested.

---

## 🔒 Privacy

CofreTabs is designed around a local vault.

- **Storage:** saved tabs, folders, and notes live in IndexedDB in your browser profile.
- **Accounts:** no account or cloud vault is required.
- **Analytics:** no analytics or telemetry system is included in the documented extension design.
- **Remote assets:** the panel stylesheet, icons, and Public Suffix List are bundled with the extension.
- **Favicons:** no remote favicon URL is fetched; only an inline `data:image/*` favicon supplied by the browser may be retained.
- **Backups:** exports are created locally and downloaded by the browser.
- **Removal:** uninstalling the extension or clearing its extension data removes the local vault, so export a backup first if you want to keep your collection.

The extension's permissions are limited to `activeTab` and `scripting`; it declares no host permissions and no content scripts that run automatically.

Read the full policy in [`docs/PRIVACY.md`](docs/PRIVACY.md). A copy is also bundled at `src/library/privacy.html`.

### Why these permissions?

| Permission | Why it is needed |
|:--|:--|
| `activeTab` | Read the current tab's title and URL after you click the toolbar icon. |
| `scripting` | Inject the slide-over panel into the tab after you click. |

That's the declared permission list. The service worker uses the browser's tab API in response to toolbar clicks or panel interactions.

---

## ❓ FAQ

**Does CofreTabs sync between devices?**  
No. Use JSON export/import to move a vault manually.

**Does it save pages automatically?**  
No. Not on installation, toolbar click, or navigation. Only the explicit save button writes a tab record.

**Can it save `chrome://` pages?**  
No. Chromium blocks injection on restricted pages. CofreTabs opens the library with an explanation and a manual-add option for valid `http(s)` URLs.

**Why is my `github.io` site filed under GitHub Pages?**  
Only the ICANN section of the Public Suffix List is bundled. Private suffix rules are deliberately excluded, so shared platforms group together.

**What happens if I delete a folder?**  
Its active tabs move to Trash and lose their folder reference. Restoring a tab re-files it by domain if the folder no longer exists. Permanent deletion is available only from Trash and requires confirmation.

**Where is my data?**  
In IndexedDB inside your browser profile. There is no cloud copy. Export a backup before uninstalling or clearing extension data.

**Does the badge number include Trash?**  
No. It counts active entries only, capped visually at `999+`.

**Is favicon data sent anywhere?**  
CofreTabs does not fetch remote favicon URLs. It retains only inline `data:image/*` favicons supplied by the browser.

**Why can't I find CofreTabs in my browser's extension store?**  
The store listings are not currently published. Use the manual installation instructions until an official listing becomes available.

---

## 📦 Release Status

**Version in the source manifest and package metadata: `2.0.0`.**

| Item | Status |
|:--|:--|
| Source repository | ✅ Public |
| Current version | `2.0.0` |
| Price | ✅ Free (donations optional) |
| Chrome Web Store | Not published |
| Microsoft Edge Add-ons | Not published |
| GitHub Releases | ✅ [CofreTabs v2.0.0 — View release](https://github.com/MadalinWolf/CofreTabs/releases/tag/v2.0.0) |
| Previous releases | [v1.4.0](https://github.com/MadalinWolf/CofreTabs/releases/tag/v1.4.0) · [v1.3.0](https://github.com/MadalinWolf/CofreTabs/releases/tag/v1.3.0) · [v1.2.0](https://github.com/MadalinWolf/CofreTabs/releases/tag/v1.2.0) · [v1.1.0](https://github.com/MadalinWolf/CofreTabs/releases/tag/v1.1.0) · [v1.0.0](https://github.com/MadalinWolf/CofreTabs/releases/tag/v1.0.0) |

Store listing copy and submission preparation are documented in [`docs/STORE.md`](docs/STORE.md) and [`docs/STORE-LISTING.md`](docs/STORE-LISTING.md).

---

## 🛠️ Development

### Requirements

Node.js 20+ (tested on Node 24), npm, and a Chromium browser for manual checks.

On Windows PowerShell, `npm` may be blocked by the execution policy. Use `npm.cmd` or call Node directly.

### Commands

```powershell
npm.cmd install
npm.cmd test             # Run all unit and DOM tests
npm.cmd run test:verbose # Detailed test reporter
npm.cmd run build        # Validate and copy into dist/
npm.cmd run package      # Build and create a release ZIP + SHA-256
npm.cmd run icons        # Regenerate PNG icons from the pixel grid
npm.cmd run psl          # Refresh the bundled ICANN PSL snapshot
```

On macOS and Linux, use `npm` in place of `npm.cmd`.

### Project layout

```text
manifest.json              Manifest V3 entry point
src/background/             Service worker: toolbar, messages, badge
src/content/panel.js        Self-contained slide-over panel
src/library/                Library UI and bundled privacy page
src/storage/vault.js        IndexedDB vault, search, Trash, import/export
src/lib/                    URL/domain, PSL data, sanitisation, backup, format
src/styles/                 Terminal panel and library CSS
assets/icons/               Logo, favicon, and generated PNG icons
scripts/                    Build, package, ZIP, PSL, and icon tooling
tests/                      node:test suites
docs/                       Architecture, privacy, QA, store, backup, release docs
website/                    Static landing-page package
```

### Tests

The test suites use `fake-indexeddb` and `jsdom` to exercise the storage code and panel script without a real browser.

Run:

```sh
npm test
```

Coverage includes Public Suffix List/domain classification, URL normalization, schema validation, merge/replace import, Trash and folder deletion, duplicate handling, manual add, XSS-safe rendering, no-auto-save behavior, double-click rejection, truthful success/failure states, and accessible panel close handling.

A manual browser pass is still required for things jsdom cannot verify, including real toolbar injection, browser storage quotas, downloads, and visual rendering.

Use [`docs/QA-CHECKLIST.md`](docs/QA-CHECKLIST.md). The GitHub Actions workflow is located at `.github/workflows/ci.yml`.

### Build integrity checks

`scripts/build.mjs` checks the extension before building. Among other things, the build fails if:

- The manifest requests forbidden permissions or host permissions.
- An icon is missing or has the wrong pixel size.
- HTML contains inline scripts or event-handler attributes.
- Runtime code uses `eval`, `new Function`, `innerHTML =`, `document.write`, `chrome.storage`, or a remote `fetch`.
- A referenced file or ES module is missing.
- The build would write outside the repository.

Release ZIPs are created by a dependency-free ZIP implementation and verified by reading the archive back before the SHA-256 is reported.

---

## 🤝 Contributing

Bug reports, accessibility fixes, and focused pull requests are welcome.

Before contributing, read [`CONTRIBUTING.md`](CONTRIBUTING.md) and [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md).

For security issues, follow [`SECURITY.md`](SECURITY.md) instead of opening a public issue.

---

## ❤️ Support Independent Development

CofreTabs is an independent project created by **MadalinWolf**, and it's **free everywhere** — on GitHub, Gumroad, and every platform where it's available.

If CofreTabs helps you organize your browsing, you can support its continued development by starring the repository, sharing it with others, or making a voluntary contribution.

**All features are free for everyone.** Contributions are entirely optional, and supporters don't receive exclusive features or advantages.

| Support | Link |
|:--|:--|
| ⭐ Star the project | [GitHub Repository](https://github.com/MadalinWolf/CofreTabs) |
| 🐺 Follow the developer | [MadalinWolf on GitHub](https://github.com/MadalinWolf) |
| ❤️ GitHub Sponsors | [Become a Sponsor](https://github.com/sponsors/MadalinWolf) |
| 🛍️ Gumroad | [Download Free or Support Development](https://madalinwolf.gumroad.com/l/cofretabs) |
| ☕ Ko-fi | Coming soon |
| 🎮 itch.io | Coming soon |

> 💚 **Love CofreTabs?** A GitHub star, a recommendation, or an optional contribution helps keep independent development going. Thank you!

### 🐱 Help feed the Studio Cat

The Studio Cat has no understanding of software licensing, database integrity, or release engineering.

The Studio Cat does understand snacks.

Your support helps keep independent development, testing, documentation, and future improvements going.

*GitHub Sponsors and Gumroad are available for optional contributions. Ko-fi and itch.io are coming soon.*

---

## 🔗 Official Links

- 🐺 **Website:** [MadalinWolf](https://madwolfstudios.com/)
- 🌐 **CofreTabs page:** [madwolfstudios.com/cofretabs](https://madwolfstudios.com/projects/cofretabs)
- 💻 **Source code:** [GitHub Repository](https://github.com/MadalinWolf/CofreTabs)
- 📦 **Releases:** [GitHub Releases](https://github.com/MadalinWolf/CofreTabs/releases)
- 📝 **Privacy policy:** [`docs/PRIVACY.md`](docs/PRIVACY.md)
- 🛠️ **Contributing:** [`CONTRIBUTING.md`](CONTRIBUTING.md)
- 🔐 **Security reporting:** [`SECURITY.md`](SECURITY.md)
- 📋 **Store preparation:** [`docs/STORE.md`](docs/STORE.md) · [`docs/STORE-LISTING.md`](docs/STORE-LISTING.md)

---

## 📜 License

MIT © 2026 MadalinWolf. See [`LICENSE`](LICENSE).

Third-party notices: [`docs/THIRD-PARTY.md`](docs/THIRD-PARTY.md).

---

```console
┌─[ MADALINWOLF ]────────────────────────────────────────────────────┐
│                                                                    │
│   Thanks for using CofreTabs.                                      │
│                                                                    │
│   If this saved your tab sanity:                                   │
│     ★ star the project  → github.com/MadalinWolf/CofreTabs         │
│     → follow the creator → github.com/MadalinWolf                  │
│     ♥ support the work  → github.com/sponsors/MadalinWolf          │
│                                                                    │
│   Your tabs. Your vault. Your device.                              │
│   More experiments: https://madwolfstudios.com/                    │
│                                                                    │
└────────────────────────────────────────────────────────────────────┘
```
