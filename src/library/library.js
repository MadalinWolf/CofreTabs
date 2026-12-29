/**
 * CofreTabs library page.
 *
 * Runs as an extension page, talks to IndexedDB directly, and opens saved
 * pages through chrome.tabs. All user-controlled strings are rendered with
 * textContent. No network requests are made.
 */
import { getVault } from '../storage/vault.js';
import { normalizeBackupData } from '../lib/backup.js';
import { compactUrl, parsePageUrl, safeHttpUrlForOpening } from '../lib/url.js';
import { formatDateTime, formatNumber, monogram, plural, relativeTime, fileTimestamp } from '../lib/format.js';
import {
  FAVORITES_FOLDER_ID,
  FOLDER_ICON_IDS,
  buildFolderIcon,
  folderIconSvg,
  folderType,
  isFavoritesFolder,
  normalizeFolderIcon,
} from '../lib/folders.js';
import {
  BUILT_IN_SMART_FOLDERS,
  READING_STATUS_LABELS,
  childrenOf,
  filterChipLabel,
  folderPath,
  normalizeTagName,
  operatorsForField,
  pathLabel,
  sanitizeHierarchy,
  SMART_CONDITION_FIELDS,
  validateParentMove,
  validateSmartDefinition,
} from '../lib/organize.js';
import { createUndoStack } from '../lib/undo.js';
import { applyTheme, normalizeTheme, persistTheme, readStoredTheme, resolveTheme, systemPrefersLight, toggleTheme } from '../lib/theme.js';
import {
  ACCENT_STORAGE_KEY,
  DENSITY_STORAGE_KEY,
  VIEW_STORAGE_KEY,
  deriveAccentVars,
  hasPref,
  normalizeHex,
  planAppearanceSync,
  readAccents,
  readDensity,
  readViewMode,
  readableOn,
  sanitizeAccentVars,
  THEME_BG,
  writeAccent,
  clearAccent,
  writeDensity,
  writeViewMode,
} from '../lib/appearance.js';
import { normalizeFolderEmoji } from '../lib/folders.js';
import { checkForUpdate, readUpdateState, writeUpdateState } from '../lib/update-check.js';
import { MSG } from '../lib/messages.js';

const PAGE_SIZE = 200;
const ALLOWED_VIEWS = new Set(['all', 'recent', 'folders', 'trash', 'folder', 'smart']);
const MAX_IMPORT_BYTES = 80 * 1024 * 1024;
const THEME_META_KEY = 'theme';
const DENSITY_META_KEY = 'density';
const ACCENTS_META_KEY = 'accents';

const vault = getVault();

const state = {
  view: 'all',
  folderId: null,
  query: '',
  sort: 'newest',
  limit: PAGE_SIZE,
  data: null,
  folders: [],
  stats: { active: 0, trashed: 0, folders: 0 },
  editingId: null,
  folderEditingId: null,
  folderDialogMode: 'rename',
  importRaw: null,
  importParsed: null,
  loading: false,
  loadSeq: 0,
  confirmResolve: null,
  toastTimer: 0,
  toastAction: null,
  searchTimer: 0,
  notice: null,
  prefill: null,
  theme: 'dark',
  density: 'comfortable',
  viewMode: 'list',
  accents: {},
  folderColor: '',
  folderEmoji: '',
  folderIcon: '',
  // Organization Update state
  expanded: new Set(),
  selection: { ids: new Set(), anchor: null },
  tags: [],
  smartDefs: [],
  smartId: null,
  filters: null,
  undo: null,
  confirmExtra: false,
  drag: null,
  version: '1.3.0',
};

const dom = {};
// Accent overrides applied to <html>; cleared/reapplied on every theme or
// accent change. Declared before init() runs (module-level TDZ).
let appliedAccentKeys = [];
const NOTICE_TEXT = {
  'restricted-page':
    'CofreTabs cannot inject its panel into browser-internal pages. Open a normal http(s) page and use the toolbar icon. Existing tabs are still available below.',
  'injection-failed':
    'The panel could not open on that page. You can add the page manually below; nothing has been saved automatically.',
  'panel-unavailable':
    'The local vault could not start the panel. Your library is still available below.',
  'panel-init-failed':
    'The panel could not read the current page. Nothing was saved. You can add the page manually.',
  'no-active-tab': 'No active tab was available when the toolbar icon was clicked.',
};

// ------------------------------------------------------------------- boot

cacheDom();
void init();

function cacheDom() {
  const ids = [
    'main',
    'view-kicker',
    'view-title',
    'search-input',
    'sort-select',
    'context-actions',
    'btn-add',
    'notice',
    'notice-text',
    'notice-actions',
    'notice-close',
    'update-banner',
    'update-text',
    'update-open',
    'update-dismiss',
    'result-count',
    'content',
    'load-more-wrap',
    'btn-load-more',
    'nav-count-all',
    'nav-count-folders',
    'nav-count-trash',
    'folder-count',
    'folder-list',
    'btn-new-folder',
    'theme-select',
    'theme-preview',
    'theme-chips',
    'accent-swatches',
    'accent-color',
    'accent-hex',
    'accent-reset',
    'accent-status',
    'toggle-view',
    'toggle-density',
    'dialog-folder-title',
    'folder-colors',
    'folder-emojis',
    'folder-color-custom',
    'folder-emoji-input',
    'folder-emoji-clear',
    'pinned-section',
    'pinned-list',
    'pinned-count',
    'tag-list',
    'tag-count',
    'smart-list',
    'btn-new-smart',
    'breadcrumbs',
    'filter-bar',
    'filter-chips',
    'filter-clear',
    'bulk-bar',
    'bulk-count',
    'bulk-actions',
    'bulk-clear',
    'folder-parent',
    'folder-icons',
    'edit-tag-chips',
    'edit-tag-input',
    'tag-suggestions',
    'edit-tag-add',
    'edit-status',
    'edit-readlater',
    'dialog-smart',
    'form-smart',
    'smart-name',
    'smart-conditions',
    'smart-add-condition',
    'smart-error',
    'smart-submit',
    'confirm-extra',
    'confirm-extra-check',
    'confirm-extra-label',
    'storage-line',
    'version-label',
    'btn-export',
    'btn-import',
    'dialog-add',
    'form-add',
    'add-url',
    'add-title',
    'add-error',
    'add-submit',
    'dialog-edit',
    'form-edit',
    'edit-url',
    'edit-title',
    'edit-folder',
    'edit-note',
    'edit-error',
    'edit-submit',
    'dialog-folder',
    'form-folder',
    'folder-name',
    'folder-hint',
    'folder-error',
    'folder-submit',
    'dialog-confirm',
    'confirm-title',
    'confirm-message',
    'confirm-ok',
    'confirm-cancel',
    'confirm-cancel-x',
    'dialog-import',
    'import-file',
    'import-preview',
    'import-mode-fieldset',
    'import-confirm-replace',
    'import-replace-check',
    'import-error',
    'import-submit',
    'toast',
    'toast-text',
    'toast-action',
  ];
  for (const id of ids) {
    dom[toCamel(id)] = document.getElementById(id);
  }
}

function toCamel(id) {
  return id.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
}

async function init() {
  try {
    state.version = chrome.runtime.getManifest().version;
    dom.versionLabel.textContent = `v${state.version}`;
  } catch {
    /* version label keeps its default */
  }

  initTheme();
  hydrateFromUrl();
  loadExpandedFolders();
  wireStaticEvents();
  initLayoutControls();
  initFolderStyleControls();

  dom.content.setAttribute('aria-busy', 'true');
  renderLoading();

  try {
    await vault.init();
    state.undo = createUndoStack();
    state.tags = (await vault.listTags().catch(() => [])) || [];
    state.smartDefs = await loadSmartDefs();
    await syncAppearance();
    await load({ resetLimit: true });
  } catch (error) {
    renderFatal(error);
  }
  renderNotice();
  void maybeShowUpdateBanner();
}

// -------------------------------------------------------------------- theme

function initTheme() {
  state.theme = resolveTheme(readStoredTheme(), systemPrefersLight());
  state.accents = readAccents();
  applyTheme(state.theme);
  applyAccentVars();
  updateThemeControls();
  updateAccentControls();
  dom.themeSelect?.addEventListener('change', () => void setTheme(dom.themeSelect.value));
  dom.themeChips?.querySelectorAll('.theme-chip').forEach((chip) => {
    chip.addEventListener('click', () => void setTheme(chip.dataset.theme));
  });
  dom.accentSwatches?.querySelectorAll('.accent-swatch').forEach((swatch) => {
    swatch.addEventListener('click', () => void setAccent(swatch.dataset.accent || ''));
  });
  dom.accentColor?.addEventListener('input', () => void setAccent(dom.accentColor.value));
  dom.accentHex?.addEventListener('input', () => {
    const raw = dom.accentHex.value.trim();
    if (!raw) return;
    const norm = normalizeHex(raw);
    if (norm) void setAccent(norm);
    else setAccentStatus('Invalid color — use a value like #64a9ff', true);
  });
  dom.accentHex?.addEventListener('blur', () => updateAccentControls());
  dom.accentReset?.addEventListener('click', () => void setAccent(''));
}

function updateThemeControls() {
  if (dom.themeSelect) dom.themeSelect.value = state.theme;
  if (dom.themePreview) dom.themePreview.dataset.theme = state.theme;
  dom.themeChips?.querySelectorAll('.theme-chip').forEach((chip) => {
    chip.setAttribute('aria-pressed', String(chip.dataset.theme === state.theme));
  });
}

// ------------------------------------------------------------------ accent

/** Applies the current theme's accent overrides as validated custom properties. */
function applyAccentVars() {
  const root = document.documentElement;
  for (const key of appliedAccentKeys) root.style.removeProperty(key);
  appliedAccentKeys = [];
  const accent = state.accents[state.theme] ?? null;
  const vars = sanitizeAccentVars(accent ? deriveAccentVars(accent, state.theme) : null);
  if (!vars) return;
  for (const [key, value] of Object.entries(vars)) {
    root.style.setProperty(key, value);
    appliedAccentKeys.push(key);
  }
}

function setAccentStatus(text, isError = false) {
  if (!dom.accentStatus) return;
  dom.accentStatus.textContent = text;
  if (isError) dom.accentStatus.setAttribute('data-error', 'true');
  else dom.accentStatus.removeAttribute('data-error');
}

function updateAccentControls() {
  const accent = state.accents[state.theme] ?? null;
  dom.accentSwatches?.querySelectorAll('.accent-swatch').forEach((swatch) => {
    swatch.setAttribute('aria-pressed', String((swatch.dataset.accent || null) === accent));
  });
  if (dom.accentColor && accent) dom.accentColor.value = accent;
  if (dom.accentHex && document.activeElement !== dom.accentHex) dom.accentHex.value = accent ?? '';
  setAccentStatus(accent ? `Custom accent ${accent}` : 'Theme default accent');
}

/** Sets or clears (empty = reset) the accent for the current theme only. */
async function setAccent(hex) {
  const raw = typeof hex === 'string' ? hex.trim() : '';
  const norm = raw ? normalizeHex(raw) : null;
  if (raw && !norm) {
    setAccentStatus('Invalid color — use a value like #64a9ff', true);
    return false;
  }
  if (norm) writeAccent(state.theme, norm);
  else clearAccent(state.theme);
  state.accents = readAccents();
  applyAccentVars();
  updateAccentControls();
  void shareAppearance();
  return true;
}

// ------------------------------------------------------------------ layout

function applyLayout() {
  const root = document.documentElement;
  root.setAttribute('data-density', state.density);
  root.setAttribute('data-viewmode', state.viewMode);
  if (dom.toggleDensity) {
    const compact = state.density === 'compact';
    dom.toggleDensity.setAttribute('aria-pressed', String(compact));
    const label = compact ? 'Switch to comfortable density' : 'Switch to compact density';
    dom.toggleDensity.title = label;
    dom.toggleDensity.setAttribute('aria-label', label);
  }
  if (dom.toggleView) {
    const grid = state.viewMode === 'grid';
    dom.toggleView.setAttribute('aria-pressed', String(grid));
    const label = grid ? 'Switch to list view' : 'Switch to grid view';
    dom.toggleView.title = label;
    dom.toggleView.setAttribute('aria-label', label);
  }
}

function initLayoutControls() {
  state.density = readDensity();
  state.viewMode = readViewMode();
  applyLayout();
  dom.toggleDensity?.addEventListener('click', () => {
    state.density = writeDensity(state.density === 'compact' ? 'comfortable' : 'compact');
    applyLayout();
    void shareAppearance();
  });
  dom.toggleView?.addEventListener('click', () => {
    state.viewMode = writeViewMode(state.viewMode === 'grid' ? 'list' : 'grid');
    applyLayout();
    renderContent();
  });
}

async function setTheme(theme) {
  const value = normalizeTheme(theme);
  if (!value) return;
  state.theme = applyTheme(value);
  persistTheme(value);
  updateThemeControls();
  applyAccentVars();
  updateAccentControls();
  await shareAppearance();
}

/**
 * Pushes the full appearance to the worker (which mirrors it to IndexedDB and
 * broadcasts to open panels). The worker is given a timeout: if it cannot
 * answer, the mirror is written directly instead of hanging forever — this is
 * the fix for the library/panel divergence reported on the owner's machine.
 */
function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('APPEARANCE_TIMEOUT')), ms);
  });
  Promise.resolve(promise).then(
    () => clearTimeout(timer),
    () => clearTimeout(timer),
  );
  return Promise.race([promise, timeout]);
}

function currentAppearance() {
  return { theme: state.theme, density: state.density, accents: readAccents() };
}

async function shareAppearance() {
  const appearance = currentAppearance();
  try {
    const response = await withTimeout(
      chrome.runtime.sendMessage({ type: MSG.THEME_CHANGED, ...appearance }),
      2500,
    );
    if (response && response.ok) return true;
  } catch {
    /* Worker unavailable or hung: fall through to the direct mirror write. */
  }
  try {
    await vault.setMeta(THEME_META_KEY, appearance.theme);
    await vault.setMeta(DENSITY_META_KEY, appearance.density);
    await vault.setMeta(ACCENTS_META_KEY, JSON.stringify(appearance.accents));
    return true;
  } catch {
    /* The library still keeps its local preference; nothing else is affected. */
    return false;
  }
}

/**
 * Startup reconciliation. Fresh reads only — never pushes stale in-memory
 * state (the old implementation could overwrite a just-chosen theme with the
 * value a still-initializing page had captured earlier). Direction is always
 * local -> meta, so no loop is possible.
 */
async function syncAppearance() {
  try {
    const localTheme = readStoredTheme();
    const localDensity = hasPref(DENSITY_STORAGE_KEY) ? readDensity() : null;
    const localAccents = hasPref(ACCENT_STORAGE_KEY) ? readAccents() : null;
    const [metaTheme, metaDensity, metaAccents] = await Promise.all([
      vault.getMeta(THEME_META_KEY).catch(() => null),
      vault.getMeta(DENSITY_META_KEY).catch(() => null),
      vault.getMeta(ACCENTS_META_KEY).catch(() => null),
    ]);
    const plan = planAppearanceSync({
      localTheme,
      localDensity,
      localAccents,
      metaTheme: normalizeTheme(metaTheme),
      metaDensity: typeof metaDensity === 'string' ? metaDensity : null,
      metaAccents: metaAccents ?? null,
    });
    if (plan.restore.theme) {
      state.theme = applyTheme(plan.restore.theme);
      persistTheme(plan.restore.theme);
      updateThemeControls();
    }
    if (plan.restore.density) {
      state.density = writeDensity(plan.restore.density);
    }
    if (plan.restore.accents) {
      for (const [theme, hex] of Object.entries(plan.restore.accents)) writeAccent(theme, hex);
      state.accents = readAccents();
    }
    applyLayout();
    applyAccentVars();
    updateAccentControls();
    if (plan.push) await shareAppearance();
  } catch {
    /* non-fatal */
  }
}

// ------------------------------------------------------------------- updates

/**
 * Asks the official GitHub releases feed (at most once every 12 hours)
 * whether a newer CofreTabs exists. Offline, rate-limited or malformed
 * responses are silent no-ops: the banner only appears for a verified newer
 * release, and installing it stays a manual, user-approved step on the
 * official release page.
 */
// -------------------------------------------------------- folder style ui

function initFolderStyleControls() {
  dom.folderColors?.querySelectorAll('.color-dot').forEach((dot) => {
    dot.addEventListener('click', () => {
      state.folderColor = dot.dataset.color || '';
      updateFolderStyleControls();
    });
  });
  dom.folderColorCustom?.addEventListener('input', () => {
    const norm = normalizeHex(dom.folderColorCustom.value);
    if (norm) {
      state.folderColor = norm;
      updateFolderStyleControls();
    }
  });
  dom.folderEmojis?.querySelectorAll('.emoji-dot').forEach((dot) => {
    dot.addEventListener('click', () => {
      state.folderEmoji = dot.dataset.emoji || '';
      updateFolderStyleControls();
    });
  });
  dom.folderEmojiInput?.addEventListener('input', () => {
    state.folderEmoji = dom.folderEmojiInput.value;
    updateFolderStyleControls({ skipEmojiInput: true });
  });
  dom.folderEmojiInput?.addEventListener('blur', () => {
    state.folderEmoji = normalizeFolderEmoji(dom.folderEmojiInput.value) || '';
    updateFolderStyleControls();
  });
  dom.folderEmojiClear?.addEventListener('click', () => {
    state.folderEmoji = '';
    updateFolderStyleControls();
    dom.folderEmojiInput?.focus();
  });
}

function updateFolderStyleControls(options = {}) {
  dom.folderColors?.querySelectorAll('.color-dot').forEach((dot) => {
    const active = (dot.dataset.color || '') === (state.folderColor || '');
    dot.classList.toggle('is-active', active);
    dot.setAttribute('aria-pressed', String(active));
  });
  if (dom.folderColorCustom && document.activeElement !== dom.folderColorCustom && state.folderColor) {
    dom.folderColorCustom.value = state.folderColor;
  }
  dom.folderEmojis?.querySelectorAll('.emoji-dot').forEach((dot) => {
    const active = (dot.dataset.emoji || '') === (state.folderEmoji || '');
    dot.classList.toggle('is-active', active);
    dot.setAttribute('aria-pressed', String(active));
  });
  if (!options.skipEmojiInput && dom.folderEmojiInput && document.activeElement !== dom.folderEmojiInput) {
    dom.folderEmojiInput.value = state.folderEmoji || '';
  }
}

async function maybeShowUpdateBanner() {
  let result;
  try {
    result = await checkForUpdate({ currentVersion: state.version });
  } catch {
    return;
  }
  if (!result?.updateAvailable || !result.version) return;
  showUpdateBanner(result);
}

function showUpdateBanner({ version, url }) {
  dom.updateText.textContent =
    `CofreTabs v${version} is available — you have v${state.version}. ` +
    'Updates install from the official GitHub release page: download the release ZIP and load it unpacked.';
  dom.updateOpen.href = url;
  dom.updateBanner.hidden = false;
  dom.updateBanner.dataset.version = version;
}

function dismissUpdateBanner() {
  const version = dom.updateBanner?.dataset?.version || '';
  dom.updateBanner.hidden = true;
  if (version) {
    const current = readUpdateState();
    writeUpdateState({ ...current, dismissedVersion: version });
  }
}

function hydrateFromUrl() {
  let params;
  try {
    params = new URLSearchParams(location.search);
  } catch {
    params = new URLSearchParams();
  }

  const view = params.get('view');
  if (view && ALLOWED_VIEWS.has(view)) state.view = view;
  const folder = params.get('folder');
  if (folder) {
    state.folderId = folder;
    state.view = 'folder';
  }
  const smart = params.get('sf');
  if (smart && state.view === 'smart') state.smartId = smart.slice(0, 100);
  const query = params.get('q');
  if (query) state.query = query.slice(0, 200);

  try {
    const savedSort = localStorage.getItem('cofretabs.sort');
    if (['newest', 'oldest', 'title', 'folder'].includes(savedSort)) state.sort = savedSort;
  } catch {
    /* storage may be unavailable in private contexts */
  }

  state.notice = params.get('notice');
  const prefillUrl = parsePageUrl(params.get('prefillUrl') || '');
  if (prefillUrl) {
    state.prefill = {
      url: prefillUrl.href,
      title: (params.get('prefillTitle') || '').slice(0, 200),
    };
  }

  dom.searchInput.value = state.query;
  dom.sortSelect.value = state.sort;
}

function wireStaticEvents() {
  document.querySelectorAll('.nav-item[data-view]').forEach((button) => {
    button.addEventListener('click', () => {
      const view = button.getAttribute('data-view');
      if (!view) return;
      navigate(view);
    });
  });

  dom.searchInput.addEventListener('input', onSearchInput);
  dom.sortSelect.addEventListener('change', () => {
    state.sort = dom.sortSelect.value;
    try {
      localStorage.setItem('cofretabs.sort', state.sort);
    } catch {
      /* non-fatal */
    }
    void load({ resetLimit: true });
  });

  dom.btnAdd.addEventListener('click', () => openAddDialog(state.prefill));
  dom.btnNewFolder.addEventListener('click', () => openFolderCreate());
  dom.btnLoadMore.addEventListener('click', () => {
    state.limit += PAGE_SIZE;
    void load({ resetLimit: false });
  });

  dom.updateDismiss.addEventListener('click', () => dismissUpdateBanner());
  dom.updateOpen.addEventListener('click', () => {
    // Let the link navigate; the dismissal keeps the banner from returning
    // for this same release.
    dismissUpdateBanner();
  });

  dom.btnExport.addEventListener('click', () => void exportBackup());
  dom.btnImport.addEventListener('click', openImportDialog);
  dom.importFile.addEventListener('change', () => void readImportFile());
  dom.importSubmit.addEventListener('click', () => void runImport());
  dom.importReplaceCheck.addEventListener('change', updateImportSubmitState);
  document.querySelectorAll('input[name="import-mode"]').forEach((radio) => {
    radio.addEventListener('change', () => {
      const replace = getImportMode() === 'replace';
      dom.importConfirmReplace.hidden = !replace;
      if (!replace) dom.importReplaceCheck.checked = false;
      updateImportSubmitState();
    });
  });

  dom.content.addEventListener('click', onContentClick);
  dom.folderList.addEventListener('click', onSidebarFolderClick);
  dom.noticeClose.addEventListener('click', dismissNotice);

  // Pinned section: unpin buttons take priority, otherwise navigate.
  dom.pinnedList.addEventListener('click', (event) => {
    const action = event.target instanceof Element ? event.target.closest('[data-action]') : null;
    if (action?.getAttribute('data-action') === 'unpin-folder') {
      void togglePin(action.getAttribute('data-folder-id') || '');
      return;
    }
    const folderId =
      event.target instanceof Element ? event.target.closest('[data-folder-id]')?.getAttribute('data-folder-id') : null;
    if (folderId) navigate('folder', folderId);
  });

  // Tag list: filter / rename / delete.
  dom.tagList.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target.closest('[data-action]') : null;
    if (!target) return;
    const action = target.getAttribute('data-action');
    const tagId = target.getAttribute('data-tag-id') || '';
    if (action === 'filter-tag') toggleTagFilter(tagId);
    else if (action === 'rename-tag') void startTagRename(tagId);
    else if (action === 'delete-tag') void deleteTagFlow(tagId);
  });

  // Smart folder list: open / delete.
  dom.smartList.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target.closest('[data-action]') : null;
    if (!target) return;
    const action = target.getAttribute('data-action');
    const smartId = target.getAttribute('data-smart-id') || '';
    if (action === 'open-smart') openSmart(smartId);
    else if (action === 'delete-smart') void deleteSmartFolder(smartId);
  });

  // Filter chips + bulk bar.
  dom.filterChips.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target.closest('[data-action]') : null;
    if (target?.getAttribute('data-action') === 'remove-filter') {
      removeFilter(target.getAttribute('data-filter-key') || '', target.getAttribute('data-filter-value') || '');
    }
  });
  dom.filterClear.addEventListener('click', clearFilters);
  dom.bulkClear.addEventListener('click', clearSelection);
  dom.bulkActions.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target.closest('[data-bulk]') : null;
    if (!target) return;
    const action = target.getAttribute('data-bulk');
    if (action === 'move') return; // the select handles moves on change
    void onBulkAction(action);
  });

  // Smart folder builder.
  dom.btnNewSmart.addEventListener('click', openSmartDialog);
  dom.smartAddCondition.addEventListener('click', () => addConditionRow());
  dom.formSmart.addEventListener('submit', onSmartSubmit);

  // Edit dialog tag entry.
  dom.editTagAdd.addEventListener('click', () => void addEditTagFromInput());
  dom.editTagInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      void addEditTagFromInput();
    }
  });

  // Graphical icon picker inside the folder dialog.
  dom.folderIcons.addEventListener('click', (event) => {
    const button = event.target instanceof Element ? event.target.closest('.folder-icon-btn') : null;
    if (!button) return;
    state.folderIcon = button.getAttribute('data-icon') || '';
    updateFolderIconSelection();
  });

  // Escape clears the selection (unless a dialog or inline editor owns focus).
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (document.querySelector('dialog[open]')) return;
    if (state.selection.ids.size) {
      event.preventDefault();
      clearSelection();
    }
  });

  document.querySelectorAll('[data-close-dialog]').forEach((button) => {
    button.addEventListener('click', () => button.closest('dialog')?.close());
  });

  dom.formAdd.addEventListener('submit', onAddSubmit);
  dom.formEdit.addEventListener('submit', onEditSubmit);
  dom.formFolder.addEventListener('submit', onFolderSubmit);
  dom.dialogEdit.addEventListener('close', () => {
    hideError(dom.editError);
    state.editingId = null;
  });
  dom.dialogFolder.addEventListener('close', () => {
    hideError(dom.folderError);
    state.folderEditingId = null;
  });

  dom.confirmOk.addEventListener('click', () => resolveConfirm(true));
  dom.confirmCancel.addEventListener('click', () => resolveConfirm(false));
  dom.confirmCancelX.addEventListener('click', () => resolveConfirm(false));
  dom.dialogConfirm.addEventListener('close', () => resolveConfirm(false, true));
  dom.dialogImport.addEventListener('close', resetImportDialog);

  dom.toastAction.addEventListener('click', async () => {
    const action = state.toastAction;
    hideToast();
    if (typeof action === 'function') {
      try {
        await action();
      } catch {
        showToast('That action could not be completed.', { tone: 'error' });
      }
    }
  });

  wireDragEvents();
}

// ------------------------------------------------------------------ loading

async function load({ resetLimit = false } = {}) {
  if (resetLimit) state.limit = PAGE_SIZE;
  const seq = ++state.loadSeq;
  state.loading = true;
  dom.content.setAttribute('aria-busy', 'true');

  try {
    const data = await vault.getLibrary({
      view: state.view === 'folder' ? 'folder' : state.view,
      folderId: state.folderId,
      query: state.query,
      sort: state.sort,
      limit: state.limit,
      filters: state.filters,
      smart: currentSmart(),
    });
    if (seq !== state.loadSeq) return;

    if (state.view === 'folder' && !data.folders.some((folder) => folder.id === state.folderId)) {
      state.view = 'all';
      state.folderId = null;
      await load({ resetLimit: true });
      return;
    }

    state.data = data;
    state.folders = data.folders;
    state.stats = data.stats;
    // Keep selection consistent with the visible result set (Task010): ids
    // that no longer exist or are filtered out are dropped.
    if (state.selection.ids.size) {
      const visible = new Set((data.items || []).map((entry) => entry.id));
      for (const id of [...state.selection.ids]) {
        if (!visible.has(id)) state.selection.ids.delete(id);
      }
    }
    renderAll();
  } catch (error) {
    if (seq !== state.loadSeq) return;
    renderFatal(error);
  } finally {
    if (seq === state.loadSeq) {
      state.loading = false;
      dom.content.setAttribute('aria-busy', 'false');
    }
  }
}

function currentSmart() {
  if (state.view !== 'smart' || !state.smartId) return null;
  if (BUILT_IN_SMART_FOLDERS.some((def) => def.id === state.smartId)) return { builtIn: state.smartId };
  const definition = state.smartDefs.find((def) => def.id === state.smartId);
  return definition ? { definition } : null;
}

function navigate(view, folderId = null) {
  state.view = ALLOWED_VIEWS.has(view) ? view : 'all';
  state.folderId = state.view === 'folder' ? folderId : null;
  if (state.view !== 'smart') state.smartId = null;
  state.limit = PAGE_SIZE;
  clearSelection();
  if (state.view === 'folders' && state.query) {
    state.query = '';
    dom.searchInput.value = '';
  }
  void load({ resetLimit: true });
}

function renderLoading() {
  const wrap = h('div', { class: 'empty', id: 'loading-state' }, [
    h('div', { class: 'empty-mark', text: '>_' }),
    h('h2', { text: 'READING LOCAL VAULT...' }),
    h('p', { text: 'Opening your IndexedDB vault. Nothing leaves this device.' }),
  ]);
  dom.content.replaceChildren(wrap);
}

function renderFatal(error) {
  const message =
    error && typeof error.message === 'string' && error.message
      ? error.message
      : 'The local vault could not be opened.';
  const wrap = h('div', { class: 'empty' }, [
    h('div', { class: 'empty-mark', text: '[ ! ]' }),
    h('h2', { text: 'VAULT UNAVAILABLE' }),
    h('p', { text: message }),
    h('p', {
      class: 'empty-hint',
      text: 'IndexedDB may be disabled by your browser policy. Nothing has been sent anywhere.',
    }),
    h('div', { class: 'empty-actions' }, [
      h('button', {
        class: 'btn btn-primary',
        type: 'button',
        onclick: () => location.reload(),
      }, [document.createTextNode('> RETRY')]),
    ]),
  ]);
  dom.content.replaceChildren(wrap);
  dom.content.setAttribute('aria-busy', 'false');
  dom.btnAdd.disabled = true;
  dom.btnExport.disabled = true;
  dom.btnImport.disabled = true;
}

function renderNotice() {
  if (!state.notice) {
    dom.notice.hidden = true;
    return;
  }
  const message = NOTICE_TEXT[state.notice] || 'CofreTabs opened the library as a fallback.';
  dom.noticeText.textContent = message;
  dom.noticeActions.replaceChildren();

  if (state.prefill) {
    dom.noticeActions.append(
      h('button', {
        class: 'btn btn-primary',
        type: 'button',
        onclick: () => openAddDialog(state.prefill),
      }, [document.createTextNode('> ADD THIS PAGE')]),
    );
  }
  dom.noticeActions.append(
    h('button', {
      class: 'btn btn-ghost',
      type: 'button',
      onclick: () => navigate('all'),
    }, [document.createTextNode('OPEN ALL TABS')]),
  );
  dom.notice.hidden = false;
}

function dismissNotice() {
  state.notice = null;
  state.prefill = null;
  dom.notice.hidden = true;
  syncUrl();
}

// --------------------------------------------------------------- rendering

function renderAll() {
  renderNav();
  renderPinned();
  renderSidebarFolders();
  renderTags();
  renderSmart();
  renderHeader();
  renderContent();
  renderCounts();
  syncUrl();
}

function renderNav() {
  document.querySelectorAll('.nav-item[data-view]').forEach((button) => {
    const view = button.getAttribute('data-view');
    const active = view === state.view || (view === 'folders' && state.view === 'folder');
    if (active) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });

  dom.navCountAll.textContent = formatNumber(state.stats.active);
  dom.navCountFolders.textContent = formatNumber(state.stats.folders);
  dom.navCountTrash.textContent = formatNumber(state.stats.trashed);
  dom.folderCount.textContent = formatNumber(state.stats.folders);
}

function renderSidebarFolders() {
  dom.folderList.replaceChildren();
  const roots = childrenOf(state.folders, null);
  if (!roots.length) {
    dom.folderList.append(h('span', { class: 'folder-empty', text: 'folders appear when you save a page.' }));
    return;
  }
  for (const node of renderFolderNodes(roots, 0)) dom.folderList.append(node);
}

/** Recursive tree rows for the sidebar; expansion is persisted. */
function renderFolderNodes(folders, depth) {
  const nodes = [];
  for (const folder of folders) {
    const virtual = isFavoritesFolder(folder);
    const kids = virtual ? [] : childrenOf(state.folders, folder.id);
    const expanded = state.expanded.has(folder.id);
    const active = state.view === 'folder' && state.folderId === folder.id;

    const toggle = kids.length
      ? h('button', {
          class: 'folder-toggle',
          type: 'button',
          'aria-expanded': expanded ? 'true' : 'false',
          'aria-label': `${expanded ? 'Collapse' : 'Expand'} ${folder.name}`,
          text: expanded ? '▾' : '▸',
          onclick: (event) => {
            event.stopPropagation();
            toggleFolderExpanded(folder.id);
          },
        })
      : h('span', { class: 'folder-toggle folder-toggle-leaf', 'aria-hidden': 'true', text: '·' });

    const open = h('button', {
      class: 'folder-link',
      type: 'button',
      'data-folder-id': folder.id,
      title: `${pathLabel(state.folders, folder.id)} — ${folder.count} ${plural(folder.count, 'tab')}`,
    }, [
      buildFolderIcon(folder, 13),
      h('span', { class: 'folder-link-name', text: folder.name }),
      h('span', { class: 'folder-link-count', text: formatNumber(folder.count) }),
    ]);
    if (active) open.setAttribute('data-active', 'true');
    if (virtual) open.setAttribute('data-favorites', 'true');
    applyFolderAccent(open, folder.id);

    const row = h('div', { class: 'folder-node', 'data-folder-id': folder.id }, [toggle, open]);
    row.dataset.depth = String(depth);
    if (folder.pinned) row.setAttribute('data-pinned', 'true');
    nodes.push(row);

    if (expanded && kids.length) nodes.push(...renderFolderNodes(kids, depth + 1));
  }
  return nodes;
}

function toggleFolderExpanded(id) {
  if (state.expanded.has(id)) state.expanded.delete(id);
  else state.expanded.add(id);
  try {
    localStorage.setItem('cofretabs.expanded', JSON.stringify([...state.expanded]));
  } catch {
    /* non-fatal */
  }
  renderSidebarFolders();
}

function loadExpandedFolders() {
  try {
    const raw = localStorage.getItem('cofretabs.expanded');
    const parsed = raw ? JSON.parse(raw) : [];
    state.expanded = new Set(Array.isArray(parsed) ? parsed.filter((id) => typeof id === 'string') : []);
  } catch {
    state.expanded = new Set();
  }
}

function renderPinned() {
  const pinned = state.folders
    .filter((folder) => folder.pinned === true)
    .sort((a, b) => (a.pinnedOrder ?? 0) - (b.pinnedOrder ?? 0));
  dom.pinnedSection.hidden = pinned.length === 0;
  dom.pinnedCount.textContent = formatNumber(pinned.length);
  dom.pinnedList.replaceChildren();
  for (const folder of pinned) {
    const active = state.view === 'folder' && state.folderId === folder.id;
    const open = h('button', {
      class: 'folder-link',
      type: 'button',
      'data-folder-id': folder.id,
      title: `${pathLabel(state.folders, folder.id)} — ${folder.count} ${plural(folder.count, 'tab')}`,
    }, [
      buildFolderIcon(folder, 13),
      h('span', { class: 'folder-link-name', text: folder.name }),
      h('span', { class: 'folder-link-count', text: formatNumber(folder.count) }),
    ]);
    if (active) open.setAttribute('data-active', 'true');
    applyFolderAccent(open, folder.id);
    const unpin = h('button', {
      class: 'folder-pin is-pinned',
      type: 'button',
      'data-action': 'unpin-folder',
      'data-folder-id': folder.id,
      'aria-label': `Unpin ${folder.name}`,
      title: 'Unpin',
      text: '⚑',
    });
    dom.pinnedList.append(h('div', { class: 'folder-node', 'data-folder-id': folder.id, 'data-pinned': 'true' }, [open, unpin]));
  }
}

function renderTags() {
  dom.tagCount.textContent = formatNumber(state.tags.length);
  dom.tagList.replaceChildren();
  if (!state.tags.length) {
    dom.tagList.append(h('span', { class: 'folder-empty', text: 'add tags from a tab’s EDIT dialog.' }));
    return;
  }
  const activeTags = state.filters?.tags || [];
  for (const tag of state.tags) {
    const row = h('div', { class: 'tag-node' }, [
      h('button', {
        class: 'tag-row',
        type: 'button',
        'data-action': 'filter-tag',
        'data-tag-id': tag.id,
        title: `Filter by ${tag.name}`,
      }, [
        h('span', { class: 'tag-dot', 'aria-hidden': 'true' }),
        h('span', { class: 'tag-name', text: tag.name }),
        h('span', { class: 'tag-count', text: formatNumber(tag.count) }),
      ]),
      h('button', {
        class: 'tag-mini',
        type: 'button',
        'data-action': 'rename-tag',
        'data-tag-id': tag.id,
        'aria-label': `Rename ${tag.name}`,
        title: 'Rename',
        text: '✎',
      }),
      h('button', {
        class: 'tag-mini',
        type: 'button',
        'data-action': 'delete-tag',
        'data-tag-id': tag.id,
        'aria-label': `Delete ${tag.name}`,
        title: 'Delete',
        text: '×',
      }),
    ]);
    if (activeTags.includes(tag.id)) row.setAttribute('data-active', 'true');
    if (tag.color) row.style.setProperty('--tag-accent', tag.color);
    dom.tagList.append(row);
  }
}

function renderSmart() {
  dom.smartList.replaceChildren();
  const rows = [
    ...BUILT_IN_SMART_FOLDERS.map((def) => ({ ...def, builtin: true })),
    ...state.smartDefs.map((def) => ({ ...def, builtin: false })),
  ];
  if (!rows.length) {
    dom.smartList.append(h('span', { class: 'folder-empty', text: 'smart folders appear here.' }));
    return;
  }
  for (const def of rows) {
    const active = state.view === 'smart' && state.smartId === def.id;
    const open = h('button', {
      class: 'smart-row',
      type: 'button',
      'data-action': 'open-smart',
      'data-smart-id': def.id,
      title: def.description || def.name,
    }, [
      h('span', { class: 'smart-glyph', 'aria-hidden': 'true', text: '⚡' }),
      h('span', { class: 'tag-name', text: def.name }),
    ]);
    if (active) open.setAttribute('data-active', 'true');
    const children = [open];
    if (!def.builtin) {
      children.push(
        h('button', {
          class: 'tag-mini',
          type: 'button',
          'data-action': 'delete-smart',
          'data-smart-id': def.id,
          'aria-label': `Delete smart folder ${def.name}`,
          title: 'Delete smart folder (never deletes pages)',
          text: '×',
        }),
      );
    }
    dom.smartList.append(h('div', { class: 'tag-node' }, children));
  }
}

function renderHeader() {
  const folder = currentFolder();
  let title = 'ALL TABS';
  let kicker = 'VAULT / ALL';
  if (state.query) {
    title = 'SEARCH RESULTS';
    kicker = `VAULT / SEARCH`;
  } else if (state.view === 'recent') {
    title = 'RECENTLY SAVED';
    kicker = 'VAULT / RECENT';
  } else if (state.view === 'folders') {
    title = 'WEBSITE FOLDERS';
    kicker = 'VAULT / FOLDERS';
  } else if (state.view === 'trash') {
    title = 'TRASH';
    kicker = 'VAULT / TRASH';
  } else if (state.view === 'smart') {
    const smartName = currentSmartName();
    title = smartName.toUpperCase();
    kicker = 'VAULT / SMART';
  } else if (state.view === 'folder') {
    title = folder?.name || 'FOLDER';
    kicker = 'VAULT / FOLDER';
    if (isFavoritesFolder(folder)) {
      title = 'FAVORITES';
      kicker = 'VAULT / FAVORITES';
    }
  }

  dom.viewKicker.textContent = kicker;
  dom.viewTitle.textContent = title;
  document.title = `CofreTabs — ${title}`;
  dom.viewKicker.title = kicker;

  const sortWrap = dom.sortSelect.closest('.sort-wrap');
  if (sortWrap) sortWrap.hidden = state.view === 'folders';

  dom.contextActions.replaceChildren();
  if (state.view === 'trash' && state.stats.trashed > 0) {
    dom.contextActions.append(
      h('button', {
        class: 'btn btn-danger',
        type: 'button',
        id: 'btn-empty-trash',
        onclick: () => void emptyTrash(),
      }, [document.createTextNode('EMPTY TRASH')]),
    );
  }
  if (state.view === 'folders') {
    dom.contextActions.append(actionButton('> NEW FOLDER', () => openFolderCreate(), 'btn-ghost'));
  }
  if (state.view === 'folder' && folder && !isFavoritesFolder(folder)) {
    dom.contextActions.append(
      h('button', {
        class: 'btn btn-ghost',
        type: 'button',
        onclick: () => openFolderRename(folder),
      }, [document.createTextNode('EDIT FOLDER')]),
      h('button', {
        class: 'btn btn-danger',
        type: 'button',
        onclick: () => void deleteFolder(folder),
      }, [document.createTextNode('DELETE FOLDER')]),
    );
  }

  renderBreadcrumbs();
  renderFilterBar();
  renderBulkBar();
}

function currentSmartName() {
  if (state.view !== 'smart' || !state.smartId) return 'Smart';
  const builtIn = BUILT_IN_SMART_FOLDERS.find((def) => def.id === state.smartId);
  if (builtIn) return builtIn.name;
  const custom = state.smartDefs.find((def) => def.id === state.smartId);
  return custom ? custom.name : 'Smart';
}

function breadcrumbLink(label, onClick) {
  return h('button', { class: 'crumb', type: 'button', onclick: onClick, text: label });
}

function renderBreadcrumbs() {
  const el = dom.breadcrumbs;
  const showFor = state.view === 'folder' || state.view === 'folders';
  el.replaceChildren();
  el.hidden = !showFor;
  if (!showFor) return;

  const parts = [breadcrumbLink('FOLDERS', () => navigate('folders'))];
  if (state.view === 'folder' && state.folderId) {
    if (state.folderId === FAVORITES_FOLDER_ID) {
      parts.push(h('span', { class: 'crumb-current', 'aria-current': 'page', text: 'Favorites' }));
    } else {
      const chain = folderPath(state.folders, state.folderId);
      chain.forEach((entry, index) => {
        if (index < chain.length - 1) {
          parts.push(breadcrumbLink(entry.name, () => navigate('folder', entry.id)));
        } else {
          parts.push(h('span', { class: 'crumb-current', 'aria-current': 'page', text: entry.name }));
        }
      });
    }
  } else {
    parts[0] = h('span', { class: 'crumb-current', 'aria-current': 'page', text: 'FOLDERS' });
  }

  const nodes = [];
  parts.forEach((part, index) => {
    if (index > 0) nodes.push(h('span', { class: 'crumb-sep', 'aria-hidden': 'true', text: '›' }));
    nodes.push(part);
  });
  el.append(...nodes);
}

function activeFilterEntries() {
  const out = [];
  if (!state.filters) return out;
  const f = state.filters.filters || {};
  for (const tagId of f.tags || []) {
    const tag = state.tags.find((candidate) => candidate.id === tagId);
    out.push({ key: 'tags', value: tagId, label: `tag: ${tag ? tag.name : tagId}` });
  }
  const simple = [
    ['domain', f.domain],
    ['folder', f.folder],
    ['favorite', f.favorite],
    ['readLater', f.readLater],
    ['status', f.status],
    ['hasNotes', f.hasNotes],
    ['savedWithinDays', f.savedWithinDays],
    ['openedWithinDays', f.openedWithinDays],
  ];
  for (const [key, value] of simple) {
    if (value === null || value === undefined || value === '') continue;
    out.push({ key, value, label: filterChipLabel(key, value) });
  }
  return out;
}

function renderFilterBar() {
  const entries = activeFilterEntries();
  dom.filterBar.hidden = entries.length === 0;
  if (!entries.length) {
    dom.filterChips.replaceChildren();
    return;
  }
  dom.filterChips.replaceChildren();
  for (const entry of entries) {
    dom.filterChips.append(
      h('span', { class: 'filter-chip' }, [
        h('span', { text: entry.label }),
        h('button', {
          type: 'button',
          'data-action': 'remove-filter',
          'data-filter-key': entry.key,
          'data-filter-value': String(entry.value ?? ''),
          'aria-label': `Remove filter ${entry.label}`,
          text: '×',
        }),
      ]),
    );
  }
}

function renderBulkBar() {
  const count = state.selection.ids.size;
  dom.bulkBar.hidden = count === 0;
  if (!count) {
    dom.bulkActions.replaceChildren();
    return;
  }
  dom.bulkCount.textContent = `${count} selected`;
  const actions = dom.bulkActions;
  actions.replaceChildren();

  if (state.view === 'trash') {
    actions.append(
      bulkButton('RESTORE', 'restore'),
      bulkButton('DELETE FOREVER', 'delete', 'btn btn-danger btn-small'),
    );
    return;
  }

  const moveSelect = h('select', {
    class: 'move-select bulk-move',
    id: 'bulk-move',
    'aria-label': 'Move selected tabs to a folder',
  }, [h('option', { value: '', text: 'Move to…' })]);
  for (const folder of state.folders.filter((candidate) => !isFavoritesFolder(candidate))) {
    moveSelect.append(h('option', { value: folder.id, text: folderOptionLabel(folder.id, pathLabel(state.folders, folder.id)) }));
  }
  moveSelect.addEventListener('change', () => {
    const target = moveSelect.value;
    moveSelect.value = '';
    if (target) void bulkMove(target);
  });

  const statusSelect = h('select', {
    class: 'move-select bulk-status',
    id: 'bulk-status',
    'aria-label': 'Set reading status for selected tabs',
  }, [h('option', { value: '', text: 'Status…' })]);
  for (const status of ['unread', 'in_progress', 'completed']) {
    statusSelect.append(h('option', { value: status, text: READING_STATUS_LABELS[status] }));
  }
  statusSelect.addEventListener('change', () => {
    const status = statusSelect.value;
    statusSelect.value = '';
    if (status) void bulkSetStatus(status);
  });

  const selected = [...state.selection.ids].map(findEntry).filter(Boolean);
  const allFav = selected.length > 0 && selected.every((entry) => entry.favorite === true);
  const allLater = selected.length > 0 && selected.every((entry) => entry.readLater === true);

  actions.append(
    moveSelect,
    bulkButton('TAG…', 'tag'),
    bulkButton('UNTAG…', 'untag'),
    statusSelect,
    bulkButton(allFav ? 'UNFAVORITE' : 'FAVORITE', 'fav'),
    bulkButton(allLater ? 'UNMARK LATER' : 'MARK LATER', 'later'),
    bulkButton('OPEN', 'open'),
    bulkButton('TRASH', 'trash', 'btn btn-danger btn-small'),
    bulkButton('ALL RESULTS', 'all'),
    bulkButton('NONE', 'none'),
  );
}

function bulkButton(label, action, className = 'btn btn-ghost btn-small') {
  return h('button', {
    class: className,
    type: 'button',
    'data-bulk': action,
    text: label,
  });
}

function renderCounts() {
  const total = state.data?.total ?? 0;
  let label = `${formatNumber(total)} ${plural(total, 'TAB').toUpperCase()}`;
  if (state.query) label = `${formatNumber(total)} ${plural(total, 'MATCH', 'MATCHES').toUpperCase()}`;
  else if (state.view === 'trash') label = `${formatNumber(total)} IN TRASH`;
  else if (state.view === 'recent') label = `${formatNumber(total)} RECENT`;
  dom.resultCount.textContent = label;

  dom.storageLine.textContent = `${formatNumber(state.stats.active)} saved · ${formatNumber(
    state.stats.folders,
  )} folders · ${formatNumber(state.stats.trashed)} trashed`;
}

function renderContent() {
  const items = state.data?.items || [];

  if (state.view === 'folders') {
    renderFolderLevel(null);
    dom.loadMoreWrap.hidden = true;
    return;
  }

  dom.loadMoreWrap.hidden = !(state.data && state.data.total > items.length);

  const parts = [];

  if (state.view === 'folder') {
    const subfolders = childrenOf(state.folders, state.folderId);
    if (subfolders.length) {
      parts.push(
        h('div', { class: 'subfolder-block' }, [
          h('div', { class: 'subfolder-head' }, [
            h('span', { text: `${formatNumber(subfolders.length)} SUBFOLDER${subfolders.length === 1 ? '' : 'S'}` }),
          ]),
          folderCollection(subfolders),
        ]),
      );
    }
  }

  if (!items.length) {
    if (!parts.length) {
      dom.content.replaceChildren(emptyState());
      return;
    }
    parts.push(
      h('div', { class: 'empty empty-inline' }, [
        h('h2', { text: 'NO SAVED TABS HERE YET' }),
        h('p', { text: 'Save a page into this folder, or pick a subfolder above.' }),
      ]),
    );
    dom.content.replaceChildren(...parts);
    return;
  }

  parts.push(renderTabCollection(items));
  dom.content.replaceChildren(...parts);
}

function renderTabCollection(items) {
  if (state.viewMode === 'grid') {
    const grid = h('div', { class: 'tab-grid', role: 'list' });
    for (const entry of items) grid.append(tabCard(entry));
    return grid;
  }
  const list = h('div', { class: 'tab-list', role: 'list' });
  for (const entry of items) list.append(tabRow(entry));
  return list;
}

/** Folder level rendering shared by the folders view and subfolder blocks. */
function folderCollection(folders) {
  if (state.viewMode === 'grid') {
    const grid = h('div', { class: 'folder-grid' });
    for (const folder of folders) grid.append(folderCard(folder));
    return grid;
  }
  const list = h('div', { class: 'folder-list-view', role: 'list' });
  for (const folder of folders) list.append(folderRow(folder));
  return list;
}

function renderFolderLevel(parentId) {
  const folders = childrenOf(state.folders, parentId);
  if (!folders.length) {
    dom.content.replaceChildren(
      emptyState({
        mark: '[ FOLDERS ]',
        title: 'NO WEBSITE FOLDERS YET',
        text: 'Save a page and CofreTabs files it by website automatically. youtube.com goes to YouTube, github.com to GitHub, and so on.',
        actions: [actionButton('> ADD A TAB', () => openAddDialog(state.prefill), 'btn-primary')],
      }),
    );
    return;
  }
  dom.content.replaceChildren(folderCollection(folders));
}

function folderCard(folder) {
  const protectedFolder = isFavoritesFolder(folder);
  const openButton = h('button', {
    class: 'folder-open',
    type: 'button',
    'data-action': 'open-folder',
    'data-folder-id': folder.id,
    'aria-label': `Open folder ${folder.name}, ${folder.count} ${plural(folder.count, 'tab')}`,
  }, [
    h('span', { class: 'folder-mark' }, [
      buildFolderIcon(folder, 15),
      h('span', { text: protectedFolder ? 'SPECIAL //' : 'DIR //' }),
    ]),
    h('span', { class: 'folder-name', text: folder.name }),
    h('span', { class: 'folder-count' }, [
      h('strong', { text: formatNumber(folder.count) }),
      document.createTextNode(` ${plural(folder.count, 'TAB').toUpperCase()}`),
    ]),
  ]);

  const footer = h('div', { class: 'folder-footer' }, [
    h('span', { text: folder.lastSavedAt ? `saved ${relativeTime(folder.lastSavedAt)}` : 'no saved tabs' }),
    protectedFolder
      ? h('span', { class: 'folder-actions folder-actions-note', text: 'BUILT-IN' })
      : h('div', { class: 'folder-actions' }, [
          h('button', {
            type: 'button',
            'data-action': 'toggle-pin',
            'data-folder-id': folder.id,
            'aria-pressed': folder.pinned ? 'true' : 'false',
            'aria-label': folder.pinned ? `Unpin ${folder.name}` : `Pin ${folder.name}`,
            title: folder.pinned ? 'Unpin' : 'Pin for quick access',
            text: folder.pinned ? 'UNPIN' : 'PIN',
          }),
          h('button', {
            type: 'button',
            'data-action': 'rename-folder',
            'data-folder-id': folder.id,
            text: 'RENAME',
          }),
          h('button', {
            type: 'button',
            'data-action': 'delete-folder',
            'data-folder-id': folder.id,
            text: 'DELETE',
          }),
        ]),
  ]);

  const card = h('article', { class: 'folder-card', draggable: 'true' }, [openButton, footer]);
  card.dataset.dragKind = 'folder';
  card.dataset.id = folder.id;
  applyFolderAccent(card, folder.id);
  if (folder.pinned) card.setAttribute('data-pinned', 'true');
  return card;
}

function folderRow(folder) {
  const protectedFolder = isFavoritesFolder(folder);
  const row = h('div', { class: 'folder-list-row', role: 'listitem', draggable: 'true' }, [
    h('button', {
      class: 'folder-row-open',
      type: 'button',
      'data-action': 'open-folder',
      'data-folder-id': folder.id,
      title: pathLabel(state.folders, folder.id, ' › '),
    }, [
      buildFolderIcon(folder, 15),
      h('span', { class: 'folder-name', text: folder.name }),
      h('span', { class: 'folder-count', text: `${formatNumber(folder.count)} ${plural(folder.count, 'TAB').toUpperCase()}` }),
    ]),
    protectedFolder
      ? h('span', { class: 'folder-actions folder-actions-note', text: 'BUILT-IN' })
      : h('div', { class: 'folder-actions' }, [
          h('button', { type: 'button', 'data-action': 'folder-up', 'data-folder-id': folder.id, 'aria-label': `Move ${folder.name} up`, title: 'Move up', text: '↑' }),
          h('button', { type: 'button', 'data-action': 'folder-down', 'data-folder-id': folder.id, 'aria-label': `Move ${folder.name} down`, title: 'Move down', text: '↓' }),
          h('button', {
            type: 'button',
            'data-action': 'toggle-pin',
            'data-folder-id': folder.id,
            'aria-pressed': folder.pinned ? 'true' : 'false',
            'aria-label': folder.pinned ? `Unpin ${folder.name}` : `Pin ${folder.name}`,
            title: folder.pinned ? 'Unpin' : 'Pin',
            text: folder.pinned ? 'UNPIN' : 'PIN',
          }),
          h('button', { type: 'button', 'data-action': 'rename-folder', 'data-folder-id': folder.id, text: 'RENAME' }),
          h('button', { type: 'button', 'data-action': 'delete-folder', 'data-folder-id': folder.id, text: 'DELETE' }),
        ]),
  ]);
  row.dataset.dragKind = 'folder';
  row.dataset.id = folder.id;
  applyFolderAccent(row, folder.id);
  if (folder.pinned) row.setAttribute('data-pinned', 'true');
  return row;
}

function faviconNode(entry) {
  const favicon = h('div', { class: 'tab-favicon', 'aria-hidden': 'true' });

  if (typeof entry.faviconUrl === 'string' && entry.faviconUrl.startsWith('data:image/')) {
    const img = h('img', { src: entry.faviconUrl, alt: '', width: '18', height: '18' });
    img.addEventListener('error', () => {
      favicon.replaceChildren(h('span', { class: 'tab-monogram', text: monogram(entry.hostname) }));
    });
    favicon.append(img);
  } else {
    favicon.append(h('span', { class: 'tab-monogram', text: monogram(entry.hostname) }));
  }
  return favicon;
}

/** Folder label with the folder's emoji prefix, when customized. */
function folderOptionLabel(folderId, fallback) {
  const folder = state.folders.find((candidate) => candidate.id === folderId);
  const emoji = folder?.emoji ? `${folder.emoji} ` : '';
  return `${emoji}${fallback || folder?.name || 'Unsorted'}`;
}

/** Applies a folder's custom color (contrast-adjusted for this theme). */
function applyFolderAccent(node, folderId) {
  const folder = state.folders.find((candidate) => candidate.id === folderId);
  if (folder?.color) {
    node.style.setProperty(
      '--folder-accent',
      readableOn(folder.color, THEME_BG[state.theme] ?? THEME_BG.dark),
    );
  }
}

function folderTag(entry) {
  const tag = h('button', {
    class: 'folder-tag',
    type: 'button',
    'data-action': 'open-folder',
    'data-folder-id': entry.folderId,
    title: `Show all tabs in ${entry.folderName || 'this folder'}`,
    text: folderOptionLabel(entry.folderId, entry.folderName || 'Unsorted'),
  });
  applyFolderAccent(tag, entry.folderId);
  return tag;
}

function tabTitleButton(entry) {
  return h('button', {
    class: 'tab-title',
    type: 'button',
    title: `Open ${entry.title}`,
    'data-action': 'open-tab',
    'data-url': entry.url,
    text: entry.title || 'Untitled page',
  });
}

function statusPill(entry, isTrash) {
  const status = READING_STATUS_LABELS[entry.readingStatus] ? entry.readingStatus : 'unread';
  const glyph = { unread: '○', in_progress: '◐', completed: '●' }[status];
  const label = READING_STATUS_LABELS[status];
  if (isTrash) {
    return h('span', { class: `status-pill status-${status}`, text: `${glyph} ${label}` });
  }
  return h('button', {
    class: `status-pill status-${status}`,
    type: 'button',
    'data-action': 'cycle-status',
    'data-id': entry.id,
    'aria-label': `Reading status: ${label}. Activate to change it.`,
    title: 'Reading status: click to cycle Unread → In progress → Completed',
    text: `${glyph} ${label}`,
  });
}

function tagChips(entry) {
  const ids = Array.isArray(entry.tags) ? entry.tags : [];
  if (!ids.length) return [];
  const nodes = [];
  const max = 3;
  for (const id of ids.slice(0, max)) {
    const tag = state.tags.find((candidate) => candidate.id === id);
    nodes.push(
      h('span', {
        class: 'tag-chip tag-chip-mini',
        text: tag ? tag.name : 'unknown tag',
        title: tag ? `tag: ${tag.name}` : 'tag',
      }),
    );
  }
  if (ids.length > max) {
    nodes.push(h('span', { class: 'tag-chip tag-chip-more', text: `+${ids.length - max}`, title: `${ids.length} tags` }));
  }
  return nodes;
}

function tabMeta(entry) {
  const isTrash = state.view === 'trash';
  return h('div', { class: 'tab-meta' }, [
    folderTag(entry),
    ...tagChips(entry),
    h('time', {
      datetime: new Date(entry.createdAt).toISOString(),
      title: formatDateTime(entry.createdAt),
      text: isTrash ? `trashed ${relativeTime(entry.deletedAt)}` : `saved ${relativeTime(entry.createdAt)}`,
    }),
    statusPill(entry, isTrash),
    entry.readLater ? h('span', { class: 'later-flag', text: 'LATER' }) : null,
    entry.note ? h('span', { class: 'note-flag', text: 'NOTE' }) : null,
  ]);
}

/** Shared action buttons — identical behavior in list rows and grid cards. */
function tabActions(entry) {
  const isTrash = state.view === 'trash';
  const actions = h('div', { class: 'tab-actions' });
  if (isTrash) {
    actions.append(
      h('button', {
        class: 'btn btn-ghost',
        type: 'button',
        'data-action': 'restore-tab',
        'data-id': entry.id,
        'aria-label': `Restore ${entry.title}`,
        text: 'RESTORE',
      }),
      h('button', {
        class: 'btn btn-danger',
        type: 'button',
        'data-action': 'delete-forever',
        'data-id': entry.id,
        'aria-label': `Delete ${entry.title} permanently`,
        text: 'DELETE',
      }),
    );
  } else {
    actions.append(
      h('button', {
        class: `btn btn-ghost fav-btn${entry.favorite ? ' is-active' : ''}`,
        type: 'button',
        'data-action': 'toggle-favorite',
        'data-id': entry.id,
        'aria-pressed': entry.favorite ? 'true' : 'false',
        'aria-label': entry.favorite ? `Remove ${entry.title} from favorites` : `Add ${entry.title} to favorites`,
        title: entry.favorite ? 'Remove from favorites' : 'Add to favorites',
        text: entry.favorite ? '♥' : '♡',
      }),
      h('button', {
        class: `btn btn-ghost later-btn${entry.readLater ? ' is-active' : ''}`,
        type: 'button',
        'data-action': 'toggle-later',
        'data-id': entry.id,
        'aria-pressed': entry.readLater ? 'true' : 'false',
        'aria-label': entry.readLater ? `Remove ${entry.title} from Read Later` : `Mark ${entry.title} for later reading`,
        title: 'Read Later',
        text: 'LATER',
      }),
      h('button', {
        class: 'btn btn-ghost',
        type: 'button',
        'data-action': 'edit-tab',
        'data-id': entry.id,
        'aria-label': `Edit ${entry.title}`,
        text: 'EDIT',
      }),
      h('button', {
        class: 'btn btn-ghost',
        type: 'button',
        'data-action': 'move-tab',
        'data-id': entry.id,
        'aria-label': `Move ${entry.title} to another folder`,
        title: 'Move to another folder',
        text: 'MOVE',
      }),
      h('button', {
        class: 'btn btn-ghost',
        type: 'button',
        'data-action': 'trash-tab',
        'data-id': entry.id,
        'aria-label': `Move ${entry.title} to trash`,
        text: 'TRASH',
      }),
    );
    if (state.sort === 'manual') {
      actions.append(
        h('button', {
          class: 'btn btn-ghost',
          type: 'button',
          'data-action': 'tab-up',
          'data-id': entry.id,
          'aria-label': `Move ${entry.title} up`,
          title: 'Move up',
          text: '↑',
        }),
        h('button', {
          class: 'btn btn-ghost',
          type: 'button',
          'data-action': 'tab-down',
          'data-id': entry.id,
          'aria-label': `Move ${entry.title} down`,
          title: 'Move down',
          text: '↓',
        }),
      );
    }
  }
  return actions;
}

function selectBox(entry) {
  return h('input', {
    class: 'row-select',
    type: 'checkbox',
    'data-action': 'select-toggle',
    'data-id': entry.id,
    'aria-label': `Select ${entry.title}`,
    checked: state.selection.ids.has(entry.id) ? true : null,
  });
}

function tabRow(entry) {
  const mainParts = [
    tabTitleButton(entry),
    h('div', { class: 'tab-url', title: entry.url, text: compactUrl(entry.url, 110) }),
    tabMeta(entry),
  ];
  if (entry.note) {
    mainParts.push(h('div', { class: 'tab-note', title: entry.note, text: entry.note }));
  }

  const row = h('div', { class: 'tab-row', role: 'listitem', draggable: 'true' }, [
    selectBox(entry),
    faviconNode(entry),
    h('div', { class: 'tab-main' }, mainParts),
    tabActions(entry),
  ]);
  row.dataset.id = entry.id;
  row.dataset.dragKind = 'tab';
  if (state.selection.ids.has(entry.id)) row.setAttribute('data-selected', 'true');
  return row;
}

function tabCard(entry) {
  const card = h('article', { class: 'tab-card', role: 'listitem', draggable: 'true' }, [
    h('div', { class: 'tab-card-head' }, [selectBox(entry), faviconNode(entry), tabTitleButton(entry)]),
    h('div', { class: 'tab-url', title: entry.url, text: compactUrl(entry.url, 90) }),
    tabMeta(entry),
    entry.note ? h('div', { class: 'tab-note', title: entry.note, text: entry.note }) : null,
    tabActions(entry),
  ]);
  card.dataset.id = entry.id;
  card.dataset.dragKind = 'tab';
  if (state.selection.ids.has(entry.id)) card.setAttribute('data-selected', 'true');
  return card;
}

function emptyState(options = {}) {
  const view = state.view;
  let defaults;

  if (state.query) {
    defaults = {
      mark: '[ NO MATCHES ]',
      title: 'NOTHING FOUND',
      text: `No saved tabs match “${state.query}”. Search covers titles, URLs, hostnames, folder names and notes.`,
      actions: [actionButton('CLEAR SEARCH', clearSearch, 'btn-ghost')],
    };
  } else if (view === 'trash') {
    defaults = {
      mark: '[ TRASH EMPTY ]',
      title: 'NOTHING IN THE TRASH',
      text: 'Tabs you move to the trash wait here until you restore or permanently delete them.',
      actions: [actionButton('OPEN ALL TABS', () => navigate('all'), 'btn-ghost')],
    };
  } else if (view === 'folder') {
    defaults = {
      mark: '[ EMPTY FOLDER ]',
      title: 'THIS FOLDER IS EMPTY',
      text: 'Saved pages from this website will appear here. You can also move tabs into this folder from the edit dialog.',
      actions: [actionButton('OPEN ALL TABS', () => navigate('all'), 'btn-ghost')],
    };
  } else {
    defaults = {
      mark: '>_',
      title: 'YOUR VAULT IS EMPTY',
      text: 'Click the CofreTabs icon while browsing to slide open the panel, review the page, then press SAVE THIS TAB. Everything stays in this browser.',
      actions: [actionButton('> ADD A TAB', () => openAddDialog(state.prefill), 'btn-primary')],
    };
  }

  const merged = { ...defaults, ...options };
  return h('div', { class: 'empty' }, [
    h('div', { class: 'empty-mark', text: merged.mark }),
    h('h2', { text: merged.title }),
    h('p', { text: merged.text }),
    merged.actions?.length ? h('div', { class: 'empty-actions' }, merged.actions) : null,
    h('p', { class: 'empty-hint', text: 'LOCAL ONLY · NO ACCOUNTS · NO ANALYTICS' }),
  ]);
}

function actionButton(label, handler, className = 'btn') {
  return h('button', { class: className, type: 'button', onclick: handler }, [document.createTextNode(label)]);
}

function currentFolder() {
  if (state.view !== 'folder') return null;
  return state.folders.find((folder) => folder.id === state.folderId) || null;
}

// ---------------------------------------------------------------- interaction

function onContentClick(event) {
  const target = event.target instanceof Element ? event.target.closest('[data-action]') : null;
  if (!target) return;
  const action = target.getAttribute('data-action');
  const id = target.getAttribute('data-id') || '';
  const folderId = target.getAttribute('data-folder-id') || '';

  if (action === 'open-tab') {
    void openSavedUrl(target.getAttribute('data-url') || '');
  } else if (action === 'open-folder') {
    if (!folderId) return;
    navigate('folder', folderId);
  } else if (action === 'edit-tab') {
    const entry = findEntry(id);
    if (entry) openEditDialog(entry);
  } else if (action === 'move-tab') {
    openMoveMenu(target);
  } else if (action === 'toggle-favorite') {
    void toggleFavorite(id);
  } else if (action === 'trash-tab') {
    void trashEntry(id);
  } else if (action === 'restore-tab') {
    void restoreEntry(id);
  } else if (action === 'delete-forever') {
    void deleteForever(id);
  } else if (action === 'rename-folder') {
    const folder = state.folders.find(
      (candidate) => candidate.id === folderId && !isFavoritesFolder(candidate),
    );
    if (folder) openFolderRename(folder);
  } else if (action === 'delete-folder') {
    const folder = state.folders.find(
      (candidate) => candidate.id === folderId && !isFavoritesFolder(candidate),
    );
    if (folder) void deleteFolder(folder);
  } else if (action === 'select-toggle') {
    toggleSelect(id, event.shiftKey);
  } else if (action === 'cycle-status') {
    void cycleStatus(id);
  } else if (action === 'toggle-later') {
    void toggleLater(id);
  } else if (action === 'tab-up') {
    void reorderTab(id, -1);
  } else if (action === 'tab-down') {
    void reorderTab(id, 1);
  } else if (action === 'folder-up') {
    void reorderSiblingFolder(folderId, -1);
  } else if (action === 'folder-down') {
    void reorderSiblingFolder(folderId, 1);
  } else if (action === 'toggle-pin') {
    void togglePin(folderId);
  } else if (action === 'remove-filter') {
    removeFilter(target.getAttribute('data-filter-key') || '', target.getAttribute('data-filter-value') || '');
  }
}

function onSidebarFolderClick(event) {
  const target = event.target instanceof Element ? event.target.closest('[data-folder-id]') : null;
  if (!target) return;
  const folderId = target.getAttribute('data-folder-id');
  if (folderId) navigate('folder', folderId);
}

function onSearchInput() {
  const query = dom.searchInput.value.trim();
  state.query = query;
  state.limit = PAGE_SIZE;
  if (state.view === 'folders' && query) state.view = 'all';
  window.clearTimeout(state.searchTimer);
  state.searchTimer = window.setTimeout(() => {
    void load({ resetLimit: true });
  }, 160);
}

function clearSearch() {
  dom.searchInput.value = '';
  state.query = '';
  void load({ resetLimit: true });
  dom.searchInput.focus();
}

function findEntry(id) {
  if (!id || !state.data) return null;
  return state.data.items.find((entry) => entry.id === id) || null;
}

async function openSavedUrl(url) {
  const safe = safeHttpUrlForOpening(url);
  if (!safe) {
    showToast('This saved entry does not have a valid http(s) URL.', { tone: 'error' });
    return;
  }
  try {
    await chrome.tabs.create({ url: safe, active: true });
    // Local-only open history for smart folders (never browser history).
    try {
      await vault.recordOpenByUrl(safe);
    } catch {
      /* best-effort metadata */
    }
  } catch {
    showToast('The browser could not open that page.', { tone: 'error' });
  }
}

async function trashEntry(id) {
  if (!id) return;
  try {
    const entry = findEntry(id);
    await vault.moveToTrash(id);
    const undo = pushUndo('tab trash', async () => {
      try {
        await vault.restoreTab(id);
        await load({ resetLimit: false });
        refreshBadge();
        return { ok: true };
      } catch (error) {
        return { ok: false, message: error?.message || 'That tab could not be restored.' };
      }
    });
    await load({ resetLimit: false });
    refreshBadge();
    toastUndo(`Moved to Trash. Nothing was permanently deleted${entry ? ` — “${entry.title}”` : ''}.`, undo);
  } catch (error) {
    showToast(error?.message || 'Could not move that tab to the trash.', { tone: 'error' });
  }
}

async function restoreEntry(id) {
  if (!id) return;
  try {
    await vault.restoreTab(id);
    await load({ resetLimit: false });
    refreshBadge();
    showToast('Tab restored to its website folder.');
  } catch (error) {
    showToast(error?.message || 'Could not restore that tab.', { tone: 'error' });
  }
}

async function toggleFavorite(id) {
  if (!id) return;
  const entry = findEntry(id);
  const previous = entry ? entry.favorite === true : false;
  try {
    const result = await vault.toggleFavorite(id);
    // Keep the visible row in sync immediately, then reload for counts.
    if (entry) entry.favorite = result.favorite;
    const button = dom.content.querySelector(`[data-action="toggle-favorite"][data-id="${id}"]`);
    if (button) {
      button.classList.toggle('is-active', result.favorite);
      button.textContent = result.favorite ? '\u2665' : '\u2661';
      button.setAttribute('aria-pressed', result.favorite ? 'true' : 'false');
      button.setAttribute(
        'aria-label',
        result.favorite ? `Remove ${entry?.title || 'this tab'} from favorites` : `Add ${entry?.title || 'this tab'} to favorites`,
      );
    }
    const undo = pushUndo('favorite change', async () => {
      try {
        await vault.updateTab(id, { favorite: previous });
        await load({ resetLimit: false });
        return { ok: true };
      } catch (error) {
        return { ok: false, message: error?.message || 'That favorite change could not be restored.' };
      }
    });
    await load({ resetLimit: false });
    toastUndo(result.favorite ? 'Added to Favorites. The tab stays in its folder.' : 'Removed from Favorites.', undo);
  } catch (error) {
    showToast(error?.message || 'Could not update favorites.', { tone: 'error' });
  }
}

/**
 * Replaces the MOVE button with an inline folder selector. Choosing a folder
 * re-files the tab immediately; Escape or leaving without choosing restores
 * the row unchanged.
 */
function openMoveMenu(button) {
  const id = button?.getAttribute('data-id') || '';
  const entry = findEntry(id);
  if (!entry || button.dataset.busy === 'true') return;

  const destinations = state.folders.filter((folder) => !isFavoritesFolder(folder));
  if (!destinations.length) {
    showToast('Create a folder first, then move tabs into it.', { tone: 'error' });
    return;
  }

  const select = h('select', {
    class: 'move-select',
    'aria-label': `Move ${entry.title} to another folder`,
  });
  for (const folder of destinations) {
    select.append(h('option', { value: folder.id, text: folderOptionLabel(folder.id, folder.name) }));
  }
  const known = destinations.some((folder) => folder.id === entry.folderId);
  if (!known && entry.folderId) {
    select.append(h('option', { value: entry.folderId, text: folderOptionLabel(entry.folderId, entry.folderName || 'Current folder') }));
  }
  select.value = entry.folderId || destinations[0].id;

  let settled = false;
  const restore = () => {
    if (settled) return;
    settled = true;
    void load({ resetLimit: false });
  };

  select.addEventListener('change', async () => {
    if (settled) return;
    settled = true;
    const destination = select.value;
    if (!destination || destination === entry.folderId) {
      void load({ resetLimit: false });
      return;
    }
    try {
      await vault.updateTab(entry.id, { folderId: destination });
      const undo = pushUndo('tab move', async () => {
        try {
          await vault.updateTab(entry.id, { folderId: entry.folderId });
          await load({ resetLimit: false });
          return { ok: true };
        } catch (error) {
          return { ok: false, message: error?.message || 'The tab could not be moved back.' };
        }
      });
      refreshBadge();
      const folder = state.folders.find((candidate) => candidate.id === destination);
      toastUndo(`Moved to ${folder?.name || 'folder'}.`, undo);
    } catch (error) {
      showToast(error?.message || 'Could not move that tab.', { tone: 'error' });
    } finally {
      await load({ resetLimit: false });
    }
  });

  select.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      restore();
    }
  });
  select.addEventListener('blur', restore);

  button.dataset.busy = 'true';
  button.replaceWith(select);
  select.focus();
}

async function deleteForever(id) {
  if (!id) return;
  const entry = findEntry(id);
  const confirmed = await confirmDialog({
    title: 'DELETE PERMANENTLY?',
    message: `“${entry?.title || 'This saved tab'}” will be removed from the vault and cannot be recovered. Export a backup first if you are unsure.`,
    confirmLabel: 'DELETE FOREVER',
    danger: true,
  });
  if (!confirmed) return;

  try {
    await vault.deleteForever(id);
    await load({ resetLimit: false });
    refreshBadge();
    showToast('Permanently deleted.');
  } catch (error) {
    showToast(error?.message || 'Could not delete that tab.', { tone: 'error' });
  }
}

async function emptyTrash() {
  const count = state.stats.trashed;
  if (!count) return;
  const confirmed = await confirmDialog({
    title: 'EMPTY THE TRASH?',
    message: `This permanently deletes ${formatNumber(count)} trashed ${plural(
      count,
      'tab',
    )}. It cannot be undone. Consider exporting a backup first.`,
    confirmLabel: 'EMPTY TRASH',
    danger: true,
  });
  if (!confirmed) return;

  try {
    const result = await vault.emptyTrash();
    await load({ resetLimit: true });
    refreshBadge();
    showToast(`Trash emptied. ${result.deleted} ${plural(result.deleted, 'tab')} permanently deleted.`);
  } catch (error) {
    showToast(error?.message || 'Could not empty the trash.', { tone: 'error' });
  }
}

async function deleteFolder(folder) {
  const subfolders = childrenOf(state.folders, folder.id);
  const descendantCount = subfolders.length;
  const confirmed = await confirmDialog({
    title: 'DELETE FOLDER?',
    message: descendantCount
      ? `Deleting “${folder.name}” moves its ${formatNumber(folder.count)} active ${plural(
          folder.count,
          'tab',
        )} to Trash and lifts ${descendantCount} subfolder${descendantCount === 1 ? '' : 's'} ${
          folder.parentId ? 'to its parent' : 'to the root level'
        }. Nothing is permanently deleted — everything can be undone.`
      : `Deleting “${folder.name}” moves its ${formatNumber(folder.count)} active ${plural(
          folder.count,
          'tab',
        )} to Trash. Nothing is permanently deleted, and trashed tabs can be restored.`,
    confirmLabel: 'DELETE FOLDER',
    danger: true,
    extra: descendantCount
      ? {
          label: `Also move the tabs inside those ${descendantCount} subfolder${descendantCount === 1 ? '' : 's'} to Trash`,
        }
      : null,
  });
  if (!confirmed) return;
  const trashDescendants = confirmed.extra === true;

  try {
    const result = await vault.deleteFolder(folder.id, { trashDescendants });
    if (state.view === 'folder' && state.folderId === folder.id) {
      state.view = 'all';
      state.folderId = null;
    }
    const snapshot = result.undoSnapshot;
    const undo = pushUndo('folder deletion', async () => {
      try {
        await vault.restoreFolderSnapshot(snapshot);
        await load({ resetLimit: true });
        refreshBadge();
        return { ok: true };
      } catch (error) {
        return { ok: false, message: error?.message || 'That folder could not be restored.' };
      }
    });
    await load({ resetLimit: true });
    refreshBadge();
    const lifted = result.liftedFolders
      ? ` ${result.liftedFolders} subfolder${result.liftedFolders === 1 ? '' : 's'} moved up.`
      : '';
    toastUndo(
      `“${result.deletedFolder}” deleted. ${result.movedToTrash} ${plural(
        result.movedToTrash,
        'tab',
      )} moved to Trash.${lifted}`,
      undo,
    );
  } catch (error) {
    showToast(error?.message || 'Could not delete that folder.', { tone: 'error' });
  }
}

// -------------------------------------------------------------------- dialogs

function openAddDialog(prefill = null) {
  hideError(dom.addError);
  dom.addUrl.value = prefill?.url || '';
  dom.addTitle.value = prefill?.title || '';
  dom.addSubmit.disabled = false;
  dom.dialogAdd.showModal();
  setTimeout(() => dom.addUrl.focus(), 0);
}

async function onAddSubmit(event) {
  event.preventDefault();
  hideError(dom.addError);
  const url = dom.addUrl.value.trim();
  if (!parsePageUrl(url)) {
    showError(dom.addError, 'Enter a complete http(s) URL, for example https://example.com/page.');
    return;
  }

  dom.addSubmit.disabled = true;
  try {
    const result = await vault.saveTab({
      url,
      title: dom.addTitle.value,
      faviconUrl: '',
      note: '',
    });

    if (result.duplicate) {
      showError(
        dom.addError,
        `That page is already in your vault${result.folder?.name ? ` under ${result.folder.name}` : ''}.`,
      );
      dom.addSubmit.disabled = false;
      return;
    }

    dom.dialogAdd.close();
    dom.formAdd.reset();
    await load({ resetLimit: true });
    refreshBadge();
    showToast(`Saved to ${result.folder?.name || 'your vault'}.`);
  } catch (error) {
    showError(dom.addError, error?.message || 'The local vault could not save that page.');
    dom.addSubmit.disabled = false;
  }
}

function openEditDialog(entry) {
  hideError(dom.editError);
  state.editingId = entry.id;
  dom.editUrl.textContent = entry.url;
  dom.editTitle.value = entry.title;
  dom.editNote.value = entry.note || '';

  // Organization fields: tags, reading status, Read Later (Task008/013).
  state.editTags = [...(entry.tags || [])];
  renderEditTags();
  dom.editTagInput.value = '';
  dom.tagSuggestions.replaceChildren();
  for (const tag of state.tags) {
    dom.tagSuggestions.append(h('option', { value: tag.name }));
  }
  dom.editStatus.value = READING_STATUS_LABELS[entry.readingStatus] ? entry.readingStatus : 'unread';
  dom.editReadlater.checked = entry.readLater === true;

  dom.editFolder.replaceChildren();
  const seen = new Set();
  for (const folder of state.folders) {
    if (isFavoritesFolder(folder)) continue; // virtual collection, not a destination
    seen.add(folder.id);
    dom.editFolder.append(h('option', { value: folder.id, text: folderOptionLabel(folder.id, pathLabel(state.folders, folder.id, ' / ')) }));
  }
  if (entry.folderId && !seen.has(entry.folderId)) {
    dom.editFolder.append(h('option', { value: entry.folderId, text: folderOptionLabel(entry.folderId, entry.folderName || 'Current folder') }));
  }
  dom.editFolder.value = entry.folderId || dom.editFolder.options[0]?.value || '';
  dom.editFolder.disabled = dom.editFolder.options.length === 0;
  dom.editSubmit.disabled = false;
  dom.dialogEdit.showModal();
  setTimeout(() => {
    dom.editTitle.focus();
    dom.editTitle.select();
  }, 0);
}

async function onEditSubmit(event) {
  event.preventDefault();
  if (!state.editingId) return;
  hideError(dom.editError);
  const title = dom.editTitle.value.trim();
  if (!title) {
    showError(dom.editError, 'A saved tab needs a title. Use the page title or a short label.');
    return;
  }

  const entry = findEntry(state.editingId);
  const previous = entry
    ? {
        tags: [...(entry.tags || [])],
        readingStatus: READING_STATUS_LABELS[entry.readingStatus] ? entry.readingStatus : 'unread',
        readLater: entry.readLater === true,
      }
    : null;
  const nextTags = [...(state.editTags || [])];
  const nextStatus = READING_STATUS_LABELS[dom.editStatus.value] ? dom.editStatus.value : 'unread';
  const nextLater = dom.editReadlater.checked === true;
  const orgChanged =
    previous &&
    (previous.readingStatus !== nextStatus ||
      previous.readLater !== nextLater ||
      previous.tags.length !== nextTags.length ||
      previous.tags.some((tagId, index) => tagId !== nextTags[index]));

  dom.editSubmit.disabled = true;
  try {
    const changes = { title, note: dom.editNote.value, tags: nextTags, readingStatus: nextStatus, readLater: nextLater };
    if (!dom.editFolder.disabled && dom.editFolder.value) changes.folderId = dom.editFolder.value;
    await vault.updateTab(state.editingId, changes);
    if (orgChanged && previous) {
      const editingId = state.editingId;
      pushUndo('tab edit', async () => {
        try {
          await vault.updateTab(editingId, previous);
          await load({ resetLimit: false });
          return { ok: true };
        } catch (error) {
          return { ok: false, message: error?.message || 'The previous values could not be restored.' };
        }
      });
    }
    dom.dialogEdit.close();
    await refreshTags();
    await load({ resetLimit: false });
    refreshBadge();
    showToast('Saved tab updated.');
  } catch (error) {
    showError(dom.editError, error?.message || 'Could not update that saved tab.');
    dom.editSubmit.disabled = false;
  }
}

function openFolderCreate() {
  hideError(dom.folderError);
  state.folderDialogMode = 'create';
  state.folderEditingId = null;
  state.folderColor = '';
  state.folderEmoji = '';
  state.folderIcon = '';
  if (dom.dialogFolderTitle) dom.dialogFolderTitle.textContent = 'NEW FOLDER';
  if (dom.folderHint) {
    dom.folderHint.textContent =
      'New folders appear in your sidebar and the folders view. Nest them under a parent, then style with color, emoji or a graphical icon.';
  }
  dom.folderName.value = '';
  populateFolderParents(null);
  dom.folderParent.value = '';
  populateFolderIcons();
  if (dom.folderSubmit) dom.folderSubmit.textContent = '> CREATE';
  dom.folderSubmit.disabled = false;
  updateFolderStyleControls();
  dom.dialogFolder.showModal();
  setTimeout(() => {
    dom.folderName.focus();
  }, 0);
}

function openFolderRename(folder) {
  hideError(dom.folderError);
  state.folderDialogMode = 'rename';
  state.folderEditingId = folder.id;
  state.folderColor = folder.color || '';
  state.folderEmoji = folder.emoji || '';
  state.folderIcon = folder.icon || '';
  if (dom.dialogFolderTitle) dom.dialogFolderTitle.textContent = 'EDIT FOLDER';
  if (dom.folderHint) {
    dom.folderHint.textContent =
      'Renaming changes only the label — saved tabs keep their pages. Move it to another parent or restyle it anywhere it appears.';
  }
  dom.folderName.value = folder.name;
  populateFolderParents(folder.id);
  dom.folderParent.value = folder.parentId || '';
  populateFolderIcons();
  if (dom.folderSubmit) dom.folderSubmit.textContent = '> SAVE';
  dom.folderSubmit.disabled = false;
  updateFolderStyleControls();
  dom.dialogFolder.showModal();
  setTimeout(() => {
    dom.folderName.focus();
    dom.folderName.select();
  }, 0);
}

async function onFolderSubmit(event) {
  event.preventDefault();
  hideError(dom.folderError);
  const name = dom.folderName.value.trim();
  if (!name) {
    showError(dom.folderError, 'Folder names cannot be empty.');
    return;
  }
  if (state.folderDialogMode !== 'create' && !state.folderEditingId) return;

  const color = state.folderColor || null;
  const emoji = normalizeFolderEmoji(state.folderEmoji) || null;
  const icon = normalizeFolderIcon(state.folderIcon) || null;
  const parentId = dom.folderParent.value || null;

  dom.folderSubmit.disabled = true;
  try {
    if (state.folderDialogMode === 'create') {
      const folder = await vault.createFolder(name, { parentId });
      if (color || emoji || icon) await vault.customizeFolder(folder.id, { color, emoji, icon });
      dom.dialogFolder.close();
      await load({ resetLimit: false });
      refreshBadge();
      showToast(parentId ? `Subfolder created inside “${state.folders.find((f) => f.id === parentId)?.name || 'its parent'}”.` : 'Folder created.');
    } else {
      const current = state.folders.find((candidate) => candidate.id === state.folderEditingId);
      await vault.renameFolder(state.folderEditingId, name);
      const previousParent = current?.parentId ?? null;
      if ((parentId || null) !== previousParent) {
        // Cycle/depth validation happens inside vault.moveFolder.
        await vault.moveFolder(state.folderEditingId, { parentId });
      }
      if (
        (color || null) !== (current?.color || null) ||
        (emoji || null) !== (current?.emoji || null) ||
        (icon || null) !== (current?.icon || null)
      ) {
        await vault.customizeFolder(state.folderEditingId, { color, emoji, icon });
      }
      dom.dialogFolder.close();
      await load({ resetLimit: false });
      refreshBadge();
      showToast('Folder updated.');
    }
  } catch (error) {
    showError(dom.folderError, error?.message || 'Could not save that folder.');
    dom.folderSubmit.disabled = false;
  }
}

function confirmDialog({ title, message, confirmLabel = 'CONFIRM', danger = true, extra = null }) {
  return new Promise((resolve) => {
    state.confirmResolve = resolve;
    dom.confirmTitle.textContent = title;
    dom.confirmMessage.textContent = message;
    dom.confirmOk.textContent = confirmLabel;
    dom.confirmOk.className = danger ? 'btn btn-danger' : 'btn btn-primary';
    // Optional acknowledgement checkbox for extra-dangerous actions.
    dom.confirmExtra.hidden = !extra;
    dom.confirmExtraCheck.checked = false;
    dom.confirmExtraLabel.textContent = extra?.label || '';
    dom.dialogConfirm.showModal();
  });
}

function resolveConfirm(value, fromClose = false) {
  const resolve = state.confirmResolve;
  state.confirmResolve = null;
  const extraChecked = dom.confirmExtraCheck.checked;
  if (!fromClose && dom.dialogConfirm.open) dom.dialogConfirm.close();
  if (typeof resolve === 'function') resolve(value === true ? { extra: extraChecked } : null);
}

// --------------------------------------------------------------------- backup

async function exportBackup() {
  dom.btnExport.disabled = true;
  try {
    const backup = await vault.exportBackup(state.version);
    if (!backup.counts.tabs) {
      showToast('Your vault is empty — nothing to export yet.', { tone: 'error' });
      return;
    }
    const json = JSON.stringify(backup, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `cofretabs-backup-${fileTimestamp()}.json`;
    link.rel = 'noopener';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
    showToast(
      `Exported ${formatNumber(backup.counts.tabs)} ${plural(backup.counts.tabs, 'tab')}. The file stays on your device.`,
    );
  } catch (error) {
    showToast(error?.message || 'Could not create the backup.', { tone: 'error' });
  } finally {
    dom.btnExport.disabled = false;
  }
}

function openImportDialog() {
  resetImportDialog();
  dom.dialogImport.showModal();
  setTimeout(() => dom.importFile.focus(), 0);
}

function resetImportDialog() {
  state.importRaw = null;
  state.importParsed = null;
  dom.importFile.value = '';
  dom.importPreview.hidden = true;
  dom.importPreview.replaceChildren();
  hideError(dom.importError);
  dom.importConfirmReplace.hidden = true;
  dom.importReplaceCheck.checked = false;
  const merge = document.querySelector('input[name="import-mode"][value="merge"]');
  if (merge) merge.checked = true;
  dom.importSubmit.disabled = true;
}

async function readImportFile() {
  hideError(dom.importError);
  dom.importPreview.hidden = true;
  dom.importPreview.replaceChildren();
  state.importRaw = null;
  state.importParsed = null;
  updateImportSubmitState();

  const file = dom.importFile.files?.[0];
  if (!file) return;

  if (file.size > MAX_IMPORT_BYTES) {
    showError(dom.importError, 'That backup file is too large to import safely.');
    return;
  }

  try {
    const text = await file.text();
    let raw;
    try {
      raw = JSON.parse(text);
    } catch {
      showError(dom.importError, 'That file is not valid JSON. Choose a CofreTabs backup file.');
      return;
    }
    const normalized = normalizeBackupData(raw);
    state.importRaw = raw;
    state.importParsed = normalized;
    renderImportPreview(file, normalized);
    updateImportSubmitState();
  } catch (error) {
    showError(dom.importError, error?.message || 'This backup could not be read.');
    updateImportSubmitState();
  }
}

function renderImportPreview(file, normalized) {
  const trashed = normalized.tabs.filter((entry) => Boolean(entry.deletedAt)).length;
  dom.importPreview.replaceChildren(
    h('div', {}, [
      h('strong', { text: 'READY TO IMPORT' }),
      document.createTextNode(` — ${formatNumber(normalized.tabs.length)} ${plural(normalized.tabs.length, 'tab')}, `),
      document.createTextNode(`${formatNumber(normalized.folders.length)} ${plural(normalized.folders.length, 'folder')}`),
      document.createTextNode(trashed ? ` (${trashed} in trash)` : ''),
    ]),
    h('div', { text: `file: ${file.name}` }),
    h('div', {
      text: normalized.meta.exportedAt ? `exported: ${normalized.meta.exportedAt}` : 'export date not recorded',
    }),
  );
  dom.importPreview.hidden = false;
}

function getImportMode() {
  const checked = document.querySelector('input[name="import-mode"]:checked');
  return checked?.value === 'replace' ? 'replace' : 'merge';
}

function updateImportSubmitState() {
  const ready = Boolean(state.importParsed);
  const mode = getImportMode();
  const replaceConfirmed = mode !== 'replace' || dom.importReplaceCheck.checked;
  dom.importSubmit.disabled = !ready || !replaceConfirmed;
}

async function runImport() {
  if (!state.importRaw || !state.importParsed) return;
  const mode = getImportMode();
  if (mode === 'replace' && !dom.importReplaceCheck.checked) return;

  hideError(dom.importError);
  dom.importSubmit.disabled = true;

  try {
    const result = await vault.importBackup(state.importRaw, mode);
    dom.dialogImport.close();
    await load({ resetLimit: true });
    refreshBadge();
    const skipped = result.skipped ? `, ${result.skipped} ${plural(result.skipped, 'duplicate')} skipped` : '';
    showToast(
      `Imported ${formatNumber(result.imported)} ${plural(result.imported, 'tab')}${skipped} using ${mode}.`,
    );
  } catch (error) {
    showError(dom.importError, error?.message || 'The backup could not be imported.');
    updateImportSubmitState();
  }
}

// ------------------------------------------------------------------- feedback

function showToast(message, options = {}) {
  const { tone = 'info', actionLabel = '', action = null, duration = 4800 } = options;
  clearTimeout(state.toastTimer);
  dom.toastText.textContent = message;
  dom.toast.classList.toggle('is-error', tone === 'error');
  dom.toast.hidden = false;
  state.toastAction = action;
  if (actionLabel && typeof action === 'function') {
    dom.toastAction.hidden = false;
    dom.toastAction.textContent = actionLabel;
  } else {
    dom.toastAction.hidden = true;
    state.toastAction = null;
  }
  state.toastTimer = setTimeout(hideToast, duration);
}

function hideToast() {
  clearTimeout(state.toastTimer);
  dom.toast.hidden = true;
  state.toastAction = null;
}

function showError(node, message) {
  node.textContent = message;
  node.hidden = false;
}

function hideError(node) {
  node.textContent = '';
  node.hidden = true;
}

function refreshBadge() {
  try {
    const maybe = chrome.runtime.sendMessage({ type: MSG.REFRESH_BADGE });
    if (maybe && typeof maybe.catch === 'function') maybe.catch(() => {});
  } catch {
    /* The badge is cosmetic; ignore failures. */
  }
}

function syncUrl() {
  const params = new URLSearchParams();
  if (state.view === 'folder' && state.folderId) {
    params.set('view', 'folder');
    params.set('folder', state.folderId);
  } else if (state.view !== 'all') {
    params.set('view', state.view);
  }
  if (state.view === 'smart' && state.smartId) params.set('sf', state.smartId);
  if (state.query) params.set('q', state.query);
  const next = params.toString();
  try {
    history.replaceState(null, '', `${location.pathname}${next ? `?${next}` : ''}`);
  } catch {
    /* history can be restricted; not important */
  }
}

// --------------------------------------------------------------------- DOM

function h(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key === 'dataset') Object.assign(node.dataset, value);
    else if (key === 'onclick') node.addEventListener('click', value);
    else node.setAttribute(key, value === true ? '' : String(value));
  }
  for (const child of children) {
    if (child === null || child === undefined) continue;
    node.append(child);
  }
  return node;
}


// ====================================================== organization (007-015)
// Shared interaction layer: selection, bulk actions, undo wiring, tags, smart
// folders, filters, manual ordering and drag & drop. All action logic reuses
// the same vault methods as the single-item controls so Grid/List/smart views
// can never diverge.

// ------------------------------------------------------------ smart folders

async function loadSmartDefs() {
  try {
    const raw = await vault.getMeta('smartFolders');
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function saveSmartDefs() {
  try {
    await vault.setMeta('smartFolders', JSON.stringify(state.smartDefs));
  } catch (error) {
    showToast(error?.message || 'Could not save your smart folders.', { tone: 'error' });
  }
}

function openSmart(id) {
  if (!id) return;
  state.view = 'smart';
  state.smartId = id;
  state.limit = PAGE_SIZE;
  clearSelection();
  void load({ resetLimit: true });
  syncUrl();
}

async function deleteSmartFolder(id) {
  const def = state.smartDefs.find((candidate) => candidate.id === id);
  if (!def) return;
  const confirmed = await confirmDialog({
    title: 'DELETE SMART FOLDER?',
    message: `“${def.name}” will be removed. Smart folders are only saved views — none of the matching pages are deleted.`,
    confirmLabel: 'DELETE SMART FOLDER',
  });
  if (!confirmed) return;

  const index = state.smartDefs.findIndex((candidate) => candidate.id === id);
  if (index === -1) return;
  state.smartDefs.splice(index, 1);
  await saveSmartDefs();
  const undo = pushUndo('smart folder deletion', async () => {
    state.smartDefs.splice(Math.min(index, state.smartDefs.length), 0, def);
    await saveSmartDefs();
    await load({ resetLimit: false });
    return { ok: true };
  });
  if (state.view === 'smart' && state.smartId === id) navigate('all');
  else await load({ resetLimit: false });
  toastUndo(`Smart folder “${def.name}” deleted.`, undo);
}

function openSmartDialog() {
  hideError(dom.smartError);
  dom.smartName.value = '';
  const allRadio = document.querySelector('input[name="smart-match"][value="all"]');
  if (allRadio) allRadio.checked = true;
  dom.smartConditions.replaceChildren();
  addConditionRow();
  dom.dialogSmart.showModal();
  setTimeout(() => dom.smartName.focus(), 0);
}

function smartFieldSelect(current) {
  const select = h('select', { class: 'smart-field', 'aria-label': 'Condition field' });
  for (const [key, meta] of Object.entries(SMART_CONDITION_FIELDS)) {
    select.append(h('option', { value: key, text: meta.label, selected: key === current ? true : null }));
  }
  return select;
}

function smartOperatorSelect(field, current) {
  const select = h('select', { class: 'smart-op', 'aria-label': 'Condition operator' });
  const labels = {
    is: 'is',
    is_not: 'is not',
    contains: 'contains',
    not_contains: 'does not contain',
    has: 'has',
    not_has: 'does not have',
    in_last_days: 'in the last (days)',
    before: 'before',
    after: 'after',
  };
  for (const op of operatorsForField(field)) {
    select.append(h('option', { value: op, text: labels[op] || op, selected: op === current ? true : null }));
  }
  return select;
}

function smartValueControl(field, operator, value) {
  const meta = SMART_CONDITION_FIELDS[field];
  if (meta.type === 'boolean') {
    return h('select', { class: 'smart-value', 'aria-label': 'Condition value' }, [
      h('option', { value: 'true', text: 'Yes', selected: value !== false ? true : null }),
      h('option', { value: 'false', text: 'No', selected: value === false ? true : null }),
    ]);
  }
  if (meta.type === 'enum') {
    const select = h('select', { class: 'smart-value', 'aria-label': 'Reading status' });
    for (const status of meta.values) {
      select.append(
        h('option', { value: status, text: READING_STATUS_LABELS[status], selected: status === value ? true : null }),
      );
    }
    return select;
  }
  if (meta.type === 'folder') {
    const select = h('select', { class: 'smart-value', 'aria-label': 'Folder' }, [
      h('option', { value: '', text: 'Choose a folder…' }),
    ]);
    for (const folder of state.folders) {
      if (isFavoritesFolder(folder)) continue;
      select.append(
        h('option', {
          value: folder.id,
          text: pathLabel(state.folders, folder.id, ' / '),
          selected: folder.id === value ? true : null,
        }),
      );
    }
    return select;
  }
  if (meta.type === 'tag') {
    const select = h('select', { class: 'smart-value', 'aria-label': 'Tag' }, [
      h('option', { value: '', text: state.tags.length ? 'Choose a tag…' : 'Create a tag first…' }),
    ]);
    for (const tag of state.tags) {
      select.append(h('option', { value: tag.id, text: tag.name, selected: tag.id === value ? true : null }));
    }
    return select;
  }
  if (meta.type === 'date') {
    if (operator === 'in_last_days') {
      return h('input', {
        class: 'smart-value',
        type: 'number',
        min: '1',
        max: '3650',
        placeholder: 'days',
        value: value != null ? String(value) : '',
        'aria-label': 'Days',
      });
    }
    return h('input', {
      class: 'smart-value',
      type: 'date',
      value: /^\d{4}-\d{2}-\d{2}$/.test(String(value || '')) ? String(value) : '',
      'aria-label': 'Date',
    });
  }
  return h('input', {
    class: 'smart-value',
    type: 'text',
    maxlength: '200',
    placeholder: 'value',
    value: value != null ? String(value) : '',
    'aria-label': 'Condition value',
    ...(field === 'tag' ? { list: 'tag-suggestions' } : {}),
  });
}

function addConditionRow(condition = null) {
  const field = condition?.field && SMART_CONDITION_FIELDS[condition.field] ? condition.field : 'folder';
  const row = h('div', { class: 'smart-condition' });
  const fieldSelect = smartFieldSelect(field);
  let operatorSelect = smartOperatorSelect(field, condition?.operator);
  let valueControl = smartValueControl(field, operatorSelect.value, condition?.value);

  const rebuildValue = () => {
    const next = smartValueControl(fieldSelect.value, operatorSelect.value, null);
    valueControl.replaceWith(next);
    valueControl = next;
  };
  fieldSelect.addEventListener('change', () => {
    const nextOp = smartOperatorSelect(fieldSelect.value, null);
    operatorSelect.replaceWith(nextOp);
    operatorSelect = nextOp;
    rebuildValue();
  });
  operatorSelect.addEventListener('change', rebuildValue);

  const remove = h('button', {
    class: 'tag-mini',
    type: 'button',
    'aria-label': 'Remove condition',
    title: 'Remove condition',
    text: '×',
    onclick: () => row.remove(),
  });

  row.append(fieldSelect, operatorSelect, valueControl, remove);
  dom.smartConditions.append(row);
}

function readSmartDefinition() {
  const match = document.querySelector('input[name="smart-match"]:checked')?.value === 'any' ? 'any' : 'all';
  const conditions = [];
  for (const row of dom.smartConditions.querySelectorAll('.smart-condition')) {
    const field = row.querySelector('.smart-field')?.value;
    const operator = row.querySelector('.smart-op')?.value;
    const rawValue = row.querySelector('.smart-value')?.value ?? '';
    const type = SMART_CONDITION_FIELDS[field]?.type;
    let value = rawValue;
    if (type === 'boolean') value = rawValue === 'true';
    else if (type === 'date' && operator === 'in_last_days') value = Number(rawValue);
    else value = String(rawValue).trim();
    conditions.push({ field, operator, value });
  }
  return validateSmartDefinition({ name: dom.smartName.value, match, conditions });
}

async function onSmartSubmit(event) {
  event.preventDefault();
  hideError(dom.smartError);
  const check = readSmartDefinition();
  if (!check.ok) {
    showError(dom.smartError, check.error);
    return;
  }
  const def = {
    id: `smart-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    ...check.definition,
    createdAt: Date.now(),
  };
  state.smartDefs.push(def);
  await saveSmartDefs();
  dom.dialogSmart.close();
  showToast(`Smart folder “${def.name}” created.`);
  openSmart(def.id);
}

// --------------------------------------------------------------------- undo

function pushUndo(label, run) {
  if (!state.undo || typeof run !== 'function') return null;
  const entry = { label, run };
  state.undo.push(entry);
  return entry;
}

function toastUndo(message, entry, tone) {
  if (!entry) {
    showToast(message, tone ? { tone } : {});
    return;
  }
  showToast(message, {
    actionLabel: 'UNDO',
    action: async () => {
      const result = await state.undo.run(entry);
      if (result.ok === false) {
        showToast(result.message || 'That action could no longer be reversed.', { tone: 'error' });
        return;
      }
      refreshBadge();
      showToast('Undone.');
    },
  });
}

// --------------------------------------------------------------- selection

function refreshSelectionDom() {
  const selected = state.selection.ids;
  for (const node of dom.content.querySelectorAll('.tab-row, .tab-card')) {
    const id = node.dataset.id;
    if (!id) continue;
    const on = selected.has(id);
    if (on) node.setAttribute('data-selected', 'true');
    else node.removeAttribute('data-selected');
    const box = node.querySelector('.row-select');
    if (box) box.checked = on;
  }
  renderBulkBar();
}

function clearSelection() {
  state.selection.ids.clear();
  state.selection.anchor = null;
  refreshSelectionDom();
}

function toggleSelect(id, shiftKey = false) {
  if (!id) return;
  const visible = (state.data?.items || []).map((entry) => entry.id);
  if (shiftKey && state.selection.anchor) {
    const from = visible.indexOf(state.selection.anchor);
    const to = visible.indexOf(id);
    if (from !== -1 && to !== -1) {
      const [start, end] = from < to ? [from, to] : [to, from];
      for (let i = start; i <= end; i += 1) state.selection.ids.add(visible[i]);
    }
  } else if (state.selection.ids.has(id)) {
    state.selection.ids.delete(id);
  } else {
    state.selection.ids.add(id);
  }
  state.selection.anchor = id;
  refreshSelectionDom();
}

function selectAllVisible() {
  for (const entry of state.data?.items || []) state.selection.ids.add(entry.id);
  refreshSelectionDom();
}

// ---------------------------------------------------- status / later / pin

const STATUS_CYCLE = { unread: 'in_progress', in_progress: 'completed', completed: 'unread' };

async function cycleStatus(id) {
  const entry = findEntry(id);
  if (!entry) return;
  const previous = READING_STATUS_LABELS[entry.readingStatus] ? entry.readingStatus : 'unread';
  const next = STATUS_CYCLE[previous];
  try {
    await vault.updateTab(id, { readingStatus: next });
    const undo = pushUndo('reading status change', async () => {
      try {
        await vault.updateTab(id, { readingStatus: previous });
        await load({ resetLimit: false });
        return { ok: true };
      } catch (error) {
        return { ok: false, message: error?.message || 'That status could not be restored.' };
      }
    });
    await load({ resetLimit: false });
    toastUndo(`Reading status: ${READING_STATUS_LABELS[next]}.`, undo);
  } catch (error) {
    showToast(error?.message || 'Could not change the reading status.', { tone: 'error' });
  }
}

async function toggleLater(id) {
  const entry = findEntry(id);
  if (!entry) return;
  const previous = entry.readLater === true;
  try {
    await vault.updateTab(id, { readLater: !previous });
    const undo = pushUndo('Read Later change', async () => {
      try {
        await vault.updateTab(id, { readLater: previous });
        await load({ resetLimit: false });
        return { ok: true };
      } catch (error) {
        return { ok: false, message: error?.message || 'That change could not be restored.' };
      }
    });
    await load({ resetLimit: false });
    toastUndo(previous ? 'Removed from Read Later.' : 'Marked for later reading.', undo);
  } catch (error) {
    showToast(error?.message || 'Could not update Read Later.', { tone: 'error' });
  }
}

async function togglePin(folderId) {
  const folder = state.folders.find((candidate) => candidate.id === folderId);
  if (!folder || isFavoritesFolder(folder)) return;
  const previous = folder.pinned === true;
  try {
    const result = await vault.setFolderPinned(folderId, !previous);
    const undo = pushUndo('pin change', async () => {
      try {
        await vault.setFolderPinned(folderId, previous);
        await load({ resetLimit: false });
        return { ok: true };
      } catch (error) {
        return { ok: false, message: error?.message || 'That pin could not be restored.' };
      }
    });
    await load({ resetLimit: false });
    toastUndo(
      result.pinned ? `“${folder.name}” pinned for quick access.` : `“${folder.name}” unpinned.`,
      undo,
    );
  } catch (error) {
    showToast(error?.message || 'Could not update the pin.', { tone: 'error' });
  }
}

// --------------------------------------------------------- manual ordering

async function reorderTab(id, direction) {
  const items = state.data?.items || [];
  const index = items.findIndex((entry) => entry.id === id);
  const target = index + direction;
  if (index === -1 || target < 0 || target >= items.length) return;
  const previousOrder = items.map((entry) => entry.id);
  const ordered = [...previousOrder];
  [ordered[index], ordered[target]] = [ordered[target], ordered[index]];
  try {
    await vault.reorderTabs(ordered);
    const undo = pushUndo('tab reordering', async () => {
      try {
        await vault.reorderTabs(previousOrder);
        await load({ resetLimit: false });
        return { ok: true };
      } catch (error) {
        return { ok: false, message: error?.message || 'The previous order could not be restored.' };
      }
    });
    await load({ resetLimit: false });
    toastUndo('Order updated.', undo);
  } catch (error) {
    showToast(error?.message || 'Could not reorder that tab.', { tone: 'error' });
  }
}

async function reorderSiblingFolder(id, direction) {
  const folder = state.folders.find((candidate) => candidate.id === id);
  if (!folder || isFavoritesFolder(folder)) return;
  const siblings = childrenOf(state.folders, folder.parentId ?? null);
  const index = siblings.findIndex((candidate) => candidate.id === id);
  const target = index + direction;
  if (index === -1 || target < 0 || target >= siblings.length) return;
  const previousOrder = siblings.map((candidate) => candidate.id);
  const ordered = [...previousOrder];
  [ordered[index], ordered[target]] = [ordered[target], ordered[index]];
  try {
    await vault.reorderFolders(ordered);
    const undo = pushUndo('folder reordering', async () => {
      try {
        await vault.reorderFolders(previousOrder);
        await load({ resetLimit: false });
        return { ok: true };
      } catch (error) {
        return { ok: false, message: error?.message || 'The previous order could not be restored.' };
      }
    });
    await load({ resetLimit: false });
    toastUndo('Folder order updated.', undo);
  } catch (error) {
    showToast(error?.message || 'Could not reorder that folder.', { tone: 'error' });
  }
}

// ----------------------------------------------------------------- filters

function ensureFilters() {
  if (!state.filters) {
    state.filters = {
      text: '',
      filters: {
        tags: [],
        domain: null,
        folder: null,
        favorite: null,
        readLater: null,
        status: null,
        hasNotes: null,
        savedWithinDays: null,
        openedWithinDays: null,
      },
      hasFilters: false,
    };
  }
  return state.filters;
}

function recomputeFilterFlag(parsed) {
  const f = parsed.filters;
  parsed.hasFilters = Boolean(
    f.tags.length ||
      f.domain ||
      f.folder ||
      f.favorite !== null ||
      f.readLater !== null ||
      f.status ||
      f.hasNotes !== null ||
      f.savedWithinDays !== null ||
      f.openedWithinDays !== null,
  );
}

function toggleTagFilter(tagId) {
  const parsed = ensureFilters();
  const index = parsed.filters.tags.indexOf(tagId);
  if (index === -1) parsed.filters.tags.push(tagId);
  else parsed.filters.tags.splice(index, 1);
  recomputeFilterFlag(parsed);
  state.limit = PAGE_SIZE;
  void load({ resetLimit: true });
}

function removeFilter(key, value) {
  const parsed = ensureFilters();
  if (key === 'tags') {
    parsed.filters.tags = parsed.filters.tags.filter((tagId) => tagId !== value);
  } else {
    parsed.filters[key] = null;
  }
  recomputeFilterFlag(parsed);
  if (!parsed.hasFilters) state.filters = null;
  void load({ resetLimit: true });
}

function clearFilters() {
  state.filters = null;
  void load({ resetLimit: true });
}

// -------------------------------------------------------------------- tags

async function refreshTags() {
  const next = await vault.listTags().catch(() => null);
  if (next) state.tags = next;
  renderTags();
}

async function startTagRename(tagId) {
  const tag = state.tags.find((candidate) => candidate.id === tagId);
  const button = dom.tagList.querySelector(`[data-action="rename-tag"][data-tag-id="${tagId}"]`);
  const node = button ? button.closest('.tag-node') : null;
  const nameEl = node ? node.querySelector('.tag-name') : null;
  if (!tag || !nameEl) return;

  const input = h('input', {
    class: 'tag-rename-input',
    type: 'text',
    maxlength: '40',
    value: tag.name,
    'aria-label': `Rename tag ${tag.name}`,
  });
  nameEl.replaceWith(input);
  input.focus();
  input.select();

  let settled = false;
  const commit = async () => {
    if (settled) return;
    settled = true;
    const next = input.value.trim();
    if (next && next.toLowerCase() !== tag.nameLower) {
      try {
        await vault.renameTag(tagId, next);
        await refreshTags();
        await load({ resetLimit: false });
        showToast(`Tag renamed to “${next}”. Every assignment was kept.`);
        return;
      } catch (error) {
        showToast(error?.message || 'Could not rename that tag.', { tone: 'error' });
      }
    }
    renderTags();
  };
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      void commit();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      settled = true;
      renderTags();
    }
  });
  input.addEventListener('blur', () => void commit());
}

async function deleteTagFlow(tagId) {
  const tag = state.tags.find((candidate) => candidate.id === tagId);
  if (!tag) return;
  const confirmed = await confirmDialog({
    title: 'DELETE TAG?',
    message: `Deleting “${tag.name}” removes it from ${formatNumber(tag.count)} ${plural(
      tag.count,
      'tab',
    )}. The saved pages themselves are not deleted.`,
    confirmLabel: 'DELETE TAG',
  });
  if (!confirmed) return;

  try {
    const result = await vault.deleteTag(tagId);
    await refreshTags();
    if (state.filters) removeFilter('tags', tagId);
    else await load({ resetLimit: false });
    const undo = pushUndo('tag deletion', async () => {
      try {
        await vault.restoreTag(result.deletedTagRecord, result.associations);
        await refreshTags();
        await load({ resetLimit: false });
        return { ok: true };
      } catch (error) {
        return { ok: false, message: error?.message || 'That tag could not be restored.' };
      }
    });
    toastUndo(`Tag “${result.deletedTag}” deleted. The pages were not affected.`, undo);
  } catch (error) {
    showToast(error?.message || 'Could not delete that tag.', { tone: 'error' });
  }
}

// ------------------------------------------------------------- bulk actions

async function onBulkAction(action) {
  const ids = [...state.selection.ids];
  if (!ids.length && action !== 'all' && action !== 'none') return;

  switch (action) {
    case 'all':
      selectAllVisible();
      return;
    case 'none':
      clearSelection();
      return;
    case 'trash':
      await bulkTrash(ids);
      return;
    case 'restore':
      await bulkRestore(ids);
      return;
    case 'delete':
      await bulkDelete(ids);
      return;
    case 'fav':
      await bulkFavorite(ids);
      return;
    case 'later':
      await bulkLater(ids);
      return;
    case 'open':
      await bulkOpen(ids);
      return;
    case 'tag':
      showBulkTagPicker('add');
      return;
    case 'untag':
      showBulkTagPicker('remove');
      return;
    default:
      return;
  }
}

async function bulkMove(folderId, ids = [...state.selection.ids]) {
  if (!folderId || !ids.length) return;
  const previous = ids
    .map((id) => findEntry(id))
    .filter(Boolean)
    .map((entry) => ({ id: entry.id, folderId: entry.folderId, folderName: entry.folderName }));
  const folder = state.folders.find((candidate) => candidate.id === folderId);
  try {
    const result = await vault.bulkUpdateTabs(ids, { folderId });
    const undo = pushUndo('bulk move', async () => {
      try {
        for (const item of previous) await vault.updateTab(item.id, { folderId: item.folderId });
        await load({ resetLimit: false });
        return { ok: true };
      } catch (error) {
        return { ok: false, message: error?.message || 'The previous folders could not be restored.' };
      }
    });
    await load({ resetLimit: false });
    refreshBadge();
    const skipped = result.missing?.length ? ` ${result.missing.length} could not be found.` : '';
    toastUndo(
      `${result.updated} ${plural(result.updated, 'tab')} moved to ${folder?.name || 'folder'}.${skipped}`,
      undo,
    );
  } catch (error) {
    showToast(error?.message || 'Could not move the selected tabs.', { tone: 'error' });
  }
}

async function bulkSetStatus(status, ids = [...state.selection.ids]) {
  if (!READING_STATUS_LABELS[status] || !ids.length) return;
  const previous = ids
    .map((id) => findEntry(id))
    .filter(Boolean)
    .map((entry) => ({
      id: entry.id,
      status: READING_STATUS_LABELS[entry.readingStatus] ? entry.readingStatus : 'unread',
    }));
  try {
    const result = await vault.bulkUpdateTabs(ids, { readingStatus: status });
    const undo = pushUndo('bulk status change', async () => {
      try {
        for (const item of previous) await vault.updateTab(item.id, { readingStatus: item.status });
        await load({ resetLimit: false });
        return { ok: true };
      } catch (error) {
        return { ok: false, message: error?.message || 'The previous statuses could not be restored.' };
      }
    });
    await load({ resetLimit: false });
    toastUndo(`${result.updated} ${plural(result.updated, 'tab')} set to ${READING_STATUS_LABELS[status]}.`, undo);
  } catch (error) {
    showToast(error?.message || 'Could not change the reading status.', { tone: 'error' });
  }
}

async function bulkFavorite(ids) {
  const entries = ids.map(findEntry).filter(Boolean);
  if (!entries.length) return;
  const next = !entries.every((entry) => entry.favorite === true);
  const previous = entries.map((entry) => ({ id: entry.id, favorite: entry.favorite === true }));
  try {
    const result = await vault.bulkUpdateTabs(ids, { favorite: next });
    const undo = pushUndo('bulk favorite change', async () => {
      try {
        for (const item of previous) await vault.updateTab(item.id, { favorite: item.favorite });
        await load({ resetLimit: false });
        return { ok: true };
      } catch (error) {
        return { ok: false, message: error?.message || 'The previous favorites could not be restored.' };
      }
    });
    await load({ resetLimit: false });
    toastUndo(
      `${result.updated} ${plural(result.updated, 'tab')} ${next ? 'added to' : 'removed from'} Favorites.`,
      undo,
    );
  } catch (error) {
    showToast(error?.message || 'Could not update favorites.', { tone: 'error' });
  }
}

async function bulkLater(ids) {
  const entries = ids.map(findEntry).filter(Boolean);
  if (!entries.length) return;
  const next = !entries.every((entry) => entry.readLater === true);
  const previous = entries.map((entry) => ({ id: entry.id, readLater: entry.readLater === true }));
  try {
    const result = await vault.bulkUpdateTabs(ids, { readLater: next });
    const undo = pushUndo('bulk Read Later change', async () => {
      try {
        for (const item of previous) await vault.updateTab(item.id, { readLater: item.readLater });
        await load({ resetLimit: false });
        return { ok: true };
      } catch (error) {
        return { ok: false, message: error?.message || 'The previous state could not be restored.' };
      }
    });
    await load({ resetLimit: false });
    toastUndo(
      `${result.updated} ${plural(result.updated, 'tab')} ${
        next ? 'marked for later reading' : 'removed from Read Later'
      }.`,
      undo,
    );
  } catch (error) {
    showToast(error?.message || 'Could not update Read Later.', { tone: 'error' });
  }
}

async function bulkOpen(ids) {
  const entries = ids
    .map(findEntry)
    .filter(Boolean)
    .filter((entry) => safeHttpUrlForOpening(entry.url));
  if (!entries.length) {
    showToast('None of the selected entries have a valid http(s) URL.', { tone: 'error' });
    return;
  }
  const MAX_BULK_OPEN = 25;
  const usable = entries.slice(0, MAX_BULK_OPEN);
  if (usable.length > 3 || entries.length > usable.length) {
    const confirmed = await confirmDialog({
      title: 'OPEN SELECTED TABS?',
      message: `This will open ${usable.length} ${plural(
        usable.length,
        'tab',
      )} in new browser tabs${
        entries.length > usable.length ? ` (only the first ${MAX_BULK_OPEN} are opened)` : ''
      }. Your browser may ask for permission the first time.`,
      confirmLabel: `OPEN ${usable.length}`,
      danger: false,
    });
    if (!confirmed) return;
  }
  let opened = 0;
  for (const entry of usable) {
    try {
      await chrome.tabs.create({ url: safeHttpUrlForOpening(entry.url), active: opened === 0 });
      opened += 1;
      try {
        await vault.recordOpen(entry.id);
      } catch {
        /* open-history is best-effort local metadata */
      }
    } catch {
      break;
    }
  }
  showToast(`Opened ${opened} ${plural(opened, 'tab')}.`);
}

async function bulkTrash(ids) {
  const confirmed = await confirmDialog({
    title: 'MOVE SELECTED TO TRASH?',
    message: `${formatNumber(ids.length)} selected ${plural(
      ids.length,
      'tab',
    )} will move to Trash. Nothing is permanently deleted and the whole action can be undone.`,
    confirmLabel: 'MOVE TO TRASH',
  });
  if (!confirmed) return;
  try {
    const result = await vault.bulkTrash(ids);
    const undo = pushUndo('bulk trash', async () => {
      try {
        const restored = await vault.bulkRestore(ids);
        await load({ resetLimit: false });
        refreshBadge();
        if (restored.restored < ids.length) {
          return {
            ok: false,
            message: `Only ${restored.restored} of ${ids.length} tabs could be restored.`,
          };
        }
        return { ok: true };
      } catch (error) {
        return { ok: false, message: error?.message || 'The tabs could not be restored.' };
      }
    });
    clearSelection();
    await load({ resetLimit: false });
    refreshBadge();
    const skipped = result.missing?.length ? ` ${result.missing.length} could not be found.` : '';
    toastUndo(`${result.trashed} ${plural(result.trashed, 'tab')} moved to Trash.${skipped}`, undo);
  } catch (error) {
    showToast(error?.message || 'Could not move the selected tabs to Trash.', { tone: 'error' });
  }
}

async function bulkRestore(ids) {
  try {
    const result = await vault.bulkRestore(ids);
    const undo = pushUndo('bulk restore', async () => {
      try {
        await vault.bulkTrash(ids);
        await load({ resetLimit: false });
        refreshBadge();
        return { ok: true };
      } catch (error) {
        return { ok: false, message: error?.message || 'That could not be reversed.' };
      }
    });
    clearSelection();
    await load({ resetLimit: false });
    refreshBadge();
    toastUndo(`${result.restored} ${plural(result.restored, 'tab')} restored.`, undo);
  } catch (error) {
    showToast(error?.message || 'Could not restore the selected tabs.', { tone: 'error' });
  }
}

async function bulkDelete(ids) {
  const confirmed = await confirmDialog({
    title: 'DELETE SELECTED FOREVER?',
    message: `${formatNumber(ids.length)} selected ${plural(
      ids.length,
      'tab',
    )} will be permanently removed from the vault. This cannot be undone. Export a backup first if you are unsure.`,
    confirmLabel: 'DELETE FOREVER',
    extra: { label: `I understand this permanently deletes ${ids.length} saved ${plural(ids.length, 'tab')}.` },
  });
  if (!confirmed) return;
  if (confirmed.extra !== true) {
    showToast('Tick the confirmation box first — permanent deletion needs an explicit acknowledgement.', {
      tone: 'error',
    });
    return;
  }
  try {
    const result = await vault.bulkDeleteForever(ids);
    clearSelection();
    await load({ resetLimit: false });
    refreshBadge();
    showToast(`${result.deleted} ${plural(result.deleted, 'tab')} permanently deleted. This could not be undone.`);
  } catch (error) {
    showToast(error?.message || 'Could not delete the selected tabs.', { tone: 'error' });
  }
}

function showBulkTagPicker(mode) {
  const bar = dom.bulkActions;
  const existing = bar.querySelector('.bulk-tag-picker');
  if (existing) existing.remove();

  const select = h(
    'select',
    {
      class: 'move-select bulk-tag-picker',
      'aria-label': mode === 'add' ? 'Choose a tag to add' : 'Choose a tag to remove',
    },
    [h('option', { value: '', text: mode === 'add' ? 'Tag…' : 'Untag…' })],
  );
  for (const tag of state.tags) {
    select.append(h('option', { value: tag.id, text: tag.name }));
  }
  if (mode === 'add') {
    select.append(h('option', { value: '__new__', text: '+ New tag…' }));
  }
  if (!state.tags.length && mode === 'remove') {
    showToast('No tags exist yet.', { tone: 'error' });
    return;
  }

  select.addEventListener('change', async () => {
    const value = select.value;
    if (!value) return;
    if (value === '__new__') {
      const input = h('input', {
        class: 'move-select bulk-tag-picker',
        type: 'text',
        maxlength: '40',
        list: 'tag-suggestions',
        placeholder: 'new tag, Enter',
        'aria-label': 'New tag name',
      });
      select.replaceWith(input);
      input.focus();
      const apply = async () => {
        const name = input.value.trim();
        if (!name) {
          input.remove();
          return;
        }
        try {
          const { tag } = await vault.createTag(name);
          await refreshTags();
          await applyBulkTag(tag.id, 'add');
        } catch (error) {
          showToast(error?.message || 'Could not create that tag.', { tone: 'error' });
        }
      };
      input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          void apply();
        } else if (event.key === 'Escape') {
          input.remove();
        }
      });
      input.addEventListener('blur', () => {
        if (document.body.contains(input)) input.remove();
      });
      return;
    }
    select.remove();
    await applyBulkTag(value, mode);
  });
  bar.append(select);
  select.focus();
}

async function applyBulkTag(tagId, mode) {
  const ids = [...state.selection.ids];
  if (!ids.length) return;
  const tag = state.tags.find((candidate) => candidate.id === tagId);
  const previous = ids
    .map((id) => findEntry(id))
    .filter(Boolean)
    .map((entry) => ({ id: entry.id, tags: [...(entry.tags || [])] }));
  try {
    const result = await vault.bulkTagTabs(ids, tagId, mode);
    const undo = pushUndo('bulk tag change', async () => {
      try {
        for (const item of previous) await vault.setTabTags(item.id, item.tags);
        await load({ resetLimit: false });
        return { ok: true };
      } catch (error) {
        return { ok: false, message: error?.message || 'The previous tags could not be restored.' };
      }
    });
    await refreshTags();
    await load({ resetLimit: false });
    const verb = mode === 'remove' ? 'removed from' : 'added to';
    toastUndo(`${result.updated} ${plural(result.updated, 'tab')} ${verb} “${tag?.name || 'tag'}”.`, undo);
  } catch (error) {
    showToast(error?.message || 'Could not update those tags.', { tone: 'error' });
  }
}

// -------------------------------------------------------- edit dialog (tags)

function renderEditTags() {
  dom.editTagChips.replaceChildren();
  for (const tagId of state.editTags || []) {
    const tag = state.tags.find((candidate) => candidate.id === tagId);
    const chip = h('span', { class: 'tag-chip' }, [
      h('span', { text: tag ? tag.name : 'unknown tag' }),
      h('button', {
        type: 'button',
        'aria-label': `Remove tag ${tag ? tag.name : ''}`,
        text: '×',
        onclick: () => {
          state.editTags = (state.editTags || []).filter((id) => id !== tagId);
          renderEditTags();
        },
      }),
    ]);
    if (tag?.color) chip.style.setProperty('--tag-accent', tag.color);
    dom.editTagChips.append(chip);
  }
}

async function addEditTagFromInput() {
  const normalized = normalizeTagName(dom.editTagInput.value);
  if (!normalized.ok) {
    showToast(normalized.error, { tone: 'error' });
    return;
  }
  let tag = state.tags.find((candidate) => candidate.nameLower === normalized.nameLower);
  if (!tag) {
    try {
      const created = await vault.createTag(normalized.name);
      tag = created.tag;
      await refreshTags();
    } catch (error) {
      showToast(error?.message || 'Could not create that tag.', { tone: 'error' });
      return;
    }
  }
  state.editTags = state.editTags || [];
  if (!state.editTags.includes(tag.id)) state.editTags.push(tag.id);
  dom.editTagInput.value = '';
  renderEditTags();
}

// ---------------------------------------------------------- folder dialog

function populateFolderParents(excludeId = null) {
  dom.folderParent.replaceChildren();
  dom.folderParent.append(h('option', { value: '', text: '— Root level —' }));
  const excluded = excludeId
    ? new Set([excludeId, ...childrenOf(state.folders, excludeId).map((folder) => folder.id)])
    : new Set();
  for (const folder of state.folders) {
    if (isFavoritesFolder(folder) || excluded.has(folder.id)) continue;
    dom.folderParent.append(
      h('option', { value: folder.id, text: pathLabel(state.folders, folder.id, ' / ') }),
    );
  }
}

function populateFolderIcons() {
  dom.folderIcons.replaceChildren();
  dom.folderIcons.append(
    h(
      'button',
      {
        class: 'folder-icon-btn',
        type: 'button',
        'data-icon': '',
        'aria-label': 'Default folder icon',
        title: 'Default',
      },
      [folderIconSvg('default', 18)],
    ),
  );
  for (const id of FOLDER_ICON_IDS) {
    if (id === 'default') continue;
    dom.folderIcons.append(
      h(
        'button',
        {
          class: 'folder-icon-btn',
          type: 'button',
          'data-icon': id,
          'aria-label': `Icon: ${id}`,
          title: id,
        },
        [folderIconSvg(id, 18)],
      ),
    );
  }
  updateFolderIconSelection();
}

function updateFolderIconSelection() {
  for (const button of dom.folderIcons.querySelectorAll('.folder-icon-btn')) {
    const active = (button.getAttribute('data-icon') || '') === (state.folderIcon || '');
    button.setAttribute('aria-pressed', active ? 'true' : 'false');
  }
}

// -------------------------------------------------------- drag & drop (009)

function dragSourceFromEvent(event) {
  if (!(event.target instanceof Element)) return null;
  const element = event.target.closest('[draggable="true"]');
  if (!element) return null;
  // Never start a drag from interactive controls or a text selection.
  if (event.target.closest('button, input, select, textarea, a, label')) return null;
  const selection = typeof getSelection === 'function' ? getSelection().toString() : '';
  if (selection) return null;
  const kind = element.dataset.dragKind;
  if (kind !== 'tab' && kind !== 'folder') return null;
  const id = element.dataset.id;
  if (!id) return null;
  if (kind === 'tab' && state.view === 'trash') return null;
  return { kind, id, element };
}

function folderTargetFromEvent(event) {
  if (!(event.target instanceof Element)) return null;
  const explicit = event.target.closest('[data-folder-id]');
  if (explicit) {
    const id = explicit.getAttribute('data-folder-id');
    if (id) return id;
  }
  const dragNode = event.target.closest('[data-drag-kind="folder"]');
  if (dragNode) return dragNode.dataset.id || null;
  return null;
}

function clearDragHighlights() {
  for (const node of dom.content.querySelectorAll('.drop-ok, .drop-no')) {
    node.classList.remove('drop-ok', 'drop-no');
  }
  for (const node of dom.folderList.querySelectorAll('.drop-ok, .drop-no')) {
    node.classList.remove('drop-ok', 'drop-no');
  }
}

function isDescendantTarget(folderId, targetId) {
  if (!folderId || !targetId) return false;
  if (folderId === targetId) return true;
  return childrenOf(state.folders, folderId).some((child) => isDescendantTarget(child.id, targetId));
}

function onDragStart(event) {
  const source = dragSourceFromEvent(event);
  if (!source) {
    event.preventDefault();
    return;
  }
  if (source.kind === 'tab') {
    const ids = state.selection.ids.has(source.id) ? [...state.selection.ids] : [source.id];
    state.drag = { kind: 'tab', id: source.id, ids, element: source.element };
  } else {
    state.drag = { kind: 'folder', id: source.id, ids: [source.id], element: source.element };
  }
  source.element.setAttribute('data-dragging', 'true');
  try {
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', source.id);
  } catch {
    /* some browsers restrict dataTransfer outside dragstart */
  }
}

function onDragOver(event) {
  const drag = state.drag;
  if (!drag) return;
  const overElement =
    event.target instanceof Element
      ? event.target.closest('.tab-row, .tab-card, .folder-card, .folder-list-row, .folder-node')
      : null;
  clearDragHighlights();
  if (!overElement) return;

  let valid = false;
  let reorderTarget = false;

  if (drag.kind === 'tab') {
    const targetFolder = folderTargetFromEvent(event);
    const targetRow = overElement.closest('.tab-row, .tab-card');
    if (targetFolder && targetFolder !== FAVORITES_FOLDER_ID) {
      valid = true;
    } else if (targetRow && targetRow.dataset.id !== drag.id && state.sort === 'manual') {
      valid = true;
      reorderTarget = true;
    } else if (targetRow && targetRow.dataset.id !== drag.id) {
      // Reordering is only meaningful in Manual order — show it as unavailable.
      overElement.classList.add('drop-no');
      return;
    }
  } else {
    const targetFolder = folderTargetFromEvent(event);
    if (targetFolder && targetFolder !== drag.id && !isDescendantTarget(drag.id, targetFolder)) {
      valid = true;
    } else if (!targetFolder && state.view === 'folders') {
      valid = true; // drop on the folders view background = move to root
    }
  }

  if (!valid) {
    overElement.classList.add('drop-no');
    return;
  }
  overElement.classList.add('drop-ok');
  event.preventDefault();
  try {
    event.dataTransfer.dropEffect = 'move';
  } catch {
    /* ignore */
  }
  state.drag.over = overElement;
  state.drag.reorderTarget = reorderTarget;
}

function onDragLeave() {
  clearDragHighlights();
}

async function onDrop(event) {
  const drag = state.drag;
  if (!drag) return;
  event.preventDefault();
  const targetElement = drag.over || null;
  clearDragHighlights();

  try {
    if (drag.kind === 'tab') {
      const targetFolder = folderTargetFromEvent(event);
      const targetRow =
        event.target instanceof Element ? event.target.closest('.tab-row, .tab-card') : null;
      if (targetFolder && targetFolder !== FAVORITES_FOLDER_ID) {
        const ids = drag.ids.filter((id) => {
          const entry = findEntry(id);
          return entry && entry.folderId !== targetFolder;
        });
        if (ids.length) await bulkMove(targetFolder, ids);
        else await load({ resetLimit: false });
        return;
      }
      if (drag.reorderTarget && targetRow?.dataset.id && state.sort === 'manual') {
        await dropReorderTabs(drag.ids[0], targetRow.dataset.id);
        return;
      }
      await load({ resetLimit: false });
      return;
    }

    // Folder drags: into another folder, or onto the folders view = root.
    const targetFolder = folderTargetFromEvent(event);
    if (targetFolder && targetFolder !== drag.id && !isDescendantTarget(drag.id, targetFolder)) {
      await moveFolderTo(drag.id, targetFolder);
      return;
    }
    if (!targetFolder && state.view === 'folders') {
      const folder = state.folders.find((candidate) => candidate.id === drag.id);
      if (folder && (folder.parentId ?? null) !== null) await moveFolderTo(drag.id, null);
      else await load({ resetLimit: false });
      return;
    }
    await load({ resetLimit: false });
  } finally {
    if (targetElement) targetElement.classList.remove('drop-ok', 'drop-no');
    state.drag = null;
  }
}

function onDragEnd() {
  clearDragHighlights();
  for (const node of document.querySelectorAll('[data-dragging]')) node.removeAttribute('data-dragging');
  state.drag = null;
}

async function dropReorderTabs(dragId, targetId) {
  const items = state.data?.items || [];
  const from = items.findIndex((entry) => entry.id === dragId);
  const to = items.findIndex((entry) => entry.id === targetId);
  if (from === -1 || to === -1 || from === to) {
    await load({ resetLimit: false });
    return;
  }
  const previousOrder = items.map((entry) => entry.id);
  const ordered = [...previousOrder];
  ordered.splice(from, 1);
  ordered.splice(to, 0, dragId);
  try {
    await vault.reorderTabs(ordered);
    const undo = pushUndo('tab reordering', async () => {
      try {
        await vault.reorderTabs(previousOrder);
        await load({ resetLimit: false });
        return { ok: true };
      } catch (error) {
        return { ok: false, message: error?.message || 'The previous order could not be restored.' };
      }
    });
    await load({ resetLimit: false });
    toastUndo('Order updated.', undo);
  } catch (error) {
    showToast(error?.message || 'Could not reorder that tab.', { tone: 'error' });
  }
}

async function moveFolderTo(folderId, parentId) {
  const folder = state.folders.find((candidate) => candidate.id === folderId);
  if (!folder) return;
  const previousParent = folder.parentId ?? null;
  if (previousParent === (parentId ?? null)) {
    await load({ resetLimit: false });
    return;
  }
  try {
    await vault.moveFolder(folderId, { parentId });
    const undo = pushUndo('folder move', async () => {
      try {
        await vault.moveFolder(folderId, { parentId: previousParent });
        await load({ resetLimit: false });
        return { ok: true };
      } catch (error) {
        return { ok: false, message: error?.message || 'The folder could not be moved back.' };
      }
    });
    await load({ resetLimit: false });
    const destination = parentId
      ? `into “${state.folders.find((candidate) => candidate.id === parentId)?.name || 'folder'}”`
      : 'to the root level';
    toastUndo(`“${folder.name}” moved ${destination}.`, undo);
  } catch (error) {
    showToast(error?.message || 'That folder move is not allowed.', { tone: 'error' });
    await load({ resetLimit: false });
  }
}

function wireDragEvents() {
  for (const surface of [dom.content, dom.folderList]) {
    surface.addEventListener('dragstart', onDragStart);
    surface.addEventListener('dragover', onDragOver);
    surface.addEventListener('dragleave', onDragLeave);
    surface.addEventListener('drop', onDrop);
    surface.addEventListener('dragend', onDragEnd);
  }
}
