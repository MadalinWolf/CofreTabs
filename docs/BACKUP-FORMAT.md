# Backup format (schema v4)

CofreTabs exports plain UTF-8 JSON. The file is created locally by the library
page and downloaded through the browser; nothing is uploaded.

**Schema history:** v1 was the original flat format (tabs + folders with
color/emoji). v2 (Organization Update) added folder hierarchy/order/pins/
icons, tags and their associations, reading metadata, smart-folder
definitions and an optional appearance snapshot. **v3** (Productivity
Update) adds workspaces, browsing sessions, language, internal shortcuts and
local activity counters. v1 and v2 files import unchanged — every new field
has a safe default — and files newer than the running build are rejected
with `INCOMPATIBLE_SCHEMA` instead of being partially loaded.

```json
{
  "format": "cofretabs-backup",
  "schemaVersion": 2,
  "app": {
    "name": "CofreTabs",
    "version": "1.4.0",
    "studio": "MadalinWolf"
  },
  "exportedAt": "2026-12-29T12:00:00.000Z",
  "counts": {
    "tabs": 2,
    "active": 1,
    "trashed": 1,
    "folders": 1,
    "tags": 1,
    "smartFolders": 1
  },
  "appearance": { "theme": "dark", "accents": {}, "density": "comfortable" },
  "folders": [
    {
      "id": "folder_example",
      "key": "github.com",
      "name": "GitHub",
      "type": "site",
      "color": null,
      "emoji": null,
      "icon": null,
      "parentId": null,
      "sortOrder": null,
      "pinned": false,
      "pinnedOrder": null,
      "createdAt": 1761000000000,
      "updatedAt": 1761000000000
    },
    {
      "id": "folder_example_sub",
      "key": "guides.example.com",
      "name": "Guides",
      "type": "custom",
      "color": "#3366ff",
      "emoji": null,
      "icon": "documents",
      "parentId": "folder_example",
      "sortOrder": 0,
      "pinned": true,
      "pinnedOrder": 0,
      "createdAt": 1761000000000,
      "updatedAt": 1761000000000
    }
  ],
  "tags": [
    { "id": "tag_example", "name": "documentation", "color": null, "createdAt": 1761000000000 }
  ],
  "smartFolders": [
    {
      "id": "smart_example",
      "name": "Python favorites",
      "match": "all",
      "conditions": [
        { "field": "tag", "operator": "has", "value": "python" },
        { "field": "favorite", "operator": "is", "value": true }
      ],
      "createdAt": 1761000000000
    }
  ],
  "tabs": [
    {
      "id": "tab_example",
      "title": "CofreTabs",
      "url": "https://github.com/MadalinWolf/CofreTabs",
      "hostname": "github.com",
      "folderId": "folder_example",
      "folderName": "GitHub",
      "faviconUrl": "",
      "note": "",
      "favorite": true,
      "tags": ["tag_example"],
      "sortOrder": null,
      "readingStatus": "unread",
      "readLater": false,
      "lastOpenedAt": null,
      "openedCount": null,
      "createdAt": 1761000000000,
      "updatedAt": 1761000000000,
      "deletedAt": null
    }
  ]
}
```

## Top-level fields

| Field | Required | Notes |
| --- | --- | --- |
| `format` | Recommended | If present, must be exactly `cofretabs-backup`. A missing value is tolerated for hand-written files. |
| `schemaVersion` | **Yes** | Positive integer. Supported: **1, 2, 3 and 4** (older files import with defaults for newer fields). Versions greater than 4 are rejected with `INCOMPATIBLE_SCHEMA`. |
| `app` | No | Informational only; ignored on import. |
| `exportedAt` | No | Informational ISO string; stored in import metadata only. |
| `counts` | No | Informational; recomputed on import. |
| `folders` | No | Array, defaults to `[]`. Maximum 10,000. |
| `tabs` | **Yes** | Array. Maximum 100,000. |
| `tags` | No | Array, defaults to `[]`. Maximum 5,000. |
| `smartFolders` | No | Array of definitions, defaults to `[]`. Maximum 500. |
| `appearance` | No | `{ theme, accents, density }`. Restored **only** by a `replace` import; ignored on merge. |
| `workspaces` | No | Array of workspace records, defaults to `[]`. Maximum 500. |
| `sessions` | No | Array of browsing-session snapshots, defaults to `[]`. Maximum 5,000. |
| `language` | No | `auto` / `en` / `es`. Restored fully by `replace`; a merge only fills it when unset. |
| `shortcuts` | No | Internal keyboard-shortcut map (validated; browser-managed shortcuts are not portable). |
| `activity` | No | Local activity counters (`sessionsSaved`, `sessionsRestored`, `tabsSavedBulk`, `bookmarksImported`). |

The whole file is limited to 80 MiB of text.

## Folder fields

| Field | Required | Behaviour |
| --- | --- | --- |
| `id` | No | Sanitized. Missing/duplicate ids are regenerated. Mapped to a local id on import. |
| `key` | No | Normalized hostname / grouping key. Falls back to `id` when absent. |
| `name` | **Yes** | Sanitized plain text, max 80 chars. Blank names are rejected. |
| `type` | No | `site` (default) or `custom`. |
| `color` / `emoji` / `icon` | No | Sanitized; `icon` must be a whitelisted id or becomes `null`. |
| `parentId` | No | Raw reference to another folder in the file. Remapped on import; dangling parents, self-parents, cycles and over-deep chains are repaired to the nearest valid ancestor (root) — never fatal. |
| `sortOrder` | No | Manual sibling order; `null` = natural order. |
| `pinned` / `pinnedOrder` | No | Pinned-folder reference state and manual pin order. |
| `createdAt` | No | Epoch ms; invalid values fall back to import time. |
| `updatedAt` | No | Epoch ms; falls back to `createdAt`. |

If a folder with the same `key` already exists in merge mode, the imported tabs
are attached to the existing folder and **its** hierarchy wins (imported
parent links are only applied to newly created folders). Duplicate display
names are disambiguated.

## Tag fields (v2)

| Field | Required | Behaviour |
| --- | --- | --- |
| `id` | No | Remapped on import; duplicate/missing ids are regenerated. |
| `name` | **Yes** | Normalized (trimmed, whitespace-collapsed, markup stripped, max 40 chars). Blank tags are skipped, duplicates are merged case-insensitively (first wins). |
| `color` | No | Optional `#rrggbb`. |
| `createdAt` | No | Epoch ms; falls back to import time. |

Tab `tags` arrays reference tag ids; unknown ids are dropped from the
association (never fatal, never affects the tab itself).

## Smart folder fields (v2)

| Field | Required | Behaviour |
| --- | --- | --- |
| `id` | No | Used to dedupe on merge; regenerated when missing/duplicated. |
| `name` | **Yes** | Max 60 chars. |
| `match` | No | `all` (default) or `any`. |
| `conditions` | **Yes** | Array of `{ field, operator, value }`, max 8. Validated against the structured rule schema — **invalid definitions are skipped**, never executed. |
| `createdAt` | No | Epoch ms; falls back to import time. |

On **merge**, only definitions whose ids are not already stored are appended;
on **replace**, the stored list is replaced by the file's list.

## Productivity fields (v3)

### Workspaces

`workspaces[]` records hold `{ id, name, description, color, emoji, icon,
tabIds[], folderIds[], createdAt, updatedAt }`. Membership arrays contain
**raw ids from the same file**; the importer remaps them to the ids of the
records it actually stored (tabs are matched by URL when a row was skipped as
a duplicate). Unknown references are dropped — never fatal.

### Sessions

`sessions[]` records hold `{ id, name, description, workspaceId, entries[],
createdAt, updatedAt }` where each entry is
`{ url, title, pinned, active, windowIndex }`. Invalid entries (non-http
schemes) are dropped; a session with no valid entries is skipped. The
`workspaceId` reference is remapped like workspace membership. Sessions are
URL snapshots only — no cookies, credentials or page state.

### Preferences

`language`, `shortcuts` and `activity` follow the appearance rule: a
**replace** import restores them, a **merge** import only fills keys that are
not set yet, so importing can never silently rewrite current preferences.

## Private Vault fields (v4)

A **complete backup** carries an optional top-level `privateVault` section.
An **ordinary backup omits it entirely** (protected records are never
exported as ordinary rows, and never as plaintext).

```jsonc
"privateVault": {
  "config": { /* vault crypto config: v, kdf {name,iterations,salt}, wrap {alg,iv,ct}, recovery?, createdAt, prefs */ },
  "tabs":    [ /* protected page rows: scrubbed plaintext + { privacy, encrypted:{v,alg,iv,ct} } */ ],
  "folders": [ /* protected folder rows, same shape */ ]
}
```

Rules:

- `config.kdf.iterations` is validated against hard bounds (500k–10M)
  **before** any derivation (malicious backups cannot cause KDF DoS).
- Every protected row must have `privacy: locked|ghost` and a
  structurally valid ciphertext record — anything else rejects the file.
- No plaintext master password, plaintext vault key or recovery secret is
  ever included.
- **Import policy:** the restore flow must prove the section decrypts
  (password unlock + sample-row decrypt) *before* writing anything. When
  the incoming `config` differs from the local vault, `merge` is refused
  with `PRIVATE_POLICY` (ciphertext under unknown keys is never mixed);
  only an explicit `replace` adopts the incoming vault. An ordinary
  (no-`privateVault`) replace import never deletes local protected rows.
- v1–v3 files (no `privateVault`) import unchanged.

## Tab fields

| Field | Required | Behaviour |
| --- | --- | --- |
| `id` | No | Sanitized. Missing/duplicate ids are regenerated (import never overwrites by id). |
| `url` | **Yes** | Must normalize to an absolute `http(s)` URL, max 8,000 chars. Anything else rejects the entire import. |
| `title` | No | Sanitized, max 300 chars. Falls back to hostname or URL. |
| `hostname` | No | Used as a fallback when classification fails; otherwise derived from the URL. |
| `folderId` | No | Mapped through the imported folder map when possible. |
| `folderName` | No | Used when no folder is mapped, otherwise the folder is created or looked up by domain. |
| `faviconUrl` | No | Only inline `data:image/*` values survive; everything else becomes `""`. |
| `note` | No | Sanitized plain text, max 4,000 chars. |
| `favorite` | No | `true` only when exactly `true`. |
| `tags` | No | Array of tag ids; unknown ids dropped. |
| `sortOrder` | No | Manual order index; `null` = natural. |
| `readingStatus` | No | `unread` / `in_progress` / `completed`; anything else becomes `unread`. |
| `readLater` | No | `true` only when exactly `true`. |
| `lastOpenedAt` | No | Epoch ms or `null` (unknown). |
| `openedCount` | No | Non-negative integer or `null` (unknown history — never treated as "never opened"). |
| `createdAt` / `updatedAt` | No | Epoch ms; invalid values fall back to import time. |
| `deletedAt` | No | `null`/missing = active. Valid epoch ms = Trash. |

## Validation

- Invalid JSON, a non-object root, a missing `tabs` array or a non-array
  `folders` field rejects the import.
- `schemaVersion` must be an integer ≥ 1. A version greater than
  **`BACKUP_SCHEMA_VERSION` (currently 2)** is rejected with
  `INCOMPATIBLE_SCHEMA` and a clear upgrade message; version 1 files import
  with defaults for every new field.
- A single invalid tab URL rejects the entire file (`INVALID_TAB_URL`). There is
  no partial import.
- Over-limit tab/folder/tag/smart-folder counts or file size are rejected before writing.
- Repairs (invalid hierarchy references, unknown tag ids, malformed smart
  rules) are applied per-record and never abort an otherwise-valid import;
  records that cannot be repaired are skipped individually or normalized to
  safe defaults.
- Validation runs before the IndexedDB write transaction; a rejected file
  changes nothing.

## Merge mode

Merge keeps existing data and adds imported records:

- Active duplicates are skipped when the normalized URL already exists as an
  **active** entry.
- Trashed duplicates are skipped only against existing **trashed** entries.
  A trashed import does not block an active entry with the same URL, and vice
  versa.
- Within the imported file itself, duplicates are still inserted; the vault's
  normal duplicate policy applies to future saves. (The UI reports imported and
  skipped counts for records skipped against the pre-existing vault.)
- Imported folder ids are remapped. Folder records are matched by `key`.
- Imported tabs always receive fresh local ids.

## Replace mode

Replace deletes all existing tabs and folders first, then imports the file. The
`removedExisting` count reports how many tab records were removed. Trash is
included in the export and therefore restored by a replace import.

## Restore behaviour

A tab exported from Trash returns to Trash (`deletedAt` preserved). Restoring it
later checks whether its original folder still exists. If not, CofreTabs files
it by its URL's registrable domain.

## Compatibility policy

- Additive fields may be added within a schema version; importers ignore
  unknown fields and default missing ones.
- Breaking shape changes require a new schema version and a migration path.
  Older importers must refuse newer versions (`INCOMPATIBLE_SCHEMA`) rather
  than guess or silently drop data; newer importers keep accepting older
  versions (v1 → v2 is fully supported).
- The app version is informational and does not gate import.

## Privacy reminder

Backups contain URLs, titles and notes and are **not encrypted**. Store them
accordingly. CofreTabs never uploads them.
