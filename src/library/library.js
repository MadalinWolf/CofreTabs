/**
 * CofreTabs library page.
 *
 * Runs as an extension page, talks to IndexedDB directly, and opens saved
 * pages through chrome.tabs. All user-controlled strings are rendered with
 * textContent. No network requests are made.
 */
import { getVault } from '../storage/vault.js';
import { normalizeBackupData } from '../lib/backup.js';
import { compactUrl, normalizePageUrl, parsePageUrl, safeHttpUrlForOpening } from '../lib/url.js';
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
  MAX_FOLDER_DEPTH,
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
import { COMMANDS, matchCommands, workspaceCommands } from '../lib/commands.js';
import {
  SHORTCUT_ACTIONS,
  classifyOpenTabs,
  computeStats,
  isReservedShortcut,
  parseBookmarksHtml,
  planSessionRestore,
  shortcutFromEvent,
  validateShortcutMap,
  windowsThatWouldClose,
} from '../lib/productivity.js';
import {
  AUTO_LOCK_OPTIONS,
  DEFAULT_AUTO_LOCK_MINUTES,
  assertGen,
  assertSession,
  changeMasterPassword,
  checkAutoLock,
  decryptPrivate,
  disableRecoveryKey,
  encryptPrivate,
  getVaultPrefs,
  getVaultStatus,
  isUnlocked,
  isVaultEnabled,
  lockVault,
  regenerateRecoveryKey,
  setVaultPrefs,
  setupPrivateVault,
  touchActivity,
  unlockWithPassword,
  unlockWithRecoveryKey,
} from '../lib/private-vault.js';
import { VaultCryptoError, passwordStrength, validatePassword } from '../lib/vault-crypto.js';
import { TAB_SCRUB, entryPrivacy } from '../storage/vault.js';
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
import {
  errorMessage,
  formatDateFor,
  formatNumberFor,
  getDictionary,
  resolveLanguage,
  translate,
  translatePlural,
} from '../lib/i18n.js';
import { MSG } from '../lib/messages.js';

const PAGE_SIZE = 200;
const ALLOWED_VIEWS = new Set(['all', 'recent', 'folders', 'trash', 'folder', 'smart', 'sessions', 'stats', 'ghost']);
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
  lang: 'en',
  multiTabs: [],
  multiBusy: false,
  multiRestricted: 0,
  multiIncognito: 0,
  multiCurrentWindow: null,
  multiAllTabs: [],
  pendingMulti: false,
  workspaces: [],
  workspaceId: null,
  wsFolderDraft: new Set(),
  workspaceDialogMode: 'create',
  workspaceEditingId: null,
  workspaceColorTouched: false,
  sessions: [],
  sessionDraftEntries: [],
  sessionCloseIds: [],
  sessionCloseable: false,
  sessionEditId: null,
  sessionRestoreId: null,
  sessionRestoreChecked: new Set(),
  bmTree: null,
  bmUnchecked: new Set(),
  bmCounts: { bookmarks: 0, folders: 0 },
  bmInvalid: 0,
  bmImportBusy: false,
  bmSource: '',
  paletteReturnFocus: null,
  paletteIndex: 0,
  paletteItems: [],
  shortcuts: {},
  kbCapturing: null,
  kbCaptureError: null,
  // Private Vault (Batch 005)
  vaultStatus: null,
  ghostItems: [],
  ghostFolders: [],
  ghostTrashed: [],
  ghostFilter: null,
  protectCtx: null,
  pendingVaultAction: null,
  unlockMode: 'password',
  unlockTimer: null,
  recoveryDraft: null,
  importHasPrivate: false,
  importPrivateConfig: null,
  importSameVault: false,
  backupReminder: null,
  editingResolved: null,
  version: '1.4.0',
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
    'btn-multi-save',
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
    'language-select',
    'dialog-multi',
    'multi-permission',
    'multi-permission-grant',
    'multi-permission-denied',
    'multi-body',
    'multi-select-window',
    'multi-select-all',
    'multi-select-none',
    'multi-count',
    'multi-note',
    'multi-list',
    'multi-destination',
    'multi-close-dups',
    'multi-new-folder-wrap',
    'multi-new-folder',
    'multi-results',
    'multi-error',
    'multi-save',
    'multi-save-close',
    'workspace-select',
    'workspace-actions',
    'workspace-hint',
    'btn-workspace-new',
    'btn-workspace-edit',
    'btn-workspace-folders',
    'btn-workspace-delete',
    'dialog-workspace',
    'form-workspace',
    'dialog-workspace-title',
    'workspace-name',
    'workspace-description',
    'workspace-color',
    'workspace-emoji',
    'workspace-icon',
    'workspace-submit',
    'workspace-error',
    'dialog-workspace-folders',
    'workspace-folder-list',
    'workspace-folders-save',
    'nav-count-sessions',
    'dialog-session-save',
    'form-session-save',
    'session-name',
    'session-description',
    'session-workspace',
    'session-entries-count',
    'session-close-wrap',
    'session-close-tabs',
    'session-error',
    'session-save-submit',
    'dialog-session-edit',
    'session-edit-name',
    'session-edit-description',
    'session-edit-workspace',
    'session-edit-entries',
    'session-edit-error',
    'session-edit-submit',
    'dialog-session-restore',
    'session-restore-count',
    'session-restore-entries',
    'session-restore-dest',
    'session-restore-dups',
    'session-restore-results',
    'session-restore-error',
    'session-restore-submit',
    'btn-bookmark-import',
    'dialog-bookmarks',
    'bm-file',
    'bm-browser',
    'bm-browser-note',
    'bm-error',
    'bm-preview',
    'bm-counts',
    'bm-select-all',
    'bm-select-none',
    'bm-selected',
    'bm-tree',
    'bm-destination',
    'bm-new-folder-wrap',
    'bm-new-folder',
    'bm-dups-note',
    'bm-results',
    'bm-import-submit',
    'btn-palette',
    'dialog-palette',
    'palette-input',
    'palette-list',
    'btn-keyboard',
    'dialog-keyboard',
    'kb-conflict-note',
    'vault-status-row',
    'vault-hint',
    'btn-security-dashboard',
    'nav-ghost',
    'nav-count-ghost',
    'btn-export-complete',
    'backup-reminder',
    'edit-protect',
    'dialog-vault-setup',
    'form-vault-setup',
    'vault-password',
    'vault-password-confirm',
    'vault-password-reveal',
    'vault-strength',
    'vault-autolock',
    'vault-with-recovery',
    'vault-setup-error',
    'vault-setup-submit',
    'dialog-vault-unlock',
    'form-vault-unlock',
    'unlock-password',
    'unlock-password-reveal',
    'unlock-recovery',
    'unlock-countdown',
    'unlock-error',
    'unlock-toggle-mode',
    'unlock-submit',
    'unlock-password-group',
    'unlock-recovery-group',
    'dialog-vault-password',
    'form-vault-password',
    'pw-current',
    'pw-new',
    'pw-new-confirm',
    'pw-change-strength',
    'pw-change-error',
    'pw-change-submit',
    'dialog-vault-recovery',
    'recovery-show-group',
    'recovery-manage-group',
    'recovery-key-value',
    'recovery-copy',
    'recovery-csv',
    'recovery-stored',
    'recovery-state',
    'recovery-auth-field',
    'recovery-auth-password',
    'recovery-error',
    'recovery-disable',
    'recovery-regenerate',
    'dialog-protect',
    'form-protect',
    'protect-target',
    'protect-error',
    'protect-submit',
    'dialog-security',
    'security-state',
    'security-autolock',
    'security-ghost-conceal',
    'security-logo-hold',
    'security-change-pw',
    'security-recovery',
    'security-export-normal',
    'security-export-complete',
    'security-backup-reminder',
    'security-backup-state',
    'security-emergency-lock',
    'security-error',
    'import-private',
    'import-private-password',
    'import-private-replace-row',
    'workspace-section',
    'keyboard-section',
    'kb-list',
    'kb-reset',
    'kb-browser',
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

// ------------------------------------------------------------------ i18n

/** Translates a stable key in the active language (Task 026). */
function t(key, params) {
  return translate(state.lang, key, params);
}

/** Count-aware translation (uses key_one/key_other when present). */
function tn(key, count, params) {
  return translatePlural(state.lang, key, count, params);
}

/** Translated text for a thrown error (stable code → message → fallback). */
function errText(error) {
  return errorMessage(state.lang, error?.code, error?.message || String(error || ''));
}

function localeNumber(value) {
  return formatNumberFor(state.lang, value);
}

function localeDate(timestamp) {
  return formatDateFor(state.lang, timestamp);
}

/**
 * Applies the language to every marked element in the static markup and to
 * every text/attribute whose English source exists in the dictionary (the
 * English-source convention: no markup annotations are needed for legacy
 * strings; dynamic renders re-translate through t() on the next paint).
 */
// Static-translation pass must never touch user-generated content (folder
// names, tab titles, tags, session names… live inside these containers).
const DYNAMIC_REGIONS =
  '#content, #folder-list, #pinned-list, #tag-list, #smart-list, #kb-list, ' +
  '#workspace-select, #workspace-folder-list, #palette-list, #multi-list, ' +
  '#bm-tree, #session-edit-entries, #session-restore-entries, .stats-view, ' +
  '.session-list, #filter-chips, #bulk-actions, #notice, #result-count, ' +
  '#view-title, #view-kicker, #language-hint, #workspace-hint, #multi-note';

function applyLanguage() {
  document.documentElement.lang = state.lang === 'es' ? 'es' : 'en';
  for (const node of document.querySelectorAll('[data-i18n]')) {
    const key = node.getAttribute('data-i18n');
    if (key) node.textContent = t(key);
  }
  for (const node of document.querySelectorAll('[data-i18n-attr]')) {
    const spec = node.getAttribute('data-i18n-attr') || '';
    for (const pair of spec.split(';')) {
      const [attr, key] = pair.split(':').map((part) => part.trim());
      if (attr && key) node.setAttribute(attr, t(key));
    }
  }
  // English-source pass over the static document. Originals are remembered
  // per node/attribute so switching back to English restores them exactly.
  const dict = getDictionary(state.lang);
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const texts = [];
  while (walker.nextNode()) texts.push(walker.currentNode);
  for (const node of texts) {
    const parent = node.parentElement;
    if (!parent) continue;
    const tag = parent.tagName;
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT') continue;
    if (parent.closest('[data-i18n]')) continue;
    if (parent.closest(DYNAMIC_REGIONS)) continue;
    const current = node.nodeValue;
    const normalized = current.replace(/\s+/g, ' ').trim();
    if (!normalized) continue;
    if (node.__ctI18nOrig === undefined) node.__ctI18nOrig = normalized;
    const target = dict[node.__ctI18nOrig];
    if (typeof target !== 'string') continue;
    const lead = (current.match(/^\s*/) || [''])[0];
    const trail = (current.match(/\s*$/) || [''])[0];
    const next = lead + target + trail;
    if (next !== current) node.nodeValue = next;
  }
  for (const attr of ['placeholder', 'aria-label', 'title', 'alt']) {
    for (const el of document.querySelectorAll(`[${attr}]`)) {
      const value = el.getAttribute(attr);
      if (!value) continue;
      const key = `__ctI18n_${attr}`;
      if (el[key] === undefined) el[key] = value.replace(/\s+/g, ' ').trim();
      const target = dict[el[key]];
      if (typeof target === 'string' && target !== value) el.setAttribute(attr, target);
    }
  }
  if (dom.versionLabel) dom.versionLabel.textContent = `v${state.version}`;
}

async function setLanguage(pref) {
  const raw = ['auto', 'en', 'es'].includes(pref) ? pref : 'auto';
  state.langPref = raw;
  const resolved = resolveLanguage(raw, navigator.language);
  state.lang = resolved;
  try {
    await vault.setLanguage(raw);
  } catch {
    /* preference persistence is best-effort */
  }
  applyLanguage();
  renderAll();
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
  state.workspaceId = loadWorkspacePreference() || null;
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
    const langPref = await vault.getLanguage().catch(() => 'auto');
    state.langPref = langPref;
    state.lang = resolveLanguage(langPref, navigator.language);
    applyLanguage();
    if (dom.languageSelect) dom.languageSelect.value = langPref;
    const shortcutMap = await vault.getShortcuts().catch(() => null);
    if (shortcutMap) state.shortcuts = shortcutMap.shortcuts;
    await syncAppearance();
    await load({ resetLimit: true });
    if (state.pendingMulti) {
      state.pendingMulti = false;
      // Page load is not a user gesture: without the optional permission the
      // dialog opens on its explanatory grant block instead of prompting.
      setTimeout(() => void startMultiSaveFlow(false), 0);
    }
    startVaultWatchdog();
    // Auto-lock activity model (Task 036): input inside THIS trusted page
    // only — ordinary websites are never observed.
    document.addEventListener('pointerdown', () => touchActivity(), { passive: true });
    document.addEventListener('keydown', () => touchActivity(), { passive: true });
    document.addEventListener('scroll', () => touchActivity(), { passive: true, capture: true });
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
  const action = params.get('action');
  if (action === 'multi') state.pendingMulti = true;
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
  if (dom.btnMultiSave) dom.btnMultiSave.addEventListener('click', () => void startMultiSaveFlow(true));
  if (dom.multiPermissionGrant) {
    dom.multiPermissionGrant.addEventListener('click', () => void grantMultiPermission());
  }
  if (dom.multiSelectWindow) {
    dom.multiSelectWindow.addEventListener('click', () => setMultiSelection((item) => item.current));
  }
  if (dom.multiSelectAll) dom.multiSelectAll.addEventListener('click', () => setMultiSelection(() => true));
  if (dom.multiSelectNone) dom.multiSelectNone.addEventListener('click', () => setMultiSelection(() => false));
  if (dom.multiSave) dom.multiSave.addEventListener('click', () => void runMultiSave(false));
  if (dom.multiSaveClose) dom.multiSaveClose.addEventListener('click', () => void runMultiSave(true));
  if (dom.multiDestination) {
    dom.multiDestination.addEventListener('change', () => {
      dom.multiNewFolderWrap.hidden = dom.multiDestination.value !== '__new__';
      if (!dom.multiNewFolderWrap.hidden) dom.multiNewFolder.focus();
    });
  }
  if (dom.multiList) {
    dom.multiList.addEventListener('change', (event) => {
      const box = event.target;
      if (!(box instanceof HTMLInputElement) || !box.dataset.multiId) return;
      const id = Number(box.dataset.multiId);
      const item = state.multiTabs.find((entry) => entry.id === id);
      if (item) {
        item.selected = box.checked;
        updateMultiCount();
      }
    });
  }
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

  // Interface language (Task 026): immediate in the library, persisted for
  // the panel and future sessions.
  if (dom.languageSelect) {
    dom.languageSelect.addEventListener('change', () => {
      void setLanguage(dom.languageSelect.value);
    });
  }

  // Workspace controls (Task 019).
  if (dom.workspaceSelect) {
    dom.workspaceSelect.addEventListener('change', () => activateWorkspace(dom.workspaceSelect.value));
  }
  if (dom.btnWorkspaceNew) {
    dom.btnWorkspaceNew.addEventListener('click', () => void openWorkspaceDialog('create'));
  }
  if (dom.btnWorkspaceEdit) {
    dom.btnWorkspaceEdit.addEventListener('click', () => {
      const active = activeWorkspace();
      if (active) void openWorkspaceDialog('edit', active);
    });
  }
  if (dom.btnWorkspaceFolders) {
    dom.btnWorkspaceFolders.addEventListener('click', () => void openWorkspaceFoldersDialog());
  }
  if (dom.btnWorkspaceDelete) {
    dom.btnWorkspaceDelete.addEventListener('click', () => void deleteActiveWorkspace());
  }
  if (dom.formWorkspace) dom.formWorkspace.addEventListener('submit', onWorkspaceSubmit);
  if (dom.workspaceFoldersSave) {
    dom.workspaceFoldersSave.addEventListener('click', () => void saveWorkspaceFolderMembership());
  }
  if (dom.workspaceFolderList) {
    dom.workspaceFolderList.addEventListener('change', (event) => {
      const box = event.target;
      if (!(box instanceof HTMLInputElement) || !box.dataset.wsFolder) return;
      if (box.checked) state.wsFolderDraft.add(box.dataset.wsFolder);
      else state.wsFolderDraft.delete(box.dataset.wsFolder);
    });
  }
  if (dom.workspaceColor) {
    dom.workspaceColor.addEventListener('input', () => {
      state.workspaceColorTouched = true;
    });
  }

  // Session dialogs (Tasks 020/021).
  if (dom.formSessionSave) dom.formSessionSave.addEventListener('submit', onSessionSaveSubmit);
  if (dom.sessionEditSubmit) {
    dom.sessionEditSubmit.addEventListener('click', () => void persistSessionEdit());
  }
  if (dom.sessionRestoreSubmit) {
    dom.sessionRestoreSubmit.addEventListener('click', () => void runSessionRestore());
  }
  if (dom.sessionEditEntries) {
    dom.sessionEditEntries.addEventListener('click', (event) => {
      const target = event.target instanceof Element ? event.target.closest('[data-session-action]') : null;
      if (!target) return;
      handleSessionEntryAction(target.getAttribute('data-session-action'), Number(target.getAttribute('data-index')));
    });
  }
  if (dom.sessionRestoreEntries) {
    dom.sessionRestoreEntries.addEventListener('change', (event) => {
      const box = event.target;
      if (!(box instanceof HTMLInputElement) || !box.dataset.restoreIndex) return;
      const index = Number(box.dataset.restoreIndex);
      if (box.checked) state.sessionRestoreChecked.add(index);
      else state.sessionRestoreChecked.delete(index);
    });
  }

  // Bookmark import (Task 022).
  if (dom.btnBookmarkImport) {
    dom.btnBookmarkImport.addEventListener('click', openBookmarkImportDialog);
  }
  if (dom.bmFile) dom.bmFile.addEventListener('change', (event) => void onBookmarkFileChosen(event));
  if (dom.bmBrowser) dom.bmBrowser.addEventListener('click', () => void importFromBrowserBookmarks());
  if (dom.bmSelectAll) {
    dom.bmSelectAll.addEventListener('click', () => {
      state.bmUnchecked.clear();
      renderBookmarkTree();
      void updateBookmarkCounts();
    });
  }
  if (dom.bmSelectNone) {
    dom.bmSelectNone.addEventListener('click', () => {
      const collect = (nodes, prefix) => {
        (nodes || []).forEach((node, index) => {
          const path = prefix ? `${prefix}.${index}` : String(index);
          state.bmUnchecked.add(path);
          if (node.type === 'folder') collect(node.children || [], path);
        });
      };
      collect(state.bmTree, '');
      renderBookmarkTree();
      void updateBookmarkCounts();
    });
  }
  if (dom.bmTree) {
    dom.bmTree.addEventListener('change', (event) => {
      const box = event.target;
      if (!(box instanceof HTMLInputElement) || !box.dataset.bmPath) return;
      if (box.checked) state.bmUnchecked.delete(box.dataset.bmPath);
      else state.bmUnchecked.add(box.dataset.bmPath);
      updateBookmarkSelectedCount();
      void updateBookmarkCounts();
    });
  }
  if (dom.bmDestination) {
    dom.bmDestination.addEventListener('change', () => {
      dom.bmNewFolderWrap.hidden = dom.bmDestination.value !== '__new__';
      if (!dom.bmNewFolderWrap.hidden) dom.bmNewFolder.focus();
    });
  }
  if (dom.bmImportSubmit) {
    dom.bmImportSubmit.addEventListener('click', () => void runBookmarkImport());
  }

  // Command palette + internal shortcuts (Tasks 023/024).
  if (dom.btnPalette) dom.btnPalette.addEventListener('click', openPalette);
  // Keyboard shortcuts modal (FIX 001).
  if (dom.btnKeyboard) dom.btnKeyboard.addEventListener('click', openKeyboardDialog);
  if (dom.paletteInput) {
    dom.paletteInput.addEventListener('input', () => {
      state.paletteIndex = 0;
      renderPalette(dom.paletteInput.value);
    });
    dom.paletteInput.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        movePaletteSelection(1);
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        movePaletteSelection(-1);
      } else if (event.key === 'Enter') {
        event.preventDefault();
        void runPaletteItem(state.paletteIndex);
      }
    });
  }
  if (dom.dialogPalette) {
    dom.dialogPalette.addEventListener('close', () => {
      const returnFocus = state.paletteReturnFocus;
      state.paletteReturnFocus = null;
      if (returnFocus && returnFocus.focus) setTimeout(() => returnFocus.focus(), 0);
    });
  }
  document.addEventListener('keydown', handleInternalShortcut);

  // Shortcut settings (Task 024).
  if (dom.kbList) {
    dom.kbList.addEventListener('click', (event) => {
      const target = event.target instanceof Element ? event.target.closest('[data-kb-edit], [data-kb-global]') : null;
      if (!target) return;
      if (target.hasAttribute('data-kb-global')) {
        openBrowserShortcutSettings();
        return;
      }
      const actionId = target.getAttribute('data-kb-edit');
      if (actionId) startShortcutCapture(actionId);
    });
  }
  if (dom.kbReset) dom.kbReset.addEventListener('click', () => void resetShortcuts());
  if (dom.kbBrowser) dom.kbBrowser.addEventListener('click', openBrowserShortcutSettings);

  // Private Vault controls (Tasks 029–047).
  if (dom.vaultStatusRow) {
    dom.vaultStatusRow.addEventListener('click', (event) => {
      const target = event.target instanceof Element ? event.target.closest('[data-vault-action]') : null;
      if (!target) return;
      const action = target.getAttribute('data-vault-action');
      if (action === 'setup') openVaultSetupDialog();
      else if (action === 'unlock') openVaultUnlockDialog();
      else if (action === 'lock') void lockNow('manual');
    });
  }
  if (dom.btnSecurityDashboard) dom.btnSecurityDashboard.addEventListener('click', () => void openSecurityDashboard());
  if (dom.formVaultSetup) dom.formVaultSetup.addEventListener('submit', (e) => void onVaultSetupSubmit(e));
  if (dom.formVaultUnlock) dom.formVaultUnlock.addEventListener('submit', (e) => void onUnlockSubmit(e));
  if (dom.unlockToggleMode) {
    dom.unlockToggleMode.addEventListener('click', () => {
      state.unlockMode = state.unlockMode === 'password' ? 'recovery' : 'password';
      applyUnlockMode();
      setTimeout(() => (state.unlockMode === 'password' ? dom.unlockPassword : dom.unlockRecovery).focus(), 0);
    });
  }
  if (dom.vaultPassword) {
    dom.vaultPassword.addEventListener('input', () => passwordScoreLabel(dom.vaultPassword, dom.vaultStrength));
  }
  if (dom.formVaultPassword) dom.formVaultPassword.addEventListener('submit', (e) => void onPasswordChangeSubmit(e));
  if (dom.pwNew) dom.pwNew.addEventListener('input', () => passwordScoreLabel(dom.pwNew, dom.pwChangeStrength));
  if (dom.formProtect) dom.formProtect.addEventListener('submit', (e) => void onProtectSubmit(e));
  if (dom.recoveryCopy) dom.recoveryCopy.addEventListener('click', () => void copyRecoveryKey());
  if (dom.recoveryCsv) dom.recoveryCsv.addEventListener('click', saveRecoveryKeyFile);
  if (dom.recoveryStored) {
    dom.recoveryStored.addEventListener('click', () => {
      state.recoveryDraft = null;
      dom.dialogVaultRecovery.close();
      showToast(t('recovery_stored_toast'));
    });
  }
  if (dom.recoveryRegenerate) dom.recoveryRegenerate.addEventListener('click', () => void regenerateRecovery());
  if (dom.recoveryDisable) dom.recoveryDisable.addEventListener('click', () => void disableRecovery());
  for (const [buttonId, inputId] of [
    ['vaultPasswordReveal', 'vaultPassword'],
    ['unlockPasswordReveal', 'unlockPassword'],
  ]) {
    const button = dom[buttonId];
    const input = dom[inputId];
    if (button && input) {
      button.addEventListener('click', () => togglePasswordReveal(button, input));
    }
  }
  if (dom.editProtect) {
    dom.editProtect.addEventListener('click', () => {
      const entry = findEntry(state.editingId);
      if (!entry) return;
      const protectedItem = entryPrivacy(entry) !== 'normal';
      const label = entry.title || entry.url || t('level_locked');
      if (protectedItem) {
        dom.dialogEdit.close();
        void confirmRemoveProtection('tab', entry.id, label);
      } else {
        dom.dialogEdit.close();
        openProtectDialog('tab', entry.id, label);
      }
    });
  }
  if (dom.btnExportComplete) dom.btnExportComplete.addEventListener('click', () => void exportBackupComplete());
  // Security dashboard controls.
  if (dom.securityAutolock) {
    dom.securityAutolock.addEventListener('change', async () => {
      try {
        await setVaultPrefs({ autoLockMinutes: Number(dom.securityAutolock.value) });
        showToast(t('prefs_saved'));
      } catch (error) {
        showError(dom.securityError, errText(error));
      }
    });
  }
  for (const [id, key] of [
    ['securityGhostConceal', 'ghostConceal'],
    ['securityLogoHold', 'logoHold'],
  ]) {
    const node = dom[id];
    if (node) {
      node.addEventListener('change', async () => {
        try {
          await setVaultPrefs({ [key]: node.checked });
          showToast(t('prefs_saved'));
        } catch (error) {
          showError(dom.securityError, errText(error));
        }
      });
    }
  }
  if (dom.securityBackupReminder) {
    dom.securityBackupReminder.addEventListener('change', async () => {
      await writeBackupReminder({ interval: dom.securityBackupReminder.value });
      await checkBackupReminder();
      showToast(t('prefs_saved'));
      void openSecurityDashboard(); // refresh state text
    });
  }
  if (dom.securityChangePw) {
    dom.securityChangePw.addEventListener('click', () => {
      dom.dialogSecurity.close();
      hideError(dom.pwChangeError);
      dom.dialogVaultPassword.showModal();
      setTimeout(() => dom.pwCurrent.focus(), 0);
    });
  }
  if (dom.securityRecovery) {
    dom.securityRecovery.addEventListener('click', () => {
      dom.dialogSecurity.close();
      void openVaultRecoveryDialog();
    });
  }
  if (dom.securityExportNormal) {
    dom.securityExportNormal.addEventListener('click', () => {
      dom.dialogSecurity.close();
      void exportBackup();
    });
  }
  if (dom.securityExportComplete) {
    dom.securityExportComplete.addEventListener('click', () => {
      dom.dialogSecurity.close();
      void exportBackupComplete();
    });
  }
  if (dom.securityEmergencyLock) {
    dom.securityEmergencyLock.addEventListener('click', () => {
      dom.dialogSecurity.close();
      void lockNow('emergency');
    });
  }

  // Task 035: logo-hold discovery gesture (never authenticates by itself).
  const brandLogo = document.querySelector('.brand-logo');
  if (brandLogo) {
    let holdTimer = 0;
    const startHold = () => {
      clearTimeout(holdTimer);
      holdTimer = setTimeout(() => {
        void (async () => {
          const prefs = await getVaultPrefs().catch(() => null);
          if (prefs?.logoHold !== false) openGhostPrompt();
        })();
      }, 2000);
    };
    const cancelHold = () => clearTimeout(holdTimer);
    brandLogo.addEventListener('pointerdown', startHold);
    brandLogo.addEventListener('pointerup', cancelHold);
    brandLogo.addEventListener('pointerleave', cancelHold);
    brandLogo.addEventListener('pointercancel', cancelHold);
  }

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
        showToast(t('That action could not be completed.'), { tone: 'error' });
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
    await refreshWorkspaces();
    await refreshSessions();
    await refreshVaultStatus();
    const data = await vault.getLibrary({
      view: state.view === 'folder' ? 'folder' : state.view,
      folderId: state.folderId,
      query: state.query,
      sort: state.sort,
      limit: state.limit,
      filters: state.filters,
      smart: currentSmart(),
      workspaceId: state.workspaceId,
      privacy: state.view === 'ghost' ? 'ghost' : 'normal',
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
    if (state.view === 'ghost') {
      // Sidebar counts always describe the ORDINARY vault — ghost-scope
      // stats only feed the ghost view's own label (state.data.total).
      state.ghostStats = data.stats;
    } else {
      state.stats = data.stats;
      state.lastNormalStats = data.stats;
    }
    // Ghost view (Tasks 033/034): decrypt into memory only while unlocked;
    // a failed/tampered decrypt surfaces as an error, never partial plaintext.
    if (state.view === 'ghost') {
      try {
        await refreshGhostData();
      } catch (error) {
        if (seq !== state.loadSeq) return;
        state.ghostItems = [];
        state.ghostFolders = [];
        state.ghostTrashed = [];
        renderFatal(error);
        return;
      }
    }
    void checkBackupReminder();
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
    h('div', { class: 'empty-mark', text: t('>_') }),
    h('h2', { text: t('READING LOCAL VAULT...') }),
    h('p', { text: t('Opening your IndexedDB vault. Nothing leaves this device.') }),
  ]);
  dom.content.replaceChildren(wrap);
}

function renderFatal(error) {
  const message =
    error && typeof error.message === 'string' && error.message
      ? error.message
      : 'The local vault could not be opened.';
  const wrap = h('div', { class: 'empty' }, [
    h('div', { class: 'empty-mark', text: t('[ ! ]') }),
    h('h2', { text: t('VAULT UNAVAILABLE') }),
    h('p', { text: message }),
    h('p', {
      class: 'empty-hint',
      text: t('IndexedDB may be disabled by your browser policy. Nothing has been sent anywhere.'),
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
  renderShortcutList();
  renderVaultStatusRow();
  renderHeader();
  renderContent();
  renderCounts();
  syncUrl();
  // Re-apply the active language to freshly rendered static text.
  applyLanguage();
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
    dom.folderList.append(h('span', { class: 'folder-empty', text: t('folders appear when you save a page.') }));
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
      : h('span', { class: 'folder-toggle folder-toggle-leaf', 'aria-hidden': 'true', text: t('·') });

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
      title: t('Unpin'),
      text: t('⚑'),
    });
    dom.pinnedList.append(h('div', { class: 'folder-node', 'data-folder-id': folder.id, 'data-pinned': 'true' }, [open, unpin]));
  }
}

function renderTags() {
  dom.tagCount.textContent = formatNumber(state.tags.length);
  dom.tagList.replaceChildren();
  if (!state.tags.length) {
    dom.tagList.append(h('span', { class: 'folder-empty', text: t('add tags from a tab’s EDIT dialog.') }));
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
        title: t('Rename'),
        text: t('✎'),
      }),
      h('button', {
        class: 'tag-mini',
        type: 'button',
        'data-action': 'delete-tag',
        'data-tag-id': tag.id,
        'aria-label': `Delete ${tag.name}`,
        title: t('Delete'),
        text: t('×'),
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
    dom.smartList.append(h('span', { class: 'folder-empty', text: t('smart folders appear here.') }));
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
      h('span', { class: 'smart-glyph', 'aria-hidden': 'true', text: t('⚡') }),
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
          title: t('Delete smart folder (never deletes pages)'),
          text: t('×'),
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
  } else if (state.view === 'sessions') {
    title = t('nav_sessions');
    kicker = 'VAULT / SESSIONS';
  } else if (state.view === 'stats') {
    title = t('nav_stats');
    kicker = 'VAULT / STATS';
  } else if (state.view === 'ghost') {
    title = t('nav_ghost');
    kicker = 'VAULT / GHOST';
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
  if (state.workspaceId) {
    const ws = activeWorkspace();
    dom.viewKicker.textContent = `${t('workspace_section')} / ${(ws?.name || '').toUpperCase()}`;
  }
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
    dom.contextActions.append(actionButton(t('> NEW FOLDER'), () => openFolderCreate(), 'btn-ghost'));
  }
  if (state.view === 'sessions') {
    dom.contextActions.append(
      actionButton(t('session_capture'), () => void captureCurrentWindowSession(), 'btn-primary'),
    );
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
      parts.push(h('span', { class: 'crumb-current', 'aria-current': 'page', text: t('Favorites') }));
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
    parts[0] = h('span', { class: 'crumb-current', 'aria-current': 'page', text: t('FOLDERS') });
  }

  const nodes = [];
  parts.forEach((part, index) => {
    if (index > 0) nodes.push(h('span', { class: 'crumb-sep', 'aria-hidden': 'true', text: t('›') }));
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
          text: t('×'),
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
  dom.bulkCount.textContent = tn('multi_count', count, { n: count });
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
    'aria-label': t('Move selected tabs to a folder'),
  }, [h('option', { value: '', text: t('Move to…') })]);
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
    'aria-label': t('Set reading status for selected tabs'),
  }, [h('option', { value: '', text: t('Status…') })]);
  for (const status of ['unread', 'in_progress', 'completed']) {
    statusSelect.append(h('option', { value: status, text: t(`status_${status}`) }));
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
    bulkButton(t('bulk_workspace'), 'workspace'),
    bulkButton(t('session_save_as'), 'session'),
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
  if (state.query) label = tn('count_results', total, { n: formatNumber(total) });
  else if (state.view === 'trash') label = t('count_in_trash', { n: formatNumber(total) });
  else if (state.view === 'recent') label = t('count_recent', { n: formatNumber(total) });
  else if (state.view === 'sessions') label = `${formatNumber(state.sessions.length)} ${t('nav_sessions')}`;
  else if (state.view === 'stats') label = t('stats_label');
  else if (state.view === 'ghost') {
    label = isUnlocked() ? t('ghost_count', { n: formatNumber(state.ghostItems.length) }) : t('ghost_locked_badge');
  }
  dom.resultCount.textContent = label;
  if (dom.navCountSessions) dom.navCountSessions.textContent = formatNumber(state.sessions.length);
  if (dom.navCountGhost) {
    dom.navCountGhost.textContent =
      isUnlocked() && state.view === 'ghost' ? formatNumber(state.ghostItems.length) : '';
  }

  dom.storageLine.textContent = t('storage_line', {
    saved: formatNumber(state.stats.active),
    folders: formatNumber(state.stats.folders),
    trashed: formatNumber(state.stats.trashed),
  });
}

function renderContent() {
  const items = state.data?.items || [];

  if (state.view === 'ghost') {
    renderGhostView();
    return;
  }

  if (state.view === 'stats') {
    dom.loadMoreWrap.hidden = true;
    renderStatsView();
    return;
  }

  if (state.view === 'sessions') {
    dom.loadMoreWrap.hidden = true;
    renderSessionsView();
    return;
  }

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
            h('span', { text: t('subfolders_count', { n: formatNumber(subfolders.length) }) }),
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
        h('h2', { text: t('NO SAVED TABS HERE YET') }),
        h('p', { text: t('Save a page into this folder, or pick a subfolder above.') }),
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
        title: t('NO WEBSITE FOLDERS YET'),
        text: t('Save a page and CofreTabs files it by website automatically. youtube.com goes to YouTube, github.com to GitHub, and so on.'),
        actions: [actionButton(t('> ADD A TAB'), () => openAddDialog(state.prefill), 'btn-primary')],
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
    h('span', {
      text: folder.lastSavedAt
        ? t('folder_saved_ago', { when: relativeTime(folder.lastSavedAt) })
        : t('folder_no_tabs'),
    }),
    protectedFolder
      ? h('span', { class: 'folder-actions folder-actions-note', text: t('BUILT-IN') })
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
            text: t('RENAME'),
          }),
          h('button', {
            type: 'button',
            'data-action': 'delete-folder',
            'data-folder-id': folder.id,
            text: t('DELETE'),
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
      h('span', { class: 'folder-count', text: t('n_tabs', { n: formatNumber(folder.count) }) }),
    ]),
    protectedFolder
      ? h('span', { class: 'folder-actions folder-actions-note', text: t('BUILT-IN') })
      : h('div', { class: 'folder-actions' }, [
          h('button', { type: 'button', 'data-action': 'folder-up', 'data-folder-id': folder.id, 'aria-label': `Move ${folder.name} up`, title: t('Move up'), text: t('↑') }),
          h('button', { type: 'button', 'data-action': 'folder-down', 'data-folder-id': folder.id, 'aria-label': `Move ${folder.name} down`, title: t('Move down'), text: t('↓') }),
          h('button', {
            type: 'button',
            'data-action': 'toggle-pin',
            'data-folder-id': folder.id,
            'aria-pressed': folder.pinned ? 'true' : 'false',
            'aria-label': folder.pinned ? `Unpin ${folder.name}` : `Pin ${folder.name}`,
            title: folder.pinned ? 'Unpin' : 'Pin',
            text: folder.pinned ? 'UNPIN' : 'PIN',
          }),
          h('button', { type: 'button', 'data-action': 'rename-folder', 'data-folder-id': folder.id, text: t('RENAME') }),
          h('button', { type: 'button', 'data-action': 'delete-folder', 'data-folder-id': folder.id, text: t('DELETE') }),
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

/** A protected record with no decrypted overlay (normal views show only this). */
function isLockedPlaceholder(entry) {
  return entryPrivacy(entry) !== 'normal' && !entry.url;
}

function tabTitleButton(entry) {
  if (isLockedPlaceholder(entry)) {
    // Locked placeholder (Task 031): generic label, no title/url/tooltip.
    return h('span', {
      class: 'tab-title locked-title',
      text: t('vault_locked_badge'),
      'aria-label': t('locked_aria'),
    });
  }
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
  const label = t(`status_${status}`);
  if (isTrash) {
    return h('span', { class: `status-pill status-${status}`, text: `${glyph} ${label}` });
  }
  return h('button', {
    class: `status-pill status-${status}`,
    type: 'button',
    'data-action': 'cycle-status',
    'data-id': entry.id,
    'aria-label': `Reading status: ${label}. Activate to change it.`,
    title: t('Reading status: click to cycle Unread → In progress → Completed'),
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
    nodes.push(h('span', { class: 'tag-chip tag-chip-more', text: `+${ids.length - max}`, title: t('tag_overflow', { n: ids.length }) }));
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
      text: isTrash
        ? t('meta_trashed', { when: relativeTime(entry.deletedAt) })
        : t('meta_saved', { when: relativeTime(entry.createdAt) }),
    }),
    statusPill(entry, isTrash),
    entry.readLater ? h('span', { class: 'later-flag', text: t('LATER') }) : null,
    entry.note ? h('span', { class: 'note-flag', text: t('NOTE') }) : null,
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
        text: t('RESTORE'),
      }),
      h('button', {
        class: 'btn btn-danger',
        type: 'button',
        'data-action': 'delete-forever',
        'data-id': entry.id,
        'aria-label': `Delete ${entry.title} permanently`,
        text: t('DELETE'),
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
        title: t('Read Later'),
        text: t('LATER'),
      }),
      h('button', {
        class: 'btn btn-ghost',
        type: 'button',
        'data-action': 'edit-tab',
        'data-id': entry.id,
        'aria-label': `Edit ${entry.title}`,
        text: t('EDIT'),
      }),
      h('button', {
        class: 'btn btn-ghost',
        type: 'button',
        'data-action': 'move-tab',
        'data-id': entry.id,
        'aria-label': `Move ${entry.title} to another folder`,
        title: t('Move to another folder'),
        text: t('MOVE'),
      }),
      h('button', {
        class: 'btn btn-ghost',
        type: 'button',
        'data-action': 'trash-tab',
        'data-id': entry.id,
        'aria-label': `Move ${entry.title} to trash`,
        text: t('TRASH'),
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
          title: t('Move up'),
          text: t('↑'),
        }),
        h('button', {
          class: 'btn btn-ghost',
          type: 'button',
          'data-action': 'tab-down',
          'data-id': entry.id,
          'aria-label': `Move ${entry.title} down`,
          title: t('Move down'),
          text: t('↓'),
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
  const placeholder = isLockedPlaceholder(entry);
  const mainParts = [
    tabTitleButton(entry),
    placeholder
      ? h('div', { class: 'tab-url', text: t('locked_sub') })
      : h('div', { class: 'tab-url', title: entry.url, text: compactUrl(entry.url, 110) }),
    tabMeta(entry),
  ];
  if (entry.note) {
    mainParts.push(h('div', { class: 'tab-note', title: entry.note, text: entry.note }));
  }

  const row = h('div', { class: 'tab-row', role: 'listitem', draggable: 'true' }, [
    selectBox(entry),
    placeholder
      ? h('span', { class: 'multi-monogram', 'aria-hidden': 'true', text: '\u{1F512}' })
      : faviconNode(entry),
    h('div', { class: 'tab-main' }, mainParts),
    tabActions(entry),
  ]);
  row.dataset.id = entry.id;
  row.dataset.dragKind = 'tab';
  if (state.selection.ids.has(entry.id)) row.setAttribute('data-selected', 'true');
  return row;
}

function tabCard(entry) {
  const placeholder = isLockedPlaceholder(entry);
  const card = h('article', { class: 'tab-card', role: 'listitem', draggable: 'true' }, [
    h('div', { class: 'tab-card-head' }, [
      selectBox(entry),
      placeholder
        ? h('span', { class: 'multi-monogram', 'aria-hidden': 'true', text: '\u{1F512}' })
        : faviconNode(entry),
      tabTitleButton(entry),
    ]),
    placeholder
      ? h('div', { class: 'tab-url', text: t('locked_sub') })
      : h('div', { class: 'tab-url', title: entry.url, text: compactUrl(entry.url, 90) }),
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
      title: t('NOTHING FOUND'),
      text: t('empty_no_match', { q: state.query }),
      actions: [actionButton(t('CLEAR SEARCH'), clearSearch, 'btn-ghost')],
    };
  } else if (state.workspaceId && state.view !== 'trash') {
    const ws = activeWorkspace();
    defaults = {
      mark: '[ WORKSPACE EMPTY ]',
      title: t('ws_empty_title'),
      text: ws?.description || t('ws_empty_text'),
      actions: [actionButton(t('ws_back_all'), () => activateWorkspace(''), 'btn-ghost')],
    };
  } else if (view === 'trash') {
    defaults = {
      mark: '[ TRASH EMPTY ]',
      title: t('NOTHING IN THE TRASH'),
      text: t('Tabs you move to the trash wait here until you restore or permanently delete them.'),
      actions: [actionButton(t('OPEN ALL TABS'), () => navigate('all'), 'btn-ghost')],
    };
  } else if (view === 'folder') {
    defaults = {
      mark: '[ EMPTY FOLDER ]',
      title: t('THIS FOLDER IS EMPTY'),
      text: t('Saved pages from this website will appear here. You can also move tabs into this folder from the edit dialog.'),
      actions: [actionButton(t('OPEN ALL TABS'), () => navigate('all'), 'btn-ghost')],
    };
  } else {
    defaults = {
      mark: '>_',
      title: t('YOUR VAULT IS EMPTY'),
      text: t('Click the CofreTabs icon while browsing to slide open the panel, review the page, then press SAVE THIS TAB. Everything stays in this browser.'),
      actions: [actionButton(t('> ADD A TAB'), () => openAddDialog(state.prefill), 'btn-primary')],
    };
  }

  const merged = { ...defaults, ...options };
  return h('div', { class: 'empty' }, [
    h('div', { class: 'empty-mark', text: merged.mark }),
    h('h2', { text: merged.title }),
    h('p', { text: merged.text }),
    merged.actions?.length ? h('div', { class: 'empty-actions' }, merged.actions) : null,
    h('p', { class: 'empty-hint', text: t('LOCAL ONLY · NO ACCOUNTS · NO ANALYTICS') }),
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

  if (action === 'session-restore') {
    const session = sessionById(id);
    if (session) openSessionRestoreDialog(session);
    return;
  }
  if (action === 'session-edit') {
    const session = sessionById(id);
    if (session) openSessionEditDialog(session);
    return;
  }
  if (action === 'session-duplicate') {
    void duplicateSession(id);
    return;
  }
  if (action === 'session-delete') {
    void deleteSession(id);
    return;
  }
  if (action === 'stats-reset') {
    void resetActivityCounters();
    return;
  }
  // Private Vault / Ghost Mode actions (Tasks 033–037).
  if (action === 'emergency-lock') {
    void lockNow('emergency');
    return;
  }
  if (action === 'ghost-unlock') {
    openVaultUnlockDialog();
    return;
  }
  if (action === 'ghost-exit') {
    navigate('all');
    return;
  }
  if (action === 'ghost-new-folder') {
    openFolderCreate();
    return;
  }
  if (action === 'ghost-filter') {
    state.ghostFilter = target.getAttribute('data-folder-id') || null;
    renderContent();
    return;
  }

  if (action === 'open-tab') {
    void openSavedUrl(target.getAttribute('data-url') || '');
  } else if (action === 'open-folder') {
    if (!folderId) return;
    navigate('folder', folderId);
  } else if (action === 'edit-tab') {
    const entry = findEntry(id);
    if (entry) {
      void openEditDialog(entry).catch((error) => showToast(errText(error), { tone: 'error' }));
    }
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
  if ((state.view === 'folders' || state.view === 'sessions' || state.view === 'stats') && query) {
    state.view = 'all';
  }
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
  if (!id) return null;
  if (state.view === 'ghost') {
    return (
      state.ghostItems.find((entry) => entry.id === id) ||
      state.ghostTrashed.find((entry) => entry.id === id) ||
      null
    );
  }
  if (!state.data) return null;
  return state.data.items.find((entry) => entry.id === id) || null;
}

/** Currently selected, still-visible entries (bulk actions, session save). */
function selectedEntries() {
  return [...state.selection.ids].map(findEntry).filter(Boolean);
}

async function openSavedUrl(url) {
  const safe = safeHttpUrlForOpening(url);
  if (!safe) {
    showToast(t('This saved entry does not have a valid http(s) URL.'), { tone: 'error' });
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
    showToast(t('The browser could not open that page.'), { tone: 'error' });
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
    toastUndo(t('toast_trash_undo', { extra: entry ? ` — “${entry.title}”` : '' }), undo);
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
    showToast(t('Tab restored to its website folder.'));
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
    showToast(t('Create a folder first, then move tabs into it.'), { tone: 'error' });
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
      toastUndo(t('toast_moved_to', { name: folder?.name || 'folder' }), undo);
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
    title: t('DELETE PERMANENTLY?'),
    message: `“${entry?.title || 'This saved tab'}” will be removed from the vault and cannot be recovered. Export a backup first if you are unsure.`,
    confirmLabel: 'DELETE FOREVER',
    danger: true,
  });
  if (!confirmed) return;

  try {
    await vault.deleteForever(id);
    await load({ resetLimit: false });
    refreshBadge();
    showToast(t('Permanently deleted.'));
  } catch (error) {
    showToast(error?.message || 'Could not delete that tab.', { tone: 'error' });
  }
}

async function emptyTrash() {
  const count = state.stats.trashed;
  if (!count) return;
  const confirmed = await confirmDialog({
    title: t('EMPTY THE TRASH?'),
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
    showToast(t('toast_trash_emptied', { n: result.deleted }));
  } catch (error) {
    showToast(error?.message || 'Could not empty the trash.', { tone: 'error' });
  }
}

async function deleteFolder(folder) {
  const subfolders = childrenOf(state.folders, folder.id);
  const descendantCount = subfolders.length;
  const confirmed = await confirmDialog({
    title: t('DELETE FOLDER?'),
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
    showError(dom.addError, t('Enter a complete http(s) URL, for example https://example.com/page.'));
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
    showToast(t('toast_saved_to', { folder: result.folder?.name || 'your vault' }));
  } catch (error) {
    showError(dom.addError, error?.message || 'The local vault could not save that page.');
    dom.addSubmit.disabled = false;
  }
}

async function openEditDialog(entry) {
  const resolved = await resolveEditableEntry(entry);
  if (!resolved) return; // deferred behind the unlock prompt
  entry = resolved;
  const isProtected = entryPrivacy(entry) !== 'normal';
  hideError(dom.editError);
  state.editingId = entry.id;
  dom.editUrl.textContent = entry.url;
  dom.editTitle.value = entry.title;
  dom.editNote.value = entry.note || '';

  // Protect/remove-protection action for this record (Tasks 031/033).
  state.editingResolved = isProtected ? entry : null;
  if (dom.editProtect) {
    dom.editProtect.hidden = false;
    dom.editProtect.textContent = isProtected ? t('unprotect_action') : t('protect_action');
    dom.editProtect.classList.toggle('is-danger', isProtected);
  }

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
  dom.editFolder.disabled = isProtected || dom.editFolder.options.length === 0;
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
    showError(dom.editError, t('A saved tab needs a title. Use the page title or a short label.'));
    return;
  }

  const entry = state.editingResolved || findEntry(state.editingId);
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
    // Protected records are saved by re-encrypting — never a plaintext write.
    if (entry && entryPrivacy(entry) !== 'normal') {
      await saveProtectedEdit(entry, {
        title,
        note: dom.editNote.value,
        tags: nextTags,
        readingStatus: nextStatus,
        readLater: nextLater,
      });
      dom.dialogEdit.close();
      await load({ resetLimit: false });
      showToast(t('Saved tab updated.'));
      return;
    }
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
    showToast(t('Saved tab updated.'));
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
    showError(dom.folderError, t('Folder names cannot be empty.'));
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
      // Ghost view (Task 034): new folders are created already encrypted in
      // the same transaction — plaintext never exists for private content.
      if (state.view === 'ghost') {
        await requireUnlocked(async () => {
          const gen = await assertSession();
          const folderId = `folder_${crypto.randomUUID()}`;
          const record = await encryptPrivate(folderId, 'folder', {
            name,
            color,
            emoji,
            icon,
            protectedAt: Date.now(),
          });
          await decryptPrivate(folderId, 'folder', record);
          await vault.createFolder(name, { id: folderId, parentId, privacy: 'ghost', encrypted: record });
          assertGen(gen);
          dom.dialogFolder.close();
          await refreshGhostData();
          renderContent();
          showToast(t('ghost_folder_created'));
        });
        dom.folderSubmit.disabled = false;
        return;
      }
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
      showToast(t('Folder updated.'));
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
      showToast(t('Your vault is empty — nothing to export yet.'), { tone: 'error' });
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
    await writeBackupReminder({ lastBackupAt: Date.now() });
    await checkBackupReminder();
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
    showError(dom.importError, t('That backup file is too large to import safely.'));
    return;
  }

  try {
    const text = await file.text();
    let raw;
    try {
      raw = JSON.parse(text);
    } catch {
      showError(dom.importError, t('That file is not valid JSON. Choose a CofreTabs backup file.'));
      return;
    }
    const normalized = normalizeBackupData(raw);
    state.importRaw = raw;
    state.importParsed = normalized;
    renderImportPreview(file, normalized);
    await updateImportPrivateBlock(normalized);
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
      h('strong', { text: t('READY TO IMPORT') }),
      document.createTextNode(` — ${formatNumber(normalized.tabs.length)} ${plural(normalized.tabs.length, 'tab')}, `),
      document.createTextNode(`${formatNumber(normalized.folders.length)} ${plural(normalized.folders.length, 'folder')}`),
      document.createTextNode(trashed ? ` (${trashed} in trash)` : ''),
    ]),
    h('div', { text: t('import_file_label', { name: file.name }) }),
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
    // Private Vault restore (Task 039): prove decryptability BEFORE writing,
    // then apply the owner's explicit policy for a differing local vault.
    let includePrivate = false;
    if (state.importHasPrivate && state.importParsed?.privateVault) {
      const policy = document.querySelector('input[name="import-private-policy"]:checked')?.value;
      const skipPrivate = policy === 'skip' && !state.importSameVault;
      if (!skipPrivate) {
        const password = dom.importPrivatePassword.value;
        if (!password && !(isUnlocked() && state.importSameVault)) {
          showError(dom.importError, t('import_private_pw_required'));
          dom.importPrivatePassword.focus();
          dom.importSubmit.disabled = false;
          return;
        }
        await verifyPrivateImport(password); // throws before any write
        includePrivate = true;
      }
    }
    const result = await vault.importBackup(state.importRaw, mode, { includePrivate });
    dom.dialogImport.close();
    await load({ resetLimit: true });
    refreshBadge();
    const skipped = result.skipped ? `, ${result.skipped} ${plural(result.skipped, 'duplicate')} skipped` : '';
    const privatePart = includePrivate
      ? `, ${formatNumber(result.privateTabsImported || 0)} protected pages`
      : '';
    showToast(
      `Imported ${formatNumber(result.imported)} ${plural(result.imported, 'tab')}${privatePart}${skipped} using ${mode}.`,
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
    title: t('DELETE SMART FOLDER?'),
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
  toastUndo(t('toast_smart_deleted', { name: def.name }), undo);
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
  const select = h('select', { class: 'smart-field', 'aria-label': t('Condition field') });
  for (const [key, meta] of Object.entries(SMART_CONDITION_FIELDS)) {
    select.append(h('option', { value: key, text: meta.label, selected: key === current ? true : null }));
  }
  return select;
}

function smartOperatorSelect(field, current) {
  const select = h('select', { class: 'smart-op', 'aria-label': t('Condition operator') });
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
    return h('select', { class: 'smart-value', 'aria-label': t('Condition value') }, [
      h('option', { value: 'true', text: t('Yes'), selected: value !== false ? true : null }),
      h('option', { value: 'false', text: t('No'), selected: value === false ? true : null }),
    ]);
  }
  if (meta.type === 'enum') {
    const select = h('select', { class: 'smart-value', 'aria-label': t('Reading status') });
    for (const status of meta.values) {
      select.append(
        h('option', { value: status, text: t(`status_${status}`), selected: status === value ? true : null }),
      );
    }
    return select;
  }
  if (meta.type === 'folder') {
    const select = h('select', { class: 'smart-value', 'aria-label': t('Folder') }, [
      h('option', { value: '', text: t('Choose a folder…') }),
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
    const select = h('select', { class: 'smart-value', 'aria-label': t('Tag') }, [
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
        placeholder: t('days'),
        value: value != null ? String(value) : '',
        'aria-label': t('Days'),
      });
    }
    return h('input', {
      class: 'smart-value',
      type: 'date',
      value: /^\d{4}-\d{2}-\d{2}$/.test(String(value || '')) ? String(value) : '',
      'aria-label': t('Date'),
    });
  }
  return h('input', {
    class: 'smart-value',
    type: 'text',
    maxlength: '200',
    placeholder: t('value'),
    value: value != null ? String(value) : '',
    'aria-label': t('Condition value'),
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
    'aria-label': t('Remove condition'),
    title: t('Remove condition'),
    text: t('×'),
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
  showToast(t('toast_smart_created', { name: def.name }));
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
      showToast(t('Undone.'));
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
    toastUndo(t('toast_status_set', { status: t(`status_${next}`) }), undo);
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
      text: t(''),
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
        showToast(t('toast_tag_renamed', { name: next }));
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
    title: t('DELETE TAG?'),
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
    toastUndo(t('toast_tag_deleted', { name: result.deletedTag }), undo);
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
    case 'workspace':
      showWorkspacePicker();
      return;
    case 'session': {
      const entries = selectedEntries().map((entry) => ({
        url: entry.url,
        title: entry.title,
        pinned: false,
        active: false,
        windowIndex: 0,
      }));
      if (entries.length) openSessionSaveDialog(entries, { closeable: false });
      return;
    }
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
    toastUndo(t('toast_bulk_status', { n: result.updated, status: t(`status_${status}`) }), undo);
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
    showToast(t('None of the selected entries have a valid http(s) URL.'), { tone: 'error' });
    return;
  }
  const MAX_BULK_OPEN = 25;
  const usable = entries.slice(0, MAX_BULK_OPEN);
  if (usable.length > 3 || entries.length > usable.length) {
    const confirmed = await confirmDialog({
      title: t('OPEN SELECTED TABS?'),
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
  showToast(t('toast_opened', { n: opened }));
}

async function bulkTrash(ids) {
  const confirmed = await confirmDialog({
    title: t('MOVE SELECTED TO TRASH?'),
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
    toastUndo(t('toast_bulk_trashed', { n: result.trashed, extra: skipped }), undo);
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
    toastUndo(t('toast_bulk_restored', { n: result.restored }), undo);
  } catch (error) {
    showToast(error?.message || 'Could not restore the selected tabs.', { tone: 'error' });
  }
}

async function bulkDelete(ids) {
  const confirmed = await confirmDialog({
    title: t('DELETE SELECTED FOREVER?'),
    message: `${formatNumber(ids.length)} selected ${plural(
      ids.length,
      'tab',
    )} will be permanently removed from the vault. This cannot be undone. Export a backup first if you are unsure.`,
    confirmLabel: 'DELETE FOREVER',
    extra: { label: `I understand this permanently deletes ${ids.length} saved ${plural(ids.length, 'tab')}.` },
  });
  if (!confirmed) return;
  if (confirmed.extra !== true) {
    showToast(t('Tick the confirmation box first — permanent deletion needs an explicit acknowledgement.'), {
      tone: 'error',
    });
    return;
  }
  try {
    const result = await vault.bulkDeleteForever(ids);
    clearSelection();
    await load({ resetLimit: false });
    refreshBadge();
    showToast(t('toast_deleted_forever', { n: result.deleted }));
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
    select.append(h('option', { value: '__new__', text: t('+ New tag…') }));
  }
  if (!state.tags.length && mode === 'remove') {
    showToast(t('No tags exist yet.'), { tone: 'error' });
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
        placeholder: t('new tag, Enter'),
        'aria-label': t('New tag name'),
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
    const verb = t(mode === 'remove' ? 'verb_removed' : 'verb_added');
    toastUndo(t('toast_bulk_tag', { n: result.updated, verb, name: tag?.name || 'tag' }), undo);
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
        text: t('×'),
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
  dom.folderParent.append(h('option', { value: '', text: t('— Root level —') }));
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
        'aria-label': t('Default folder icon'),
        title: t('Default'),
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
      ? t('dest_into', { name: state.folders.find((candidate) => candidate.id === parentId)?.name || 'folder' })
      : t('dest_root');
    toastUndo(t('toast_folder_moved', { name: folder.name, destination }), undo);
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

// ------------------------------------------------- multi-tab save (018)

async function startMultiSaveFlow() {
  // Already-granted permissions never need a prompt (and never need a
  // gesture); otherwise the request must begin inside the click's user
  // activation. Denied permission degrades to an explanatory block; nothing
  // else in CofreTabs depends on it.
  let granted = false;
  try {
    granted = await chrome.permissions.contains({ permissions: ['tabs'] });
    if (!granted) granted = await chrome.permissions.request({ permissions: ['tabs'] });
  } catch {
    granted = false;
  }
  resetMultiDialog(granted);
  dom.dialogMulti.showModal();
  if (granted) await refreshMultiTabs();
}

function resetMultiDialog(granted) {
  hideError(dom.multiError);
  dom.multiResults.hidden = true;
  dom.multiResults.replaceChildren();
  dom.multiPermission.hidden = granted;
  dom.multiPermissionDenied.hidden = true;
  dom.multiBody.hidden = !granted;
  dom.multiNewFolderWrap.hidden = true;
  dom.multiCloseDups.checked = false;
  state.multiTabs = [];
  state.multiBusy = false;
  state.multiRestricted = 0;
  state.multiIncognito = 0;
  if (granted) populateMultiDestination();
}

async function grantMultiPermission() {
  let granted = false;
  try {
    granted = await chrome.permissions.request({ permissions: ['tabs'] });
  } catch {
    granted = false;
  }
  if (!granted) {
    dom.multiPermissionDenied.hidden = false;
    return;
  }
  dom.multiPermission.hidden = true;
  dom.multiBody.hidden = false;
  populateMultiDestination();
  await refreshMultiTabs();
}

function populateMultiDestination() {
  const select = dom.multiDestination;
  const previous = select.value;
  select.replaceChildren();
  select.append(h('option', { value: 'auto', text: t('dest_auto') }));
  for (const folder of state.folders) {
    if (isFavoritesFolder(folder)) continue;
    select.append(
      h('option', { value: folder.id, text: pathLabel(state.folders, folder.id, ' / ') }),
    );
  }
  select.append(h('option', { value: '__new__', text: t('dest_new_folder') }));
  if ([...select.options].some((option) => option.value === previous)) select.value = previous;
}

async function refreshMultiTabs() {
  try {
    const [tabs, currentWindow] = await Promise.all([
      chrome.tabs.query({}),
      chrome.windows.getCurrent().catch(() => null),
    ]);
    const { savable, restricted, incognitoCount } = classifyOpenTabs(tabs);
    const savedFlags = await Promise.all(
      savable.map((tab) =>
        vault.findByUrl(tab.url).then((entry) => Boolean(entry)).catch(() => false),
      ),
    );
    state.multiAllTabs = tabs.filter((tab) => !tab.incognito && !(tab.url || '').startsWith('chrome-extension://'));
    state.multiCurrentWindow = currentWindow?.id ?? null;
    state.multiRestricted = restricted.length;
    state.multiIncognito = incognitoCount;
    state.multiTabs = savable.map((tab, index) => ({
      id: tab.id,
      windowId: tab.windowId,
      active: tab.active === true,
      current: currentWindow ? tab.windowId === currentWindow.id : false,
      title: String(tab.title || tab.url || '').slice(0, 160),
      url: tab.url,
      favicon:
        typeof tab.favIconUrl === 'string' && tab.favIconUrl.startsWith('data:image/')
          ? tab.favIconUrl
          : '',
      saved: savedFlags[index],
      selected: false,
    }));
    renderMultiList();
    updateMultiCount();
  } catch (error) {
    showError(dom.multiError, errText(error) || t('multi_no_tabs'));
  }
}

function renderMultiList() {
  const list = dom.multiList;
  list.replaceChildren();
  const hidden = [];
  if (state.multiRestricted) hidden.push(t('multi_hidden_note', { restricted: state.multiRestricted, incognito: 0 }));
  if (state.multiIncognito) {
    hidden.push(
      t('multi_hidden_note', { restricted: state.multiRestricted, incognito: state.multiIncognito }),
    );
  }
  dom.multiNote.hidden = hidden.length === 0;
  dom.multiNote.textContent = hidden.join(' ');

  if (!state.multiTabs.length) {
    list.append(h('span', { class: 'folder-empty', text: t('multi_no_tabs') }));
    return;
  }
  for (const item of state.multiTabs) {
    const checkbox = h('input', {
      type: 'checkbox',
      class: 'row-select',
      'data-multi-id': String(item.id),
      checked: item.selected ? true : null,
      'aria-label': `Select ${item.title}`,
    });
    const monogram = item.favicon
      ? h('img', { class: 'multi-favicon', src: item.favicon, alt: '', width: '16', height: '16' })
      : h('span', { class: 'multi-monogram', 'aria-hidden': 'true', text: monogramFor(item.title) });
    const badges = [];
    if (item.current) badges.push(h('span', { class: 'multi-badge', text: t('multi_current_window') }));
    if (item.saved) badges.push(h('span', { class: 'multi-badge is-saved', text: t('multi_badge_saved') }));

    const row = h('label', { class: 'multi-row', 'data-current': item.current ? 'true' : null }, [
      checkbox,
      monogram,
      h('span', { class: 'multi-text' }, [
        h('span', { class: 'multi-title', text: item.title, title: item.title }),
        h('span', { class: 'multi-url', text: shortHost(item.url) }),
      ]),
      ...badges,
    ]);
    list.append(row);
  }
}

function monogramFor(text) {
  const clean = String(text || '?').trim();
  return (clean[0] || '?').toUpperCase();
}

function shortHost(url) {
  try {
    return new URL(url).host.replace(/^www\./, '');
  } catch {
    return String(url || '').slice(0, 60);
  }
}

function updateMultiCount() {
  const count = state.multiTabs.filter((item) => item.selected).length;
  dom.multiCount.textContent = tn('multi_count', count, { n: count });
  dom.multiSave.disabled = count === 0 || state.multiBusy;
  dom.multiSaveClose.disabled = count === 0 || state.multiBusy;
}

function setMultiSelection(predicate) {
  for (const item of state.multiTabs) item.selected = predicate(item);
  renderMultiList();
  updateMultiCount();
}

async function runMultiSave(closeMode) {
  if (state.multiBusy) return;
  const selected = state.multiTabs.filter((item) => item.selected);
  if (!selected.length) {
    showError(dom.multiError, t('multi_none'));
    return;
  }
  hideError(dom.multiError);

  // Destination: automatic domain folder, an existing folder, or a new one.
  let folderId = null;
  const destination = dom.multiDestination.value;
  if (destination === '__new__') {
    const name = dom.multiNewFolder.value.trim();
    if (!name) {
      showError(dom.multiError, t('multi_folder_error'));
      dom.multiNewFolder.focus();
      return;
    }
    try {
      const folder = await vault.createFolder(name);
      folderId = folder.id;
    } catch (error) {
      showError(dom.multiError, errText(error));
      return;
    }
  } else if (destination && destination !== 'auto') {
    folderId = destination;
  }
  const closeDups = dom.multiCloseDups.checked;

  if (closeMode) {
    const titles = selected.slice(0, 8).map((item) => `\u2022 ${item.title}`);
    if (selected.length > 8) titles.push(`\u2022 +${selected.length - 8}`);
    const collapseWindows = windowsThatWouldClose(state.multiAllTabs || [], selected.map((item) => item.id));
    let message = t('multi_close_confirm', { titles: titles.join('\n') });
    if (collapseWindows.length) message += `\n\n${t('multi_window_warn')}`;
    const confirmed = await confirmDialog({
      title: t('multi_confirm_title'),
      message,
      confirmLabel: t('multi_confirm_close', { n: selected.length }),
      danger: true,
    });
    if (!confirmed) return;
  }

  state.multiBusy = true;
  updateMultiCount();
  dom.multiSave.textContent = t('multi_running');
  dom.multiSaveClose.textContent = t('multi_running');

  const results = { saved: 0, already: 0, failed: 0, closed: 0, closeFailed: 0 };
  const closeIds = [];
  for (const item of selected) {
    try {
      const res = await vault.saveTab(
        folderId ? { url: item.url, title: item.title, folderId } : { url: item.url, title: item.title },
      );
      if (res.duplicate) {
        results.already += 1;
        if (closeMode && closeDups) closeIds.push(item.id);
      } else {
        results.saved += 1;
        if (closeMode) closeIds.push(item.id);
      }
    } catch {
      results.failed += 1;
    }
  }
  if (results.saved > 0) {
    try {
      await vault.recordActivity('tabsSavedBulk', results.saved);
    } catch {
      /* counters are best-effort */
    }
  }
  if (closeMode) {
    for (const id of closeIds) {
      try {
        await chrome.tabs.remove(id);
        results.closed += 1;
      } catch {
        results.closeFailed += 1; // the tab vanished or the browser refused
      }
    }
  }

  state.multiBusy = false;
  dom.multiSave.textContent = t('multi_save');
  dom.multiSaveClose.textContent = t('multi_save_close');
  renderMultiResults(results, closeMode);
  refreshBadge();
  await load({ resetLimit: false });
  // Re-query so closed tabs disappear and saved badges appear.
  await refreshMultiTabs();
}

function renderMultiResults(results, closeMode) {
  const lines = [
    t('multi_result_saved', { n: results.saved }),
    t('multi_result_already', { n: results.already }),
    t('multi_result_failed', { n: results.failed }),
  ];
  if (closeMode) {
    lines.push(t('multi_result_closed', { n: results.closed }));
    lines.push(t('multi_result_close_failed', { n: results.closeFailed }));
  }
  dom.multiResults.hidden = false;
  dom.multiResults.replaceChildren(
    ...lines.map((line) => h('div', { class: 'multi-result-line', text: line })),
  );
}

// ------------------------------------------------------- workspaces (019)

function loadWorkspacePreference() {
  try {
    return localStorage.getItem('cofretabs.workspace') || '';
  } catch {
    return '';
  }
}

function persistWorkspacePreference(id) {
  try {
    if (id) localStorage.setItem('cofretabs.workspace', id);
    else localStorage.removeItem('cofretabs.workspace');
  } catch {
    /* preference persistence is best-effort */
  }
}

async function refreshWorkspaces() {
  state.workspaces = (await vault.listWorkspaces().catch(() => [])) || [];
  if (state.workspaceId && !state.workspaces.some((ws) => ws.id === state.workspaceId)) {
    state.workspaceId = null; // the active workspace was deleted elsewhere
    persistWorkspacePreference('');
  }
  renderWorkspaceSection();
}

function activeWorkspace() {
  return state.workspaceId ? state.workspaces.find((ws) => ws.id === state.workspaceId) || null : null;
}

function renderWorkspaceSection() {
  const select = dom.workspaceSelect;
  if (!select) return;
  const previous = state.workspaceId || '';
  select.replaceChildren();
  select.append(h('option', { value: '', text: t('workspace_all') }));
  for (const ws of state.workspaces) {
    select.append(
      h('option', { value: ws.id, text: `${ws.name} · ${localeNumber(ws.tabCount ?? 0)}` }),
    );
  }
  select.value = [...select.options].some((option) => option.value === previous) ? previous : '';

  const active = activeWorkspace();
  dom.workspaceActions.hidden = !active;
  dom.workspaceHint.textContent = active
    ? active.description || t('workspace_active_hint', { n: localeNumber(active.tabCount ?? 0) })
    : t('workspace_hint');
}

function activateWorkspace(id) {
  state.workspaceId = id || null;
  persistWorkspacePreference(state.workspaceId);
  clearSelection();
  void load({ resetLimit: true });
}

async function openWorkspaceDialog(mode, workspace = null) {
  hideError(dom.workspaceError);
  state.workspaceDialogMode = mode;
  state.workspaceEditingId = mode === 'edit' && workspace ? workspace.id : null;
  state.workspaceColorTouched = false;

  dom.dialogWorkspaceTitle.textContent = mode === 'edit' ? t('workspace_edit_title') : t('workspace_new_title');
  dom.workspaceName.value = workspace?.name || '';
  dom.workspaceDescription.value = workspace?.description || '';
  dom.workspaceColor.value = workspace?.color || '#39ff72';
  dom.workspaceEmoji.value = workspace?.emoji || '';

  dom.workspaceIcon.replaceChildren();
  for (const id of FOLDER_ICON_IDS) {
    dom.workspaceIcon.append(h('option', { value: id, text: id === 'default' ? t('workspace_icon_default') : id }));
  }
  dom.workspaceIcon.value = workspace?.icon || 'default';

  dom.workspaceSubmit.disabled = false;
  dom.dialogWorkspace.showModal();
  setTimeout(() => dom.workspaceName.focus(), 0);
}

async function onWorkspaceSubmit(event) {
  event.preventDefault();
  hideError(dom.workspaceError);
  const name = dom.workspaceName.value.trim();
  if (!name) {
    showError(dom.workspaceError, t('workspace_name_required'));
    return;
  }
  const description = dom.workspaceDescription.value.trim();
  const emoji = normalizeFolderEmoji(dom.workspaceEmoji.value) || null;
  const icon = normalizeFolderIcon(dom.workspaceIcon.value) || null;
  const color = state.workspaceColorTouched ? normalizeHex(dom.workspaceColor.value) : null;

  dom.workspaceSubmit.disabled = true;
  try {
    if (state.workspaceDialogMode === 'create') {
      const workspace = await vault.createWorkspace({
        name,
        description,
        color,
        emoji,
        icon: icon === 'default' ? null : icon,
      });
      const undo = pushUndo('workspace creation', async () => {
        try {
          await vault.deleteWorkspace(workspace.id);
          if (state.workspaceId === workspace.id) activateWorkspace('');
          else await load({ resetLimit: false });
          return { ok: true };
        } catch (error) {
          return { ok: false, message: errText(error) };
        }
      });
      dom.dialogWorkspace.close();
      activateWorkspace(workspace.id);
      toastUndo(t('workspace_created', { name: workspace.name }), undo);
    } else {
      const id = state.workspaceEditingId;
      const current = state.workspaces.find((ws) => ws.id === id);
      const changes = { name, description, emoji, icon: icon === 'default' ? null : icon };
      if (color) changes.color = color;
      const previous = current
        ? {
            name: current.name,
            description: current.description || '',
            color: current.color,
            emoji: current.emoji,
            icon: current.icon,
          }
        : null;
      await vault.updateWorkspace(id, changes);
      if (previous) {
        pushUndo('workspace edit', async () => {
          try {
            await vault.updateWorkspace(id, previous);
            await load({ resetLimit: false });
            return { ok: true };
          } catch (error) {
            return { ok: false, message: errText(error) };
          }
        });
      }
      dom.dialogWorkspace.close();
      await load({ resetLimit: false });
      showToast(t('workspace_updated', { name }));
    }
  } catch (error) {
    showError(dom.workspaceError, errText(error));
    dom.workspaceSubmit.disabled = false;
  }
}

async function deleteActiveWorkspace() {
  const active = activeWorkspace();
  if (!active) return;
  const confirmed = await confirmDialog({
    title: t('workspace_delete_title'),
    message: t('workspace_delete_confirm', {
      name: active.name,
      n: localeNumber(active.tabCount ?? 0),
    }),
    confirmLabel: t('delete'),
  });
  if (!confirmed) return;

  try {
    const { workspace } = await vault.deleteWorkspace(active.id);
    const undo = pushUndo('workspace deletion', async () => {
      try {
        await vault.restoreWorkspace(workspace);
        await load({ resetLimit: false });
        return { ok: true };
      } catch (error) {
        return { ok: false, message: errText(error) };
      }
    });
    activateWorkspace('');
    toastUndo(t('workspace_deleted', { name: workspace.name }), undo);
  } catch (error) {
    showToast(errText(error), { tone: 'error' });
  }
}

async function openWorkspaceFoldersDialog() {
  const active = activeWorkspace();
  if (!active) return;
  state.wsFolderDraft = new Set(active.folderIds || []);
  renderWorkspaceFolderList();
  dom.dialogWorkspaceFolders.showModal();
}

function renderWorkspaceFolderList() {
  const list = dom.workspaceFolderList;
  list.replaceChildren();
  const folders = state.folders.filter((folder) => !isFavoritesFolder(folder));
  if (!folders.length) {
    list.append(h('span', { class: 'folder-empty', text: t('workspace_no_folders') }));
    return;
  }
  for (const folder of folders) {
    const checked = state.wsFolderDraft.has(folder.id);
    list.append(
      h('label', { class: 'multi-row' }, [
        h('input', {
          type: 'checkbox',
          class: 'row-select',
          'data-ws-folder': folder.id,
          checked: checked ? true : null,
          'aria-label': `Folder ${pathLabel(state.folders, folder.id, ' / ')}`,
        }),
        buildFolderIcon(folder, 15),
        h('span', { class: 'multi-text' }, [
          h('span', { class: 'multi-title', text: folder.name }),
          h('span', { class: 'multi-url', text: pathLabel(state.folders, folder.id, ' / ') }),
        ]),
      ]),
    );
  }
}

async function saveWorkspaceFolderMembership() {
  const active = activeWorkspace();
  if (!active) return;
  const current = Array.isArray(active.folderIds) ? active.folderIds : [];
  const next = [...state.wsFolderDraft];
  const addFolderIds = next.filter((id) => !current.includes(id));
  const removeFolderIds = current.filter((id) => !next.includes(id));
  try {
    if (addFolderIds.length || removeFolderIds.length) {
      const previous = [...current];
      await vault.setWorkspaceMembership(active.id, { addFolderIds, removeFolderIds });
      pushUndo('workspace folders', async () => {
        try {
          const now = active.folderIds || [];
          await vault.setWorkspaceMembership(active.id, {
            addFolderIds: previous.filter((id) => !now.includes(id)),
            removeFolderIds: now.filter((id) => !previous.includes(id)),
          });
          await load({ resetLimit: false });
          return { ok: true };
        } catch (error) {
          return { ok: false, message: errText(error) };
        }
      });
    }
    dom.dialogWorkspaceFolders.close();
    await load({ resetLimit: false });
    showToast(t('workspace_folders_saved'));
  } catch (error) {
    showToast(errText(error), { tone: 'error' });
  }
}

// ------------------------------------------- tab membership via bulk bar

function showWorkspacePicker() {
  const bar = dom.bulkActions;
  const existing = bar.querySelector('.bulk-ws-picker');
  if (existing) existing.remove();
  if (!state.workspaces.length) {
    showToast(t('workspace_none'), { tone: 'error' });
    return;
  }
  const select = h(
    'select',
    { class: 'move-select bulk-ws-picker', 'aria-label': t('Workspace for selected tabs') },
    [h('option', { value: '', text: t('bulk_workspace') })],
  );
  for (const ws of state.workspaces) select.append(h('option', { value: ws.id, text: ws.name }));
  if (state.workspaceId) {
    select.append(h('option', { value: '__remove__', text: t('workspace_picker_remove') }));
  }
  select.addEventListener('change', async () => {
    const value = select.value;
    select.remove();
    if (!value) return;
    await applyBulkWorkspace(value);
  });
  bar.append(select);
  select.focus();
}

async function applyBulkWorkspace(workspaceId) {
  const ids = [...state.selection.ids];
  if (!ids.length) return;
  const removing = workspaceId === '__remove__';
  const target = removing ? activeWorkspace() : state.workspaces.find((ws) => ws.id === workspaceId);
  if (!target) return;

  try {
    if (removing) {
      const previous = [...(target.tabIds || [])];
      await vault.setWorkspaceMembership(target.id, { removeTabIds: ids });
      pushUndo('workspace membership', async () => {
        try {
          const now = (await vault.listWorkspaces()).find((ws) => ws.id === target.id);
          const currentIds = now?.tabIds || [];
          await vault.setWorkspaceMembership(target.id, {
            addTabIds: previous.filter((id) => !currentIds.includes(id)),
            removeTabIds: currentIds.filter((id) => previous.includes(id) === false && ids.includes(id)),
          });
          await load({ resetLimit: false });
          return { ok: true };
        } catch (error) {
          return { ok: false, message: errText(error) };
        }
      });
      await load({ resetLimit: false });
      showToast(t('workspace_removed', { n: ids.length, name: target.name }));
    } else {
      const previous = [...(target.tabIds || [])];
      await vault.setWorkspaceMembership(target.id, { addTabIds: ids });
      pushUndo('workspace membership', async () => {
        try {
          const now = (await vault.listWorkspaces()).find((ws) => ws.id === target.id);
          const currentIds = now?.tabIds || [];
          await vault.setWorkspaceMembership(target.id, {
            addTabIds: previous.filter((id) => !currentIds.includes(id)),
            removeTabIds: ids.filter((id) => !previous.includes(id) && currentIds.includes(id)),
          });
          await load({ resetLimit: false });
          return { ok: true };
        } catch (error) {
          return { ok: false, message: errText(error) };
        }
      });
      await load({ resetLimit: false });
      showToast(t('workspace_added', { n: ids.length, name: target.name }));
    }
  } catch (error) {
    showToast(errText(error), { tone: 'error' });
  }
}

// ------------------------------------------- browsing sessions (020/021)

async function refreshSessions() {
  state.sessions = (await vault.listSessions().catch(() => [])) || [];
}

function sessionById(id) {
  return state.sessions.find((session) => session.id === id) || null;
}

function fillWorkspaceOptions(select, activeId) {
  select.replaceChildren();
  select.append(h('option', { value: '', text: t('workspace_none_option') }));
  for (const ws of state.workspaces) {
    select.append(h('option', { value: ws.id, text: ws.name, selected: ws.id === activeId ? true : null }));
  }
}

/** Requests the optional tabs permission (must start in a user gesture). */
async function ensureTabsPermission() {
  try {
    if (await chrome.permissions.contains({ permissions: ['tabs'] })) return true;
    return await chrome.permissions.request({ permissions: ['tabs'] });
  } catch {
    return false;
  }
}

// -------------------------------------------------------------- capture

async function captureCurrentWindowSession() {
  const granted = await ensureTabsPermission();
  if (!granted) {
    showToast(t('session_no_permission'), { tone: 'error' });
    return;
  }
  try {
    const currentWindow = await chrome.windows.getCurrent();
    const tabs = await chrome.tabs.query({ windowId: currentWindow.id });
    const { savable, incognitoCount } = classifyOpenTabs(tabs);
    const ordered = [...savable].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
    if (!ordered.length) {
      showToast(t('session_capture_empty'), { tone: 'error' });
      return;
    }
    const entries = ordered.map((tab) => ({
      url: tab.url,
      title: String(tab.title || tab.url).slice(0, 300),
      pinned: tab.pinned === true,
      active: tab.active === true,
      windowIndex: 0,
    }));
    openSessionSaveDialog(entries, {
      closeable: true,
      closeIds: ordered.map((tab) => tab.id),
      note: incognitoCount ? t('session_capture_hidden', { n: incognitoCount }) : '',
    });
  } catch (error) {
    showToast(errText(error), { tone: 'error' });
  }
}

function openSessionSaveDialog(entries, options = {}) {
  hideError(dom.sessionError);
  state.sessionDraftEntries = entries.map((entry) => ({ ...entry }));
  state.sessionCloseIds = options.closeIds || [];
  state.sessionCloseable = options.closeable === true;

  dom.sessionName.value = '';
  dom.sessionDescription.value = '';
  fillWorkspaceOptions(dom.sessionWorkspace, '');
  dom.sessionEntriesCount.textContent = options.note
    ? `${t('session_entries_n', { n: entries.length })} · ${options.note}`
    : t('session_entries_n', { n: entries.length });
  dom.sessionCloseWrap.hidden = !state.sessionCloseable;
  dom.sessionCloseTabs.checked = false;
  dom.sessionSaveSubmit.disabled = false;
  dom.dialogSessionSave.showModal();
  setTimeout(() => dom.sessionName.focus(), 0);
}

async function onSessionSaveSubmit(event) {
  event.preventDefault();
  hideError(dom.sessionError);
  const name = dom.sessionName.value.trim();
  if (!name) {
    showError(dom.sessionError, t('session_name_required'));
    return;
  }
  dom.sessionSaveSubmit.disabled = true;
  try {
    const session = await vault.createSession({
      name,
      description: dom.sessionDescription.value.trim(),
      workspaceId: dom.sessionWorkspace.value || null,
      entries: state.sessionDraftEntries,
    });
    try {
      await vault.recordActivity('sessionsSaved', 1);
    } catch {
      /* counters are best-effort */
    }
    dom.dialogSessionSave.close();
    await refreshSessions();
    if (state.view === 'sessions') renderAll();
    else renderCounts();
    showToast(t('session_created', { name: session.name }));

    const closeChecked = dom.sessionCloseTabs.checked && state.sessionCloseable;
    if (closeChecked && state.sessionCloseIds.length) {
      const confirmed = await confirmDialog({
        title: t('session_close_confirm_title'),
        message: t('session_close_confirm', { n: state.sessionCloseIds.length }),
        confirmLabel: t('session_close_confirm_btn', { n: state.sessionCloseIds.length }),
      });
      if (confirmed) {
        let closed = 0;
        let failed = 0;
        for (const id of state.sessionCloseIds) {
          try {
            await chrome.tabs.remove(id);
            closed += 1;
          } catch {
            failed += 1;
          }
        }
        showToast(t('session_close_result', { closed, failed }));
      }
    }
    state.sessionCloseIds = [];
  } catch (error) {
    showError(dom.sessionError, errText(error));
    dom.sessionSaveSubmit.disabled = false;
  }
}

// ------------------------------------------------------------------ view

function renderSessionsView() {
  if (!state.sessions.length) {
    dom.content.replaceChildren(
      emptyState({
        mark: '[ SESSIONS ]',
        title: t('session_empty_title'),
        text: t('session_empty_text'),
        actions: [
          actionButton(t('session_capture'), () => void captureCurrentWindowSession(), 'btn-primary'),
        ],
      }),
    );
    return;
  }
  const list = h('div', { class: 'session-list' });
  for (const session of state.sessions) {
    const workspace = state.workspaces.find((ws) => ws.id === session.workspaceId);
    list.append(
      h('article', { class: 'session-card' }, [
        h('div', { class: 'session-head' }, [
          h('span', { class: 'session-name', text: session.name }),
          workspace
            ? h('span', { class: 'multi-badge', text: workspace.name })
            : null,
          h('span', {
            class: 'session-meta',
            text: `${localeNumber(session.entries.length)} ${t('session_tabs_word')} · ${localeDate(session.updatedAt)}`,
          }),
        ]),
        session.description
          ? h('p', { class: 'session-description', text: session.description })
          : null,
        h('div', { class: 'session-actions' }, [
          h('button', {
            class: 'btn btn-primary btn-small',
            type: 'button',
            'data-action': 'session-restore',
            'data-id': session.id,
            text: t('session_restore'),
          }),
          h('button', {
            class: 'btn btn-ghost btn-small',
            type: 'button',
            'data-action': 'session-edit',
            'data-id': session.id,
            text: t('edit'),
          }),
          h('button', {
            class: 'btn btn-ghost btn-small',
            type: 'button',
            'data-action': 'session-duplicate',
            'data-id': session.id,
            text: t('session_duplicate'),
          }),
          h('button', {
            class: 'btn btn-danger btn-small',
            type: 'button',
            'data-action': 'session-delete',
            'data-id': session.id,
            text: t('delete'),
          }),
        ]),
      ]),
    );
  }
  dom.content.replaceChildren(list);
}

// ------------------------------------------------------------------ edit

function openSessionEditDialog(session) {
  hideError(dom.sessionEditError);
  state.sessionEditId = session.id;
  state.sessionDraftEntries = session.entries.map((entry) => ({ ...entry }));
  dom.sessionEditName.value = session.name;
  dom.sessionEditDescription.value = session.description || '';
  fillWorkspaceOptions(dom.sessionEditWorkspace, session.workspaceId || '');
  renderSessionEditEntries();
  dom.dialogSessionEdit.showModal();
  setTimeout(() => dom.sessionEditName.focus(), 0);
}

function renderSessionEditEntries() {
  const container = dom.sessionEditEntries;
  container.replaceChildren();
  if (!state.sessionDraftEntries.length) {
    container.append(h('span', { class: 'folder-empty', text: t('session_no_entries') }));
    return;
  }
  state.sessionDraftEntries.forEach((entry, index) => {
    container.append(
      h('div', { class: 'multi-row session-entry-row' }, [
        h('span', { class: 'multi-monogram', 'aria-hidden': 'true', text: monogramFor(entry.title) }),
        h('span', { class: 'multi-text' }, [
          h('span', { class: 'multi-title', text: entry.title, title: entry.title }),
          h('span', { class: 'multi-url', text: shortHost(entry.url) }),
        ]),
        h('button', {
          class: 'tag-mini',
          type: 'button',
          'data-session-action': 'up',
          'data-index': String(index),
          disabled: index === 0 ? true : null,
          'aria-label': t('session_move_up'),
          text: t('\u2191'),
        }),
        h('button', {
          class: 'tag-mini',
          type: 'button',
          'data-session-action': 'down',
          'data-index': String(index),
          disabled: index === state.sessionDraftEntries.length - 1 ? true : null,
          'aria-label': t('session_move_down'),
          text: t('\u2193'),
        }),
        h('button', {
          class: 'tag-mini',
          type: 'button',
          'data-session-action': 'remove',
          'data-index': String(index),
          'aria-label': t('session_remove_entry'),
          text: t('\u00d7'),
        }),
      ]),
    );
  });
}

function handleSessionEntryAction(action, index) {
  const draft = state.sessionDraftEntries;
  if (!Number.isInteger(index) || index < 0 || index >= draft.length) return;
  if (action === 'up' && index > 0) {
    [draft[index - 1], draft[index]] = [draft[index], draft[index - 1]];
  } else if (action === 'down' && index < draft.length - 1) {
    [draft[index + 1], draft[index]] = [draft[index], draft[index + 1]];
  } else if (action === 'remove') {
    draft.splice(index, 1);
  }
  renderSessionEditEntries();
}

async function persistSessionEdit() {
  const session = sessionById(state.sessionEditId);
  if (!session) return;
  hideError(dom.sessionEditError);
  const name = dom.sessionEditName.value.trim();
  if (!name) {
    showError(dom.sessionEditError, t('session_name_required'));
    return;
  }
  const previous = {
    name: session.name,
    description: session.description || '',
    workspaceId: session.workspaceId || null,
    entries: session.entries.map((entry) => ({ ...entry })),
  };
  try {
    await vault.updateSession(session.id, {
      name,
      description: dom.sessionEditDescription.value.trim(),
      workspaceId: dom.sessionEditWorkspace.value || null,
      entries: state.sessionDraftEntries,
    });
    pushUndo('session edit', async () => {
      try {
        await vault.updateSession(session.id, previous);
        await refreshSessions();
        if (state.view === 'sessions') renderAll();
        return { ok: true };
      } catch (error) {
        return { ok: false, message: errText(error) };
      }
    });
    dom.dialogSessionEdit.close();
    await refreshSessions();
    if (state.view === 'sessions') renderAll();
    showToast(t('session_updated'));
  } catch (error) {
    showError(dom.sessionEditError, errText(error));
  }
}

async function duplicateSession(id) {
  try {
    const copy = await vault.duplicateSession(id);
    await refreshSessions();
    if (state.view === 'sessions') renderAll();
    showToast(t('session_duplicated', { name: copy.name }));
  } catch (error) {
    showToast(errText(error), { tone: 'error' });
  }
}

async function deleteSession(id) {
  const session = sessionById(id);
  if (!session) return;
  const confirmed = await confirmDialog({
    title: t('session_delete_title'),
    message: t('session_delete_confirm', { name: session.name }),
    confirmLabel: t('delete'),
  });
  if (!confirmed) return;
  try {
    const { session: deleted } = await vault.deleteSession(id);
    const undo = pushUndo('session deletion', async () => {
      try {
        await vault.restoreSession(deleted);
        await refreshSessions();
        if (state.view === 'sessions') renderAll();
        return { ok: true };
      } catch (error) {
        return { ok: false, message: errText(error) };
      }
    });
    await refreshSessions();
    if (state.view === 'sessions') renderAll();
    else renderCounts();
    toastUndo(t('session_deleted', { name: deleted.name }), undo);
  } catch (error) {
    showToast(errText(error), { tone: 'error' });
  }
}

// --------------------------------------------------------------- restore

async function openSessionRestoreDialog(session) {
  hideError(dom.sessionRestoreError);
  dom.sessionRestoreResults.hidden = true;
  dom.sessionRestoreResults.replaceChildren();
  state.sessionRestoreId = session.id;
  state.sessionRestoreChecked = new Set(session.entries.map((_, index) => index));
  dom.sessionRestoreCount.textContent = t('session_restore_count', {
    n: session.entries.length,
    name: session.name,
  });
  dom.sessionRestoreDest.value = 'current';
  dom.sessionRestoreDups.value = 'skip';
  renderSessionRestoreEntries(session);
  dom.sessionRestoreSubmit.disabled = false;
  dom.dialogSessionRestore.showModal();
}

function renderSessionRestoreEntries(session) {
  const container = dom.sessionRestoreEntries;
  container.replaceChildren();
  session.entries.forEach((entry, index) => {
    const checked = state.sessionRestoreChecked.has(index);
    container.append(
      h('label', { class: 'multi-row' }, [
        h('input', {
          type: 'checkbox',
          class: 'row-select',
          'data-restore-index': String(index),
          checked: checked ? true : null,
          'aria-label': `Restore ${entry.title}`,
        }),
        h('span', { class: 'multi-monogram', 'aria-hidden': 'true', text: monogramFor(entry.title) }),
        h('span', { class: 'multi-text' }, [
          h('span', { class: 'multi-title', text: entry.title, title: entry.title }),
          h('span', { class: 'multi-url', text: shortHost(entry.url) }),
        ]),
        entry.pinned ? h('span', { class: 'multi-badge', text: t('session_pinned') }) : null,
      ]),
    );
  });
}

async function runSessionRestore() {
  const session = sessionById(state.sessionRestoreId);
  if (!session) return;
  hideError(dom.sessionRestoreError);
  const selected = session.entries.filter((_, index) => state.sessionRestoreChecked.has(index));
  if (!selected.length) {
    showError(dom.sessionRestoreError, t('session_restore_none'));
    return;
  }

  const destination = dom.sessionRestoreDest.value;
  const dupMode = dom.sessionRestoreDups.value;

  // Skip/focus need to read open tab URLs; 'copy' never does.
  let openUrls = [];
  if (dupMode !== 'copy') {
    const granted = await ensureTabsPermission();
    if (!granted) {
      showError(dom.sessionRestoreError, t('session_no_permission'));
      return;
    }
    try {
      openUrls = (await chrome.tabs.query({})).map((tab) => tab.url);
    } catch {
      openUrls = [];
    }
  }

  const plan = planSessionRestore(selected, openUrls, dupMode);
  if (!plan.toCreate.length && !plan.toFocus.length) {
    renderRestoreResults({
      created: 0,
      focused: 0,
      skipped: plan.toSkip.length,
      failed: 0,
    });
    return;
  }

  if (selected.length > 10) {
    const confirmed = await confirmDialog({
      title: t('session_restore_confirm_title'),
      message: t('session_restore_confirm', { n: selected.length }),
      confirmLabel: t('session_restore_btn'),
      danger: false,
    });
    if (!confirmed) return;
  }

  dom.sessionRestoreSubmit.disabled = true;
  const results = { created: 0, focused: 0, skipped: plan.toSkip.length, failed: 0 };
  try {
    let windowId;
    if (destination === 'new' && plan.toCreate.length) {
      const win = await chrome.windows.create({ focused: true });
      windowId = win?.id;
    }

    // Batched creation so a large session cannot overwhelm the browser.
    const createdTabs = [];
    const CHUNK = 8;
    for (let i = 0; i < plan.toCreate.length; i += CHUNK) {
      const chunk = plan.toCreate.slice(i, i + CHUNK);
      await Promise.all(
        chunk.map(async (entry) => {
          try {
            const tab = await chrome.tabs.create({
              url: entry.url,
              active: false,
              pinned: entry.pinned === true,
              ...(windowId ? { windowId } : {}),
            });
            createdTabs.push({ entry, tab });
            results.created += 1;
          } catch {
            results.failed += 1; // invalid URL or browser refusal — never fatal
          }
        }),
      );
      await new Promise((resolve) => setTimeout(resolve, 60));
    }

    // Restore the intended active tab where possible.
    const activeCreated = createdTabs.find((item) => item.entry.active);
    if (activeCreated?.tab?.id) {
      try {
        await chrome.tabs.update(activeCreated.tab.id, { active: true });
      } catch {
        /* the first tab stays active otherwise */
      }
    } else if (createdTabs.length) {
      try {
        await chrome.tabs.update(createdTabs[0].tab.id, { active: true });
      } catch {
        /* non-critical */
      }
    }

    // Focus already-open matches (never closes anything).
    if (plan.toFocus.length) {
      const openTabs = await chrome.tabs.query({});
      for (const focusEntry of plan.toFocus) {
        const match = openTabs.find((tab) => normalizePageUrl(tab.url) === focusEntry.url);
        if (!match) {
          results.failed += 1;
          continue;
        }
        try {
          await chrome.tabs.update(match.id, { active: true });
          if (typeof match.windowId === 'number') {
            await chrome.windows.update(match.windowId, { focused: true }).catch(() => {});
          }
          results.focused += 1;
        } catch {
          results.failed += 1;
        }
      }
    }

    try {
      await vault.recordActivity('sessionsRestored', 1);
    } catch {
      /* counters are best-effort */
    }
  } finally {
    dom.sessionRestoreSubmit.disabled = false;
    renderRestoreResults(results);
  }
}

function renderRestoreResults(results) {
  dom.sessionRestoreResults.hidden = false;
  dom.sessionRestoreResults.replaceChildren(
    ...[
      t('session_result_created', { n: results.created }),
      t('session_result_focused', { n: results.focused }),
      t('session_result_skipped', { n: results.skipped }),
      t('session_result_failed', { n: results.failed }),
    ].map((line) => h('div', { class: 'multi-result-line', text: line })),
  );
}

// ---------------------------------------------- bookmark import (022)

function openBookmarkImportDialog() {
  hideError(dom.bmError);
  dom.bmPreview.hidden = true;
  dom.bmResults.hidden = true;
  dom.bmResults.replaceChildren();
  dom.bmImportSubmit.disabled = true;
  dom.bmFile.value = '';
  state.bmTree = null;
  state.bmUnchecked = new Set();
  dom.dialogBookmarks.showModal();
}

async function onBookmarkFileChosen(event) {
  hideError(dom.bmError);
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    const text = await file.text();
    const parsed = parseBookmarksHtml(text);
    if (!parsed.ok) {
      showError(dom.bmError, parsed.error || t('bm_parse_error'));
      return;
    }
    resetBookmarkPreview(parsed.roots, parsed.counts, parsed.invalid.length, t('bm_source_file'));
  } catch {
    showError(dom.bmError, t('bm_parse_error'));
  }
}

async function importFromBrowserBookmarks() {
  hideError(dom.bmError);
  let granted = false;
  try {
    granted = await chrome.permissions.request({ permissions: ['bookmarks'] });
  } catch {
    granted = false;
  }
  if (!granted) {
    showError(dom.bmError, t('bm_permission_denied'));
    return;
  }
  try {
    const tree = await chrome.bookmarks.getTree();
    const roots = convertBookmarkNodes(tree?.[0]?.children || tree || []);
    if (!roots.length) {
      showError(dom.bmError, t('bm_empty_browser'));
      return;
    }
    resetBookmarkPreview(roots, countBookmarkTree(roots), 0, t('bm_source_browser'));
  } catch (error) {
    showError(dom.bmError, errText(error) || t('bm_permission_denied'));
  }
}

/** Converts chrome.bookmarks nodes to the same shape as the HTML parser. */
function convertBookmarkNodes(nodes) {
  const out = [];
  for (const node of Array.isArray(nodes) ? nodes : []) {
    if (!node || typeof node !== 'object') continue;
    if (typeof node.url === 'string' && node.url) {
      out.push({ type: 'bookmark', name: String(node.title || node.url).slice(0, 300), url: node.url });
    } else if (Array.isArray(node.children) && node.children.length) {
      const children = convertBookmarkNodes(node.children);
      if (node.title) out.push({ type: 'folder', name: String(node.title).slice(0, 80), children });
      else out.push(...children); // untitled root wrapper
    }
  }
  return out;
}

function countBookmarkTree(nodes) {
  let bookmarks = 0;
  let folders = 0;
  const walk = (list) => {
    for (const node of list) {
      if (node.type === 'folder') {
        folders += 1;
        walk(node.children || []);
      } else bookmarks += 1;
    }
  };
  walk(nodes);
  return { bookmarks, folders };
}

function resetBookmarkPreview(tree, counts, invalidCount, sourceLabel) {
  state.bmSource = sourceLabel;
  state.bmTree = tree;
  state.bmUnchecked = new Set();
  state.bmCounts = counts;
  state.bmInvalid = invalidCount;
  dom.bmPreview.hidden = false;
  dom.bmImportSubmit.disabled = false;
  populateBookmarkDestination();
  renderBookmarkTree();
  void updateBookmarkCounts();
}

function populateBookmarkDestination() {
  const select = dom.bmDestination;
  const previous = select.value;
  select.replaceChildren();
  select.append(h('option', { value: 'preserve', text: t('bm_dest_preserve') }));
  select.append(h('option', { value: 'domain', text: t('bm_dest_domain') }));
  for (const folder of state.folders) {
    if (isFavoritesFolder(folder)) continue;
    select.append(
      h('option', { value: folder.id, text: pathLabel(state.folders, folder.id, ' / ') }),
    );
  }
  select.append(h('option', { value: '__new__', text: t('bm_dest_new') }));
  if ([...select.options].some((option) => option.value === previous)) select.value = previous;
}

function renderBookmarkTree() {
  const container = dom.bmTree;
  container.replaceChildren();
  if (!state.bmTree?.length) return;

  const walk = (nodes, prefix, depth) => {
    nodes.forEach((node, index) => {
      const path = prefix ? `${prefix}.${index}` : String(index);
      const checked = !state.bmUnchecked.has(path);
      if (node.type === 'folder') {
        const row = h('label', { class: 'multi-row bm-folder-row' }, [
          h('input', {
            type: 'checkbox',
            class: 'row-select',
            'data-bm-path': path,
            checked: checked ? true : null,
            'aria-label': `Folder ${node.name}`,
          }),
          h('span', { class: 'multi-monogram', 'aria-hidden': 'true', text: t('\u{1F4C1}') }),
          h('span', { class: 'multi-text' }, [
            h('span', { class: 'multi-title', text: node.name }),
            h('span', { class: 'multi-url', text: t('bm_folder_label', { n: countBookmarkTree([node]).bookmarks }) }),
          ]),
        ]);
        row.dataset.depth = String(depth);
        container.append(row);
        walk(node.children || [], path, depth + 1);
      } else {
        const row = h('label', { class: 'multi-row' }, [
          h('input', {
            type: 'checkbox',
            class: 'row-select',
            'data-bm-path': path,
            checked: checked ? true : null,
            'aria-label': `Bookmark ${node.name}`,
          }),
          h('span', { class: 'multi-monogram', 'aria-hidden': 'true', text: monogramFor(node.name) }),
          h('span', { class: 'multi-text' }, [
            h('span', { class: 'multi-title', text: node.name, title: node.name }),
            h('span', { class: 'multi-url', text: shortHost(node.url) }),
          ]),
        ]);
        row.dataset.depth = String(depth);
        container.append(row);
      }
    });
  };
  walk(state.bmTree, '', 1);
  updateBookmarkSelectedCount();
}

function selectedBookmarks() {
  const out = [];
  const walk = (nodes, prefix, allowed) => {
    (nodes || []).forEach((node, index) => {
      const path = prefix ? `${prefix}.${index}` : String(index);
      const selected = allowed && !state.bmUnchecked.has(path);
      if (node.type === 'bookmark') {
        if (selected) out.push(node);
      } else {
        walk(node.children || [], path, selected);
      }
    });
  };
  walk(state.bmTree, '', true);
  return out;
}

function updateBookmarkSelectedCount() {
  const count = selectedBookmarks().length;
  dom.bmSelected.textContent = t('bm_selected', { n: count });
  dom.bmImportSubmit.disabled = count === 0 || state.bmImportBusy === true;
}

async function updateBookmarkCounts() {
  const selected = selectedBookmarks();
  let duplicates = 0;
  for (const bookmark of selected) {
    try {
      const existing = await vault.findByUrl(bookmark.url);
      if (existing && !existing.deletedAt) duplicates += 1;
    } catch {
      /* treat as new */
    }
  }
  dom.bmCounts.textContent = t('bm_counts', {
    source: state.bmSource || '',
    bookmarks: localeNumber(state.bmCounts?.bookmarks ?? 0),
    folders: localeNumber(state.bmCounts?.folders ?? 0),
    invalid: localeNumber(state.bmInvalid ?? 0),
  });
  dom.bmDupsNote.textContent = t('bm_dups_note', { n: localeNumber(duplicates) });
}

async function runBookmarkImport() {
  if (state.bmImportBusy) return;
  hideError(dom.bmError);
  const selected = selectedBookmarks();
  if (!selected.length) {
    showError(dom.bmError, t('bm_none_selected'));
    return;
  }

  const destination = dom.bmDestination.value;
  const preserveHierarchy = destination === 'preserve' || destination === '__new__';
  let rootFolderId = null;
  const createdFolderIds = [];
  const createdTabIds = [];

  if (destination === '__new__') {
    const name = dom.bmNewFolder.value.trim();
    if (!name) {
      showError(dom.bmError, t('bm_new_folder_required'));
      dom.bmNewFolder.focus();
      return;
    }
    try {
      const folder = await vault.createFolder(name);
      rootFolderId = folder.id;
      createdFolderIds.push(folder.id);
    } catch (error) {
      showError(dom.bmError, errText(error));
      return;
    }
  } else if (destination !== 'domain' && destination !== 'preserve') {
    rootFolderId = destination;
  }

  state.bmImportBusy = true;
  updateBookmarkSelectedCount();
  dom.bmImportSubmit.textContent = t('bm_running');

  const results = { imported: 0, duplicates: 0, failed: 0, folders: 0, flattened: 0 };
  const folderCache = new Map();

  const ensureFolder = async (name, parentId) => {
    const key = `${parentId || ''}|${name.toLowerCase()}`;
    if (folderCache.has(key)) return folderCache.get(key);
    // Reuse an existing same-name child (merge) instead of colliding.
    const existing = childrenOf(state.folders, parentId).find(
      (folder) => !isFavoritesFolder(folder) && folder.name.toLowerCase() === name.toLowerCase(),
    );
    if (existing) {
      folderCache.set(key, existing.id);
      return existing.id;
    }
    try {
      const folder = await vault.createFolder(name, { parentId: parentId || null });
      folderCache.set(key, folder.id);
      createdFolderIds.push(folder.id);
      results.folders += 1;
      // Make reuse checks see it within this run.
      state.folders.push({ ...folder, count: 0, lastSavedAt: null });
      return folder.id;
    } catch {
      return parentId; // creation failed: keep the bookmarks, flatten the folder
    }
  };

  const saveBookmark = async (node, folderTarget) => {
    try {
      const res = await vault.saveTab(
        folderTarget
          ? { url: node.url, title: node.name, folderId: folderTarget }
          : { url: node.url, title: node.name },
      );
      if (res.duplicate) results.duplicates += 1;
      else {
        results.imported += 1;
        createdTabIds.push(res.entry.id);
      }
    } catch {
      results.failed += 1;
    }
  };

  const walkImport = async (nodes, parentId, depth, prefix, allowed) => {
    const list = nodes || [];
    for (let index = 0; index < list.length; index += 1) {
      const node = list[index];
      const path = prefix ? `${prefix}.${index}` : String(index);
      if (!allowed || state.bmUnchecked.has(path)) continue; // unchecked subtrees are skipped
      if (node.type === 'folder') {
        let nextParent = parentId;
        if (preserveHierarchy) {
          if (depth <= MAX_FOLDER_DEPTH) {
            nextParent = await ensureFolder(node.name, parentId);
          } else {
            results.flattened += 1; // non-destructive depth fallback
          }
        }
        await walkImport(node.children || [], nextParent, depth + 1, path, true);
      } else {
        await saveBookmark(node, parentId);
      }
    }
  };

  try {
    await walkImport(state.bmTree, rootFolderId, 1, '', true);
    if (results.imported > 0) {
      try {
        await vault.recordActivity('bookmarksImported', results.imported);
      } catch {
        /* counters are best-effort */
      }
    }
    if (createdTabIds.length || createdFolderIds.length) {
      const undo = pushUndo('bookmark import', async () => {
        try {
          const removed = await vault.removeImportedRecords({
            tabIds: createdTabIds,
            folderIds: createdFolderIds,
          });
          await load({ resetLimit: true });
          return { ok: true, removed };
        } catch (error) {
          return { ok: false, message: errText(error) };
        }
      });
      toastUndo(t('bm_done', { n: results.imported }), undo);
    } else {
      showToast(t('bm_done', { n: results.imported }));
    }
    renderBookmarkResults(results);
    await load({ resetLimit: true });
    await refreshWorkspaces();
    // Refresh duplicate counts against the new state.
    await updateBookmarkCounts();
  } finally {
    state.bmImportBusy = false;
    dom.bmImportSubmit.textContent = t('bm_import');
    updateBookmarkSelectedCount();
  }
}

function renderBookmarkResults(results) {
  dom.bmResults.hidden = false;
  dom.bmResults.replaceChildren(
    ...[
      t('bm_result_imported', { n: results.imported }),
      t('bm_result_dupes', { n: results.duplicates }),
      t('bm_result_failed', { n: results.failed }),
      t('bm_result_folders', { n: results.folders }),
      results.flattened ? t('bm_result_flattened', { n: results.flattened }) : null,
    ]
      .filter(Boolean)
      .map((line) => h('div', { class: 'multi-result-line', text: line })),
  );
}

// ---------------------------------------------- command palette (023/024)

function paletteItems(query) {
  const concealGhost =
    state.vaultStatus?.prefs?.ghostConceal === true &&
    !['ghost', '/ghost'].includes(String(query || '').trim().toLowerCase());
  const statics = COMMANDS.filter((cmd) => !(cmd.id === 'ghost' && concealGhost)).map((cmd) => ({
    kind: 'command',
    id: cmd.id,
    title: t(cmd.titleKey),
    aliases: cmd.aliases,
  }));
  if (!query) return statics.slice(0, 16);

  const entities = [
    ...statics,
    ...workspaceCommands(state.workspaces, state.workspaceId).map((ws) => ({ ...ws, kind: 'workspace' })),
    ...state.sessions.map((session) => ({
      kind: 'session',
      id: session.id,
      title: session.name,
      aliases: [t('nav_sessions')],
    })),
    ...state.folders
      .filter((folder) => !isFavoritesFolder(folder))
      .map((folder) => ({
        kind: 'folder',
        id: folder.id,
        title: pathLabel(state.folders, folder.id, ' / '),
        aliases: [folder.name, t('nav_folders')],
      })),
    ...state.tags.map((tag) => ({ kind: 'tag', id: tag.id, title: tag.name, aliases: ['tag'] })),
    ...BUILT_IN_SMART_FOLDERS.map((def) => ({ kind: 'smart', id: def.id, title: def.name })),
    ...state.smartDefs.map((def) => ({ kind: 'smart', id: def.id, title: def.name })),
    ...(state.data?.items || []).slice(0, 60).map((entry) => ({
      kind: 'tab',
      id: entry.id,
      title: entry.title,
      aliases: [entry.hostname, entry.folderName, t('nav_all')],
    })),
  ];
  return matchCommands(query, entities, 16);
}

function openPalette() {
  if (dom.dialogPalette.open) return;
  state.paletteReturnFocus = document.activeElement;
  state.paletteIndex = 0;
  dom.paletteInput.value = '';
  renderPalette('');
  dom.dialogPalette.showModal();
  setTimeout(() => dom.paletteInput.focus(), 0);
}

function renderPalette(query) {
  const items = paletteItems(String(query || '').trim());
  state.paletteItems = items;
  if (state.paletteIndex >= items.length) state.paletteIndex = 0;
  dom.paletteList.replaceChildren();

  if (!items.length) {
    dom.paletteList.append(h('span', { class: 'folder-empty', text: t('palette_no_results') }));
    return;
  }
  items.forEach((item, index) => {
    const row = h(
      'button',
      {
        class: 'palette-row',
        type: 'button',
        role: 'option',
        'aria-selected': index === state.paletteIndex ? 'true' : 'false',
      },
      [
        h('span', { class: 'palette-kind', text: t(`kind_${item.kind}`) }),
        h('span', { class: 'palette-title', text: item.title }),
        item.active ? h('span', { class: 'palette-badge', text: t('palette_active') }) : null,
      ],
    );
    row.dataset.index = String(index);
    if (index === state.paletteIndex) row.classList.add('is-selected');
    row.addEventListener('click', () => void runPaletteItem(index));
    dom.paletteList.append(row);
  });
}

function movePaletteSelection(delta) {
  const items = state.paletteItems || [];
  if (!items.length) return;
  state.paletteIndex = Math.max(0, Math.min(items.length - 1, state.paletteIndex + delta));
  const rows = dom.paletteList.querySelectorAll('.palette-row');
  rows.forEach((row, index) => {
    const selected = index === state.paletteIndex;
    row.classList.toggle('is-selected', selected);
    row.setAttribute('aria-selected', selected ? 'true' : 'false');
    if (selected) row.scrollIntoView({ block: 'nearest' });
  });
}

async function runPaletteItem(index) {
  const item = (state.paletteItems || [])[index];
  if (!item) return;
  const close = () => {
    if (dom.dialogPalette.open) dom.dialogPalette.close();
  };

  switch (item.kind) {
    case 'command':
      close();
      await runCommand(item.id);
      return;
    case 'workspace':
      close();
      activateWorkspace(item.id);
      return;
    case 'session': {
      close();
      const session = sessionById(item.id);
      if (session) openSessionRestoreDialog(session);
      return;
    }
    case 'folder':
      close();
      navigate('folder', item.id);
      return;
    case 'tag':
      close();
      toggleTagFilter(item.id);
      return;
    case 'smart':
      close();
      openSmart(item.id);
      return;
    case 'tab': {
      close();
      const entry = (state.data?.items || []).find((candidate) => candidate.id === item.id);
      if (entry) void openSavedUrl(entry.url);
      return;
    }
    default:
      close();
  }
}

/** Best-effort "current tab" outside the library (Tasks017/023). */
/** Resolves the save target EXPLICITLY (Task 053): a single unambiguous
 *  candidate outside the library window is used directly; multiple
 *  candidates open a picker — closing never runs on a heuristic. */
async function resolveCurrentTabCandidate() {
  const granted = await ensureTabsPermission();
  if (!granted) return { error: 'perm' };
  try {
    const [allTabs, libraryWindow] = await Promise.all([
      chrome.tabs.query({}),
      chrome.windows.getCurrent(),
    ]);
    const isSavable = (tab) =>
      tab && normalizePageUrl(tab.url || '') && !(tab.url || '').startsWith('chrome-extension://');
    const candidates = allTabs.filter((tab) => tab.windowId !== libraryWindow.id && isSavable(tab));
    if (!candidates.length) return { error: 'none' };
    if (candidates.length === 1) return { tab: candidates[0] };
    return { candidates };
  } catch {
    return { error: 'none' };
  }
}

/** Explicit chooser shown whenever the target is ambiguous. Resolves null
 *  on cancel — nothing is saved or closed without a definite target. */
function pickTabFromList(candidates) {
  return new Promise((resolve) => {
    let selectedId = null;
    const dialog = h('dialog', {
      class: 'dialog',
      id: 'dialog-tab-pick',
      'aria-labelledby': 'tab-pick-title',
    });
    const rows = candidates.map((tab) =>
      h('label', { class: 'multi-row' }, [
        h('input', {
          type: 'radio',
          name: 'tab-pick',
          value: String(tab.id),
          'aria-label': String(tab.title || tab.url || ''),
          onchange: () => {
            selectedId = tab.id;
          },
        }),
        h('span', { class: 'multi-monogram', 'aria-hidden': 'true', text: (String(tab.title || '?')[0] || '?').toUpperCase() }),
        h('span', { class: 'multi-text' }, [
          h('span', { class: 'multi-title', text: String(tab.title || tab.url || '') }),
          h('span', { class: 'multi-url', text: shortHost(String(tab.url || '')) }),
        ]),
      ]),
    );
    const cancelButton = h('button', {
      class: 'btn btn-ghost',
      type: 'button',
      text: t('cancel'),
      onclick: () => dialog.close(),
    });
    const pickButton = h('button', {
      class: 'btn btn-primary',
      type: 'button',
      text: t('tab_pick_btn'),
      onclick: () => {
        if (selectedId !== null) dialog.close();
      },
    });
    dialog.append(
      h('div', { class: 'dialog-body' }, [
        h('div', { class: 'dialog-head' }, [
          h('h2', { id: 'tab-pick-title', text: t('tab_pick_title') }),
          h('button', {
            class: 'dialog-close',
            type: 'button',
            'aria-label': t('close'),
            text: '×',
            onclick: () => dialog.close(),
          }),
        ]),
        h('p', { class: 'dialog-hint', text: t('tab_pick_hint') }),
        h('div', { class: 'multi-list', role: 'radiogroup', 'aria-label': t('tab_pick_title') }, rows),
        h('div', { class: 'dialog-actions' }, [cancelButton, pickButton]),
      ]),
    );
    document.body.append(dialog);
    dialog.addEventListener('close', () => {
      const chosen = candidates.find((tab) => tab.id === selectedId) || null;
      dialog.remove();
      resolve(chosen);
    });
    dialog.showModal();
    setTimeout(() => rows[0]?.querySelector('input')?.focus(), 0);
  });
}

async function runCommand(id) {
  switch (id) {
    case 'save-current':
    case 'save-close-current': {
      const candidate = await resolveCurrentTabCandidate();
      if (candidate.error) {
        showToast(t(candidate.error === 'perm' ? 'session_no_permission' : 'palette_no_candidate'), {
          tone: 'error',
        });
        return;
      }
      // Ambiguous target → explicit chooser; cancel means nothing happens.
      const tab = candidate.tab || (candidate.candidates ? await pickTabFromList(candidate.candidates) : null);
      if (!tab) return;
      try {
        const res = await vault.saveTab({
          url: tab.url,
          title: String(tab.title || '').slice(0, 300),
        });
        refreshBadge();
        await load({ resetLimit: false });
        if (res.duplicate) showToast(t('palette_already'));
        else showToast(t('palette_saved'));
        if (id === 'save-close-current') {
          try {
            const current = await chrome.tabs.get(tab.id);
            const nowUrl = normalizePageUrl(current.url || '');
            const wasUrl = normalizePageUrl(tab.url || '');
            if (nowUrl && wasUrl && nowUrl === wasUrl) {
              await chrome.tabs.remove(tab.id);
              showToast(t('palette_closed'));
            } else {
              showToast(t('palette_close_changed'), { tone: 'error' });
            }
          } catch {
            showToast(t('palette_closed'));
          }
        }
      } catch (error) {
        showToast(errText(error), { tone: 'error' });
      }
      return;
    }
    case 'multi-save':
      void startMultiSaveFlow(true);
      return;
    case 'import-bookmarks':
      openBookmarkImportDialog();
      return;
    case 'add-tab':
      openAddDialog();
      return;
    case 'new-folder':
      openFolderCreate();
      return;
    case 'new-workspace':
      void openWorkspaceDialog('create');
      return;
    case 'save-session':
      void captureCurrentWindowSession();
      return;
    case 'open-sessions':
      navigate('sessions');
      return;
    case 'goto-all':
      navigate('all');
      return;
    case 'goto-folders':
      navigate('folders');
      return;
    case 'goto-stats':
      navigate('stats');
      return;
    case 'goto-workspaces':
      navigate('all');
      dom.workspaceSection?.scrollIntoView({ block: 'start' });
      setTimeout(() => dom.workspaceSelect?.focus(), 150);
      return;
    case 'goto-trash':
      navigate('trash');
      return;
    case 'focus-search':
      dom.searchInput.focus();
      dom.searchInput.select();
      return;
    case 'cycle-theme':
      cycleTheme();
      return;
    case 'toggle-density':
      dom.toggleDensity?.click();
      return;
    case 'toggle-view':
      dom.toggleView?.click();
      return;
    case 'open-keyboard':
      openKeyboardDialog();
      return;
    case 'open-language':
      dom.languageSelect?.scrollIntoView({ block: 'center' });
      dom.languageSelect?.focus();
      return;
    case 'export-backup':
      void exportBackup();
      return;
    case 'import-backup':
      openImportDialog();
      return;
    case 'undo':
      await runUndoAction();
      return;
    case 'ghost':
      // Task 035: opens the authentication prompt — never protected content.
      void openGhostPrompt();
      return;
    case 'lock-vault':
      if (isUnlocked()) void lockNow('emergency');
      return;
    case 'security':
      void openSecurityDashboard();
      return;
    default:
      return;
  }
}

function cycleTheme() {
  const list = ['dark', 'light', 'blush', 'obsidian', 'porcelain', 'lavender', 'midnight'];
  const current = document.documentElement.dataset.theme || 'dark';
  const next = list[(list.indexOf(current) + 1) % list.length] || 'dark';
  void setTheme(next);
  showToast(t('palette_theme', { name: next }));
}

/** Shared undo runner for the palette and the Ctrl+Shift+Z shortcut. */
async function runUndoAction() {
  if (!state.undo || state.undo.size === 0) {
    showToast(t('palette_no_undo'), { tone: 'error' });
    return;
  }
  const result = await state.undo.undoLast();
  if (result.ok) {
    refreshBadge();
    await load({ resetLimit: false });
    showToast(t('palette_undone'));
  } else {
    showToast(result.message || t('palette_no_undo'), { tone: 'error' });
  }
}

// ------------------------------------------- internal shortcuts (Task 024)

function isEditableTarget(target) {
  if (!(target instanceof Element)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable === true;
}

async function runShortcutAction(action) {
  switch (action) {
    case 'palette':
      openPalette();
      break;
    case 'search':
      dom.searchInput.focus();
      dom.searchInput.select();
      break;
    case 'newFolder':
      openFolderCreate();
      break;
    case 'multiSave':
      void startMultiSaveFlow(true);
      break;
    case 'saveSession':
      void captureCurrentWindowSession();
      break;
    case 'undo':
      await runUndoAction();
      break;
    case 'switchWorkspace':
      cycleWorkspace();
      break;
    case 'ghost':
      void openGhostPrompt();
      break;
    case 'emergencyLock':
      if (isUnlocked()) void lockNow('emergency');
      break;
    default:
      break;
  }
}

function cycleWorkspace() {
  const ids = ['', ...state.workspaces.map((ws) => ws.id)];
  const index = ids.indexOf(state.workspaceId || '');
  const next = ids[(index + 1) % ids.length];
  activateWorkspace(next);
  const workspace = activeWorkspace();
  showToast(workspace ? t('workspace_active_hint', { n: localeNumber(workspace.tabCount ?? 0) }) : t('workspace_all'));
}

/** Opens the dedicated keyboard shortcuts modal (FIX 001). */
function openKeyboardDialog() {
  renderShortcutList();
  dom.dialogKeyboard.showModal();
  setTimeout(() => dom.dialogKeyboard.querySelector('.kb-combo, .dialog-close')?.focus(), 0);
}

function handleInternalShortcut(event) {
  if (state.kbCapturing) {
    // A capture session owns the keyboard until it resolves or cancels.
    void handleShortcutCapture(event);
    return;
  }
  // While any modal dialog is open, ordinary shortcuts stay inert (Escape
  // and dialog controls only) so background actions cannot fire behind it.
  if (document.querySelector('dialog[open]')) return;
  if (event.defaultPrevented || !state.shortcuts) return;
  if (!event.ctrlKey && !event.altKey) return;
  if (isEditableTarget(event.target)) return; // never intercept typing
  const combo = shortcutFromEvent(event);
  if (!combo) return;
  const action = Object.entries(state.shortcuts).find(([, assigned]) => assigned === combo)?.[0];
  if (!action) return;
  event.preventDefault();
  void runShortcutAction(action);
}

// ------------------------------------------ shortcut settings (Task 024)

function renderShortcutList() {
  const list = dom.kbList;
  if (!list) return;
  const validated = validateShortcutMap(state.shortcuts);
  const conflicted = new Set();
  for (const conflict of validated.conflicts) {
    conflicted.add(conflict.a);
    conflicted.add(conflict.b);
  }
  list.replaceChildren();
  if (dom.kbConflictNote) dom.kbConflictNote.hidden = conflicted.size === 0;

  for (const action of SHORTCUT_ACTIONS) {
    const capturing = state.kbCapturing === action.id;
    const combo = capturing ? t('kb_capture') : validated.shortcuts[action.id] || '-';
    const row = h('div', { class: 'kb-row', role: 'listitem' }, [
      h('span', { class: 'kb-label', text: t(action.labelKey) }),
      h('span', {
        class: 'kb-scope',
        text: t(action.scope === 'global' ? 'kb_scope_global' : 'kb_scope_internal'),
      }),
      conflicted.has(action.id) ? h('span', { class: 'kb-badge', text: t('kb_conflict') }) : null,
      action.scope === 'global'
        ? h('button', {
            class: 'kb-combo is-locked',
            type: 'button',
            'data-kb-global': 'true',
            text: t('kb_browser_link_short'),
            title: t('kb_global_note'),
          })
        : h('button', {
            class: `kb-combo${capturing ? ' is-capturing' : ''}`,
            type: 'button',
            'data-kb-edit': action.id,
            'aria-label': `${t(action.labelKey)}: ${combo}`,
            text: combo,
          }),
    ]);
    list.append(row);
  }
  if (state.kbCaptureError) {
    list.append(h('p', { class: 'form-error', text: state.kbCaptureError, role: 'alert' }));
  }
}

async function saveShortcut(actionId, combo) {
  const next = { ...state.shortcuts, [actionId]: combo };
  const validated = validateShortcutMap(next);
  if (validated.conflicts.length) {
    const other = validated.conflicts.find((c) => c.a === actionId || c.b === actionId);
    const otherId = other ? (other.a === actionId ? other.b : other.a) : '';
    const otherAction = SHORTCUT_ACTIONS.find((a) => a.id === otherId);
    state.kbCaptureError = t('kb_conflict_with', { action: otherAction ? t(otherAction.labelKey) : otherId });
    state.kbCapturing = null;
    renderShortcutList();
    return false;
  }
  try {
    const result = await vault.setShortcuts(next);
    state.shortcuts = result.shortcuts;
    state.kbCapturing = null;
    state.kbCaptureError = null;
    renderShortcutList();
    showToast(t('kb_saved', { combo }));
    return true;
  } catch (error) {
    state.kbCaptureError = errText(error);
    state.kbCapturing = null;
    renderShortcutList();
    return false;
  }
}

function startShortcutCapture(actionId) {
  state.kbCapturing = actionId;
  state.kbCaptureError = null;
  renderShortcutList();
}

function cancelShortcutCapture() {
  state.kbCapturing = null;
  state.kbCaptureError = null;
  renderShortcutList();
}

/** Runs from the document keydown listener while a capture is active. */
async function handleShortcutCapture(event) {
  event.preventDefault();
  event.stopPropagation();
  if (event.key === 'Escape') {
    cancelShortcutCapture();
    return;
  }
  const combo = shortcutFromEvent(event);
  if (!combo) {
    state.kbCaptureError = t('kb_press_valid');
    renderShortcutList();
    return;
  }
  if (isReservedShortcut(combo)) {
    state.kbCaptureError = t('kb_invalid_reserved', { combo });
    renderShortcutList();
    return;
  }
  await saveShortcut(state.kbCapturing, combo);
}

async function resetShortcuts() {
  try {
    const result = await vault.setShortcuts({});
    state.shortcuts = result.shortcuts;
    state.kbCapturing = null;
    state.kbCaptureError = null;
    renderShortcutList();
    showToast(t('kb_reset_done'));
  } catch (error) {
    showToast(errText(error), { tone: 'error' });
  }
}

function openBrowserShortcutSettings() {
  // chrome:// pages cannot be linked to reliably from an extension page;
  // opening a tab is the supported, privileged path.
  try {
    void chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
  } catch {
    showToast(t('kb_browser_blocked'), { tone: 'error' });
  }
}

// ------------------------------------------ local statistics (Task 025)

async function loadStatistics() {
  const [activeView, trashView, tagList, activity] = await Promise.all([
    vault.getLibrary({ view: 'all', limit: 0 }),
    vault.getLibrary({ view: 'trash', limit: 0 }),
    vault.listTags().catch(() => []),
    vault.getActivity().catch(() => ({})),
  ]);
  return computeStats({
    tabs: [...activeView.items, ...trashView.items],
    folders: activeView.folders,
    tags: tagList,
    workspaces: state.workspaces,
    sessions: state.sessions,
    activity,
  });
}

function statCard(value, label) {
  return h('div', { class: 'stat-card' }, [
    h('span', { class: 'stat-value', text: String(value) }),
    h('span', { class: 'stat-label', text: label }),
  ]);
}

function statBar(label, count, total, tone = '') {
  const pct = total > 0 ? Math.round((count / total) * 100) : 0;
  return h('div', { class: 'stat-bar-row' }, [
    h('span', { class: 'stat-bar-label', text: label }),
    h('span', { class: 'stat-bar-track', 'aria-hidden': 'true' }, [
      h('span', { class: `stat-bar-fill${tone ? ` is-${tone}` : ''}`, style: `width:${pct}%` }),
    ]),
    h('span', { class: 'stat-bar-count', text: `${localeNumber(count)} · ${pct}%` }),
  ]);
}

function statSection(title, children) {
  return h('section', { class: 'stat-section' }, [
    h('h2', { class: 'stat-section-title', text: title }),
    ...children,
  ]);
}

function renderStatsView() {
  renderLoading();
  void (async () => {
    let stats;
    try {
      stats = await loadStatistics();
    } catch {
      if (state.view === 'stats') renderFatal(new Error(t('stats_error')));
      return;
    }
    if (state.view !== 'stats') return;

    const wrap = h('div', { class: 'stats-view' });
    const n = localeNumber;

    wrap.append(
      h('div', { class: 'stat-cards' }, [
        statCard(n(stats.totals.tabs), t('stats_pages')),
        statCard(`${n(stats.totals.folders)} (${n(stats.totals.nestedFolders)} ${t('stats_nested_short')})`, t('stats_folders')),
        statCard(n(stats.totals.tags), t('stats_tags')),
        statCard(n(stats.totals.favorites), t('stats_favorites')),
        statCard(n(stats.totals.readLater), t('stats_read_later')),
        statCard(n(stats.totals.workspaces), t('stats_workspaces')),
        statCard(n(stats.totals.sessions), t('stats_sessions')),
        statCard(n(stats.totals.recentSaved), t('stats_recent_7d')),
        statCard(n(stats.totals.trashed), t('stats_trashed')),
        statCard(n(stats.totals.untagged), t('stats_untagged')),
        statCard(n(stats.totals.withNotes), t('stats_with_notes')),
        statCard(`${stats.readingProgress}%`, t('stats_progress')),
      ]),
    );

    // Reading status distribution (glyph + word, never color alone).
    const total = stats.totals.tabs;
    wrap.append(
      statSection(t('stats_reading'), [
        statBar(`○ ${READING_STATUS_LABELS.unread}`, stats.status.unread, total, 'unread'),
        statBar(`◐ ${READING_STATUS_LABELS.in_progress}`, stats.status.in_progress, total, 'progress'),
        statBar(`● ${READING_STATUS_LABELS.completed}`, stats.status.completed, total, 'done'),
      ]),
    );

    wrap.append(
      statSection(
        t('stats_domains'),
        stats.topDomains.length
          ? stats.topDomains.map((entry) => statBar(entry.domain, entry.count, stats.totals.tabs))
          : [h('p', { class: 'stat-empty', text: t('stats_none') })],
      ),
      statSection(
        t('stats_largest_folders'),
        stats.largestFolders.length
          ? stats.largestFolders.map((entry) => statBar(entry.name, entry.count, stats.totals.tabs))
          : [h('p', { class: 'stat-empty', text: t('stats_none') })],
      ),
    );

    // Activity: only data CofreTabs itself recorded — legacy unknowns are
    // shown separately and never presented as zero activity.
    const activityChildren = [
      h('div', { class: 'stat-cards stat-cards-compact' }, [
        statCard(n(stats.activity.openedViaCofretabs), t('stats_opened_total')),
        statCard(n(stats.activity.neverOpened), t('stats_never_opened')),
        statCard(n(stats.activity.unknownHistory), t('stats_unknown_history')),
        statCard(n(stats.activity.sessionsSaved), t('stats_sessions_saved')),
        statCard(n(stats.activity.sessionsRestored), t('stats_sessions_restored')),
        statCard(n(stats.activity.tabsSavedBulk), t('stats_tabs_bulk')),
        statCard(n(stats.activity.bookmarksImported), t('stats_bookmarks')),
      ]),
      h('p', { class: 'stat-hint', text: t('stats_unknown_hint') }),
    ];
    if (stats.activity.mostOpened.length) {
      activityChildren.push(
        h('div', { class: 'stat-most-opened' }, [
          h('span', { class: 'stat-bar-label', text: t('stats_most_opened') }),
          ...stats.activity.mostOpened.map((entry) =>
            h('span', { class: 'multi-badge is-saved', text: `${entry.title.slice(0, 40)} · ${n(entry.openedCount)}` }),
          ),
        ]),
      );
    }
    activityChildren.push(
      h('button', {
        class: 'btn btn-ghost btn-small',
        type: 'button',
        'data-action': 'stats-reset',
        text: t('stats_reset'),
      }),
    );
    wrap.append(statSection(t('stats_activity'), activityChildren));

    dom.content.replaceChildren(wrap);
  })();
}

async function resetActivityCounters() {
  const confirmed = await confirmDialog({
    title: t('stats_reset_confirm_title'),
    message: t('stats_reset_confirm'),
    confirmLabel: t('stats_reset'),
  });
  if (!confirmed) return;
  try {
    await vault.resetActivity();
    showToast(t('stats_reset_done'));
    renderStatsView();
  } catch (error) {
    showToast(errText(error), { tone: 'error' });
  }
}

// ============================================ Private Vault UI (Tasks 029–047)

/** Reads the persisted backup-reminder prefs (Task 045). */
async function readBackupReminder() {
  try {
    const raw = await vault.getMeta('backupReminder');
    const parsed = raw ? JSON.parse(raw) : null;
    const interval = ['weekly', 'biweekly', 'monthly', 'off'].includes(parsed?.interval)
      ? parsed.interval
      : 'monthly';
    return {
      interval,
      lastBackupAt: Number(parsed?.lastBackupAt) || 0,
      lastCompleteAt: Number(parsed?.lastCompleteAt) || 0,
    };
  } catch {
    return { interval: 'monthly', lastBackupAt: 0, lastCompleteAt: 0 };
  }
}

async function writeBackupReminder(patch = {}) {
  const current = await readBackupReminder();
  const next = { ...current, ...patch };
  await vault.setMeta('backupReminder', JSON.stringify(next));
  return next;
}

const BACKUP_INTERVAL_MS = { weekly: 7, biweekly: 14, monthly: 30 };

/** In-app overdue reminder — no background permissions, no notifications. */
async function checkBackupReminder() {
  const pref = await readBackupReminder();
  state.backupReminder = pref;
  const note = dom.backupReminder;
  if (!note) return;
  if (pref.interval === 'off' || !pref.lastBackupAt) {
    note.hidden = true;
    return;
  }
  const ageDays = (Date.now() - pref.lastBackupAt) / 86_400_000;
  const limit = BACKUP_INTERVAL_MS[pref.interval] ?? 30;
  if (ageDays >= limit) {
    note.hidden = false;
    note.textContent = t('backup_overdue', { days: Math.floor(ageDays) });
  } else {
    note.hidden = true;
  }
}

// ------------------------------------------------------- status + rendering

async function refreshVaultStatus() {
  try {
    state.vaultStatus = await getVaultStatus();
  } catch {
    state.vaultStatus = { enabled: false, unlocked: false, prefs: {} };
  }
  renderVaultStatusRow();
}

function renderVaultStatusRow() {
  const row = dom.vaultStatusRow;
  if (!row) return;
  const status = state.vaultStatus;
  row.replaceChildren();
  if (!status || !status.enabled) {
    row.append(
      h('button', {
        class: 'btn btn-primary btn-block',
        type: 'button',
        'data-vault-action': 'setup',
        text: t('vault_setup_btn'),
      }),
    );
    if (dom.vaultHint) dom.vaultHint.textContent = t('vault_hint_off');
  } else if (status.unlocked) {
    row.append(
      h('span', { class: 'vault-badge is-open', text: t('vault_unlocked_badge') }),
      h('button', {
        class: 'btn btn-ghost btn-small',
        type: 'button',
        'data-vault-action': 'lock',
        text: t('vault_lock_btn'),
      }),
    );
    if (dom.vaultHint) dom.vaultHint.textContent = t('vault_hint_open');
  } else {
    row.append(
      h('span', { class: 'vault-badge is-locked', text: t('vault_locked_badge') }),
      h('button', {
        class: 'btn btn-primary btn-small',
        type: 'button',
        'data-vault-action': 'unlock',
        text: t('vault_unlock_btn'),
      }),
    );
    if (dom.vaultHint) dom.vaultHint.textContent = t('vault_hint_locked');
  }
  if (dom.navGhost) dom.navGhost.hidden = !status.unlocked;
  if (dom.btnExportComplete) dom.btnExportComplete.hidden = !status.enabled;
  if (dom.navCountGhost) {
    // Only meaningful while the ghost view has freshly decrypted data.
    dom.navCountGhost.textContent =
      status.unlocked && state.view === 'ghost' ? formatNumber(state.ghostItems.length) : '';
  }
}

/** Runs an action now, or defers it until after authentication (I-AUTH). */
async function requireUnlocked(action) {
  if (isUnlocked()) {
    await action();
    return;
  }
  state.pendingVaultAction = action;
  openVaultUnlockDialog();
}

function openVaultUnlockDialog() {
  hideError(dom.unlockError);
  dom.unlockCountdown.hidden = true;
  clearInterval(state.unlockTimer);
  state.unlockTimer = null;
  // The button is disabled while a submit/countdown runs — always reset it
  // when the dialog (re)opens, or the next unlock attempt would be dead.
  dom.unlockSubmit.disabled = false;
  state.unlockMode = 'password';
  applyUnlockMode();
  dom.unlockPassword.value = '';
  dom.unlockRecovery.value = '';
  dom.dialogVaultUnlock.showModal();
  setTimeout(() => dom.unlockPassword.focus(), 0);
}

function applyUnlockMode() {
  const recovery = state.unlockMode === 'recovery';
  dom.unlockPasswordGroup.hidden = recovery;
  dom.unlockRecoveryGroup.hidden = !recovery;
  dom.unlockToggleMode.textContent = recovery ? t('vault_use_password') : t('vault_use_recovery');
}

async function runPendingVaultAction() {
  const action = state.pendingVaultAction;
  state.pendingVaultAction = null;
  if (action) await action();
}

function startUnlockCountdown(ms) {
  clearInterval(state.unlockTimer);
  let left = Math.ceil(ms / 1000);
  dom.unlockCountdown.hidden = false;
  dom.unlockSubmit.disabled = true;
  const tick = () => {
    if (left <= 0) {
      clearInterval(state.unlockTimer);
      state.unlockTimer = null;
      dom.unlockCountdown.hidden = true;
      dom.unlockSubmit.disabled = false;
      return;
    }
    dom.unlockCountdown.textContent = t('unlock_wait', { s: left });
    left -= 1;
  };
  tick();
  state.unlockTimer = setInterval(tick, 1000);
}

async function onUnlockSubmit(event) {
  event.preventDefault();
  hideError(dom.unlockError);
  dom.unlockSubmit.disabled = true;
  try {
    if (state.unlockMode === 'recovery') {
      await unlockWithRecoveryKey(dom.unlockRecovery.value);
    } else {
      await unlockWithPassword(dom.unlockPassword.value);
    }
    dom.dialogVaultUnlock.close();
    await refreshVaultStatus();
    await load({ resetLimit: state.view === 'ghost' });
    showToast(t('vault_unlocked_toast'));
    await runPendingVaultAction();
  } catch (error) {
    dom.unlockSubmit.disabled = false;
    const retry = Number(error?.retryAfterMs) || 0;
    showError(dom.unlockError, errText(error));
    if (retry > 0) startUnlockCountdown(retry);
  }
}

// ---------------------------------------------------------- setup / password

function passwordScoreLabel(input, target) {
  const { score, labelKey } = passwordStrength(input.value);
  target.textContent = t(labelKey);
  target.classList.toggle('is-good', score >= 3);
  target.classList.toggle('is-weak', score <= 1 && input.value.length > 0);
}

async function onVaultSetupSubmit(event) {
  event.preventDefault();
  hideError(dom.vaultSetupError);
  const password = dom.vaultPassword.value;
  const confirm = dom.vaultPasswordConfirm.value;
  if (password !== confirm) {
    showError(dom.vaultSetupError, t('vault_pw_mismatch'));
    return;
  }
  const check = validatePassword(password);
  if (!check.ok) {
    showError(dom.vaultSetupError, t(check.code === 'PASSWORD_LONG' ? 'PASSWORD_LONG' : 'vault_pw_short'));
    return;
  }
  dom.vaultSetupSubmit.disabled = true;
  try {
    const withRecovery = dom.vaultWithRecovery.checked;
    const { recoveryKey } = await setupPrivateVault({ password, withRecovery });
    dom.vaultPassword.value = '';
    dom.vaultPasswordConfirm.value = '';
    dom.dialogVaultSetup.close();
    await refreshVaultStatus();
    renderAll();
    showToast(t('vault_created_toast'));
    if (recoveryKey) openRecoveryShowDialog(recoveryKey);
  } catch (error) {
    showError(dom.vaultSetupError, errText(error));
    dom.vaultSetupSubmit.disabled = false;
  }
}

async function onPasswordChangeSubmit(event) {
  event.preventDefault();
  hideError(dom.pwChangeError);
  const current = dom.pwCurrent.value;
  const next = dom.pwNew.value;
  if (next !== dom.pwNewConfirm.value) {
    showError(dom.pwChangeError, t('vault_pw_mismatch'));
    return;
  }
  const check = validatePassword(next);
  if (!check.ok) {
    showError(dom.pwChangeError, t('vault_pw_short'));
    return;
  }
  dom.pwChangeSubmit.disabled = true;
  try {
    await changeMasterPassword(current, next);
    dom.pwCurrent.value = '';
    dom.pwNew.value = '';
    dom.pwNewConfirm.value = '';
    dom.dialogVaultPassword.close();
    showToast(t('vault_pw_changed_toast'));
  } catch (error) {
    showError(dom.pwChangeError, errText(error));
  } finally {
    dom.pwChangeSubmit.disabled = false;
  }
}

// ------------------------------------------------------------- recovery key

async function openVaultRecoveryDialog() {
  hideError(dom.recoveryError);
  dom.recoveryShowGroup.hidden = true;
  dom.recoveryManageGroup.hidden = false;
  dom.recoveryAuthField.hidden = true;
  dom.recoveryAuthPassword.value = '';
  const status = await getVaultStatus();
  dom.recoveryState.textContent = status.hasRecovery ? t('recovery_state_yes') : t('recovery_state_no');
  dom.recoveryDisable.hidden = !status.hasRecovery;
  dom.recoveryRegenerate.textContent = status.hasRecovery
    ? t('recovery_regenerate')
    : t('recovery_generate');
  dom.dialogVaultRecovery.showModal();
}

function openRecoveryShowDialog(recoveryKey) {
  state.recoveryDraft = recoveryKey;
  dom.recoveryManageGroup.hidden = true;
  dom.recoveryShowGroup.hidden = false;
  dom.recoveryKeyValue.textContent = recoveryKey;
  dom.dialogVaultRecovery.showModal();
}

async function copyRecoveryKey() {
  const key = state.recoveryDraft || dom.recoveryKeyValue.textContent || '';
  try {
    await navigator.clipboard.writeText(key);
    showToast(t('recovery_copied'));
  } catch {
    showToast(t('recovery_copy_failed'), { tone: 'error' });
  }
}

function saveRecoveryKeyFile() {
  const key = state.recoveryDraft || dom.recoveryKeyValue.textContent || '';
  const blob = new Blob([`CofreTabs recovery key\n${key}\n\nStore this like a password. It can unlock your Private Vault.\n`], {
    type: 'text/plain',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `cofretabs-recovery-key-${fileTimestamp()}.txt`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
  showToast(t('recovery_file_saved'));
}

async function regenerateRecovery() {
  hideError(dom.recoveryError);
  const needsAuth = true; // re-auth: the DEK is non-extractable (I-KEY)
  dom.recoveryAuthField.hidden = !needsAuth;
  const password = dom.recoveryAuthPassword.value;
  if (!password) {
    dom.recoveryAuthField.hidden = false;
    dom.recoveryAuthPassword.focus();
    return;
  }
  try {
    const key = await regenerateRecoveryKey(password);
    dom.recoveryAuthPassword.value = '';
    openRecoveryShowDialog(key);
    showToast(t('recovery_regenerated'));
  } catch (error) {
    showError(dom.recoveryError, errText(error));
  }
}

async function disableRecovery() {
  hideError(dom.recoveryError);
  const confirmed = await confirmDialog({
    title: t('recovery_disable_title'),
    message: t('recovery_disable_confirm'),
    confirmLabel: t('recovery_disable'),
  });
  if (!confirmed) return;
  try {
    await disableRecoveryKey();
    await openVaultRecoveryDialog(); // re-render state (dialog already open → reopen is a no-op-ish)
    showToast(t('recovery_removed'));
  } catch (error) {
    showError(dom.recoveryError, errText(error));
  }
}

// ---------------------------------------------------------- lock / unlock UI

/** Emergency + manual lock (Task 037): invalidate the session, purge private
 *  UI state, return to a safe view. Never closes tabs or deletes records. */
async function lockNow(reason = 'manual') {
  const wasGhostView = state.view === 'ghost';
  lockVault(reason);
  state.ghostItems = [];
  state.ghostFolders = [];
  state.ghostTrashed = [];
  state.ghostFilter = null;
  state.pendingVaultAction = null;
  clearInterval(state.unlockTimer);
  if (wasGhostView) navigate('all');
  await refreshVaultStatus();
  renderAll();
  showToast(reason === 'emergency' ? t('emergency_locked_toast') : t('vault_locked_toast'));
}

/** Auto-lock watchdog (Task 036): timestamp-checked, not timer-trusted. */
function startVaultWatchdog() {
  setInterval(async () => {
    if (!isUnlocked()) return;
    try {
      const result = await checkAutoLock();
      if (result.expired) await lockNow('auto');
    } catch {
      /* never break the page on a lock check */
    }
  }, 5_000);
}

/** Task 035: secret access — prompt only, never unlocks by itself. */
async function openGhostPrompt() {
  const status = state.vaultStatus || (await refreshVaultStatus(), state.vaultStatus);
  if (!status?.enabled) {
    openVaultSetupDialog();
    return;
  }
  if (!status.unlocked) {
    state.pendingVaultAction = async () => navigate('ghost');
    openVaultUnlockDialog();
    return;
  }
  navigate('ghost');
}

function openVaultSetupDialog() {
  hideError(dom.vaultSetupError);
  dom.vaultPassword.value = '';
  dom.vaultPasswordConfirm.value = '';
  dom.vaultStrength.textContent = '';
  dom.vaultAutolock.replaceChildren();
  for (const minutes of AUTO_LOCK_OPTIONS) {
    dom.vaultAutolock.append(
      h('option', {
        value: String(minutes),
        text: minutes === 0 ? t('autolock_close') : t('autolock_minutes', { n: minutes }),
        selected: minutes === DEFAULT_AUTO_LOCK_MINUTES ? true : null,
      }),
    );
  }
  dom.vaultSetupSubmit.disabled = false;
  dom.dialogVaultSetup.showModal();
  setTimeout(() => dom.vaultPassword.focus(), 0);
}

// ------------------------------------------------------------- protect flow

function openProtectDialog(kind, id, label) {
  state.protectCtx = { kind, id };
  hideError(dom.protectError);
  dom.protectTarget.textContent = t('protect_target', { name: label });
  const radio = document.querySelector('input[name="protect-level"][value="locked"]');
  if (radio) radio.checked = true;
  dom.dialogProtect.showModal();
}

async function onProtectSubmit(event) {
  event.preventDefault();
  hideError(dom.protectError);
  const level = document.querySelector('input[name="protect-level"]:checked')?.value || 'locked';
  const ctx = state.protectCtx;
  if (!ctx) return;
  dom.protectSubmit.disabled = true;
  try {
    await requireUnlocked(async () => {
      await runProtect(ctx.kind, ctx.id, level);
      dom.dialogProtect.close();
      await load({ resetLimit: true });
      showToast(t('protected_toast', { level: t(level === 'ghost' ? 'level_ghost' : 'level_locked') }));
    });
  } catch (error) {
    showError(dom.protectError, errText(error));
  } finally {
    dom.protectSubmit.disabled = false;
  }
}

function tabPayloadFrom(row, workspaceIds) {
  return {
    title: row.title || '',
    url: row.url || '',
    hostname: row.hostname || '',
    note: row.note || '',
    tags: Array.isArray(row.tags) ? [...row.tags] : [],
    folderName: row.folderName || '',
    faviconUrl: row.faviconUrl || '',
    readingStatus: row.readingStatus || 'unread',
    readLater: row.readLater === true,
    favorite: row.favorite === true,
    openedCount: typeof row.openedCount === 'number' ? row.openedCount : null,
    lastOpenedAt: typeof row.lastOpenedAt === 'number' ? row.lastOpenedAt : null,
    workspaceIds: workspaceIds || [],
    protectedAt: Date.now(),
  };
}

function folderPayloadFrom(folder) {
  return {
    name: folder.name || '',
    color: folder.color ?? null,
    emoji: folder.emoji ?? null,
    icon: folder.icon ?? null,
    protectedAt: Date.now(),
  };
}

async function workspaceIdsForTab(id) {
  try {
    const workspaces = await vault.listWorkspaces();
    return workspaces.filter((ws) => ws.tabIds?.includes(id)).map((ws) => ws.id);
  } catch {
    return [];
  }
}

/** Encrypt → verify → scrub → commit, in one transaction (I-TRANSACTION). */
async function runProtect(kind, id, level) {
  const gen = await assertSession();
  if (kind === 'tab') {
    const row = await vault.getTab(id);
    if (!row || entryPrivacy(row) !== 'normal') {
      throw new VaultCryptoError('PROTECTED_RECORD', 'That item is already protected.');
    }
    const payload = tabPayloadFrom(row, await workspaceIdsForTab(id));
    const record = await encryptPrivate(id, 'tab', payload);
    await decryptPrivate(id, 'tab', record); // verify the representation before committing
    await vault.applyPrivacyChanges({
      tabs: [{ id, privacy: level, encrypted: record, fields: { ...TAB_SCRUB } }],
    });
  } else {
    const { folders, tabs } = await vault.getFolderTreeRows(id);
    const changes = { folders: [], tabs: [] };
    for (const folder of folders) {
      if (entryPrivacy(folder) !== 'normal') continue;
      const record = await encryptPrivate(folder.id, 'folder', folderPayloadFrom(folder));
      await decryptPrivate(folder.id, 'folder', record);
      changes.folders.push({
        id: folder.id,
        privacy: level,
        encrypted: record,
        fields: { name: '', color: null, emoji: null, icon: null },
      });
    }
    for (const tab of tabs) {
      if (entryPrivacy(tab) !== 'normal') continue;
      const payload = tabPayloadFrom(tab, await workspaceIdsForTab(tab.id));
      const record = await encryptPrivate(tab.id, 'tab', payload);
      await decryptPrivate(tab.id, 'tab', record);
      changes.tabs.push({
        id: tab.id,
        privacy: level,
        encrypted: record,
        fields: { ...TAB_SCRUB },
      });
    }
    if (!changes.folders.length && !changes.tabs.length) {
      throw new VaultCryptoError('PROTECTED_RECORD', 'Nothing to protect here.');
    }
    await vault.applyPrivacyChanges(changes);
  }
  assertGen(gen);
}

/** Authenticated conversion back to normal (Tasks 031/032/034). */
async function removeProtection(kind, id) {
  const gen = await assertSession();
  if (kind === 'tab') {
    const rows = await vault.listProtectedRows('protected');
    const row = rows.tabs.find((r) => r.id === id);
    if (!row) throw new VaultCryptoError('PROTECTED_RECORD', 'That item is not protected.');
    const folderProtected = row.folderId
      ? rows.folders.some((f) => f.id === row.folderId)
      : false;
    if (folderProtected) {
      throw new VaultCryptoError(
        'PROTECTED_RECORD',
        'This page lives in a protected folder — remove protection from the folder instead.',
      );
    }
    const payload = await decryptPrivate(id, 'tab', row.encrypted);
    const workspaceIds = Array.isArray(payload.workspaceIds) ? payload.workspaceIds : [];
    await vault.applyPrivacyChanges({
      tabs: [
        {
          id,
          privacy: 'normal',
          encrypted: null,
          fields: restoreTabFields(payload),
          restoreWorkspaceIds: workspaceIds,
        },
      ],
    });
  } else {
    const { folders, tabs } = await vault.getFolderTreeRows(id);
    const protectedFolders = folders.filter((f) => entryPrivacy(f) !== 'normal');
    const protectedTabs = tabs.filter((t) => entryPrivacy(t) !== 'normal');
    if (!protectedFolders.length && !protectedTabs.length) {
      throw new VaultCryptoError('PROTECTED_RECORD', 'Nothing to restore here.');
    }
    const restoredNames = new Map();
    const changes = { folders: [], tabs: [] };
    for (const folder of protectedFolders) {
      const payload = await decryptPrivate(folder.id, 'folder', folder.encrypted);
      restoredNames.set(folder.id, payload.name || '');
      changes.folders.push({
        id: folder.id,
        privacy: 'normal',
        encrypted: null,
        fields: {
          name: payload.name || '',
          color: payload.color ?? null,
          emoji: payload.emoji ?? null,
          icon: payload.icon ?? null,
        },
      });
    }
    for (const tab of protectedTabs) {
      const payload = await decryptPrivate(tab.id, 'tab', tab.encrypted);
      const parent = tab.folderId ? folders.find((f) => f.id === tab.folderId) : null;
      const folderName = parent ? restoredNames.get(parent.id) ?? parent.name ?? '' : '';
      changes.tabs.push({
        id: tab.id,
        privacy: 'normal',
        encrypted: null,
        fields: { ...restoreTabFields(payload), folderName },
        restoreWorkspaceIds: Array.isArray(payload.workspaceIds) ? payload.workspaceIds : [],
      });
    }
    await vault.applyPrivacyChanges(changes);
  }
  assertGen(gen);
}

function restoreTabFields(payload) {
  return {
    title: payload.title || '',
    url: payload.url || '',
    urlKey: normalizePageUrl(payload.url || '') || '',
    hostname: payload.hostname || '',
    note: payload.note || '',
    tags: Array.isArray(payload.tags) ? payload.tags : [],
    folderName: payload.folderName || '',
    faviconUrl: payload.faviconUrl || '',
    readingStatus: payload.readingStatus || 'unread',
    readLater: payload.readLater === true,
    favorite: payload.favorite === true,
    openedCount: typeof payload.openedCount === 'number' ? payload.openedCount : null,
    lastOpenedAt: typeof payload.lastOpenedAt === 'number' ? payload.lastOpenedAt : null,
  };
}

async function confirmRemoveProtection(kind, id, label) {
  const confirmed = await confirmDialog({
    title: t('unprotect_title'),
    message: t('unprotect_confirm', { name: label }),
    confirmLabel: t('unprotect_btn'),
  });
  if (!confirmed) return;
  try {
    await requireUnlocked(async () => {
      await removeProtection(kind, id);
      await load({ resetLimit: true });
      showToast(t('unprotected_toast'));
    });
  } catch (error) {
    showToast(errText(error), { tone: 'error' });
  }
}

// -------------------------------------------------------- ghost view (033/034)

async function refreshGhostData() {
  state.ghostItems = [];
  state.ghostFolders = [];
  state.ghostTrashed = [];
  if (state.view !== 'ghost' || !isUnlocked()) return;
  const gen = await assertSession();
  const [active, trashed, folders] = await Promise.all([
    vault.getLibrary({ view: 'all', privacy: 'ghost', limit: 0 }),
    vault.getLibrary({ view: 'trash', privacy: 'ghost', limit: 0 }),
    vault.listFolders('ghost'),
  ]);
  const decryptTab = async (row) => {
    if (!row.encrypted) return null;
    const payload = await decryptPrivate(row.id, 'tab', row.encrypted);
    return { ...row, ...payload, privacy: 'ghost' };
  };
  const decryptFolder = async (folder) => {
    if (!folder.encrypted) return { ...folder, privacy: 'ghost' };
    const payload = await decryptPrivate(folder.id, 'folder', folder.encrypted);
    return { ...folder, ...payload, privacy: 'ghost' };
  };
  const items = [];
  for (const row of active.items) {
    const decrypted = await decryptTab(row);
    if (decrypted) items.push(decrypted);
  }
  const trashedItems = [];
  for (const row of trashed.items) {
    const decrypted = await decryptTab(row);
    if (decrypted) trashedItems.push(decrypted);
  }
  const folderList = [];
  for (const folder of folders) folderList.push(await decryptFolder(folder));
  assertGen(gen); // discard everything if a lock happened mid-decrypt
  state.ghostItems = items;
  state.ghostTrashed = trashedItems;
  state.ghostFolders = folderList;
}

function renderGhostView() {
  dom.loadMoreWrap.hidden = true;
  const parts = [];
  parts.push(
    h('div', { class: 'ghost-banner' }, [
      h('div', { class: 'ghost-banner-head' }, [
        h('span', { class: 'ghost-mark', text: t('ghost_banner') }),
        h('span', { class: 'ghost-sub', text: t('ghost_banner_sub') }),
        h('div', { class: 'ghost-banner-actions' }, [
          h('button', {
            class: 'btn btn-ghost btn-small',
            type: 'button',
            'data-action': 'ghost-new-folder',
            text: t('ghost_new_folder'),
          }),
          h('button', {
            class: 'btn btn-danger btn-small',
            type: 'button',
            'data-action': 'emergency-lock',
            text: t('emergency_lock'),
          }),
          h('button', {
            class: 'btn btn-ghost btn-small',
            type: 'button',
            'data-action': 'ghost-exit',
            text: t('ghost_exit'),
          }),
        ]),
      ]),
      h('p', { class: 'ghost-note', text: t('ghost_banner_note') }),
    ]),
  );

  if (!isUnlocked()) {
    parts.push(
      h('div', { class: 'empty empty-inline' }, [
        h('h2', { text: t('ghost_locked_title') }),
        h('p', { text: t('ghost_locked_text') }),
        h('button', {
          class: 'btn btn-primary',
          type: 'button',
          'data-action': 'ghost-unlock',
          text: t('vault_unlock_btn'),
        }),
      ]),
    );
    dom.content.replaceChildren(...parts);
    return;
  }

  if (state.ghostFolders.length) {
    const chips = h('div', { class: 'ghost-folders', role: 'group', 'aria-label': t('ghost_folders') });
    chips.append(
      h('button', {
        class: `ghost-chip${state.ghostFilter ? '' : ' is-active'}`,
        type: 'button',
        'data-action': 'ghost-filter',
        'data-folder-id': '',
        text: t('ghost_all'),
      }),
    );
    for (const folder of state.ghostFolders) {
      chips.append(
        h('button', {
          class: `ghost-chip${state.ghostFilter === folder.id ? ' is-active' : ''}`,
          type: 'button',
          'data-action': 'ghost-filter',
          'data-folder-id': folder.id,
          text: folder.name || t('level_ghost'),
        }),
      );
    }
    parts.push(chips);
  }

  const active = state.ghostItems.filter(
    (entry) => !state.ghostFilter || entry.folderId === state.ghostFilter,
  );
  if (!active.length) {
    parts.push(
      h('div', { class: 'empty empty-inline' }, [
        h('h2', { text: t('ghost_empty_title') }),
        h('p', { text: t('ghost_empty_text') }),
      ]),
    );
  } else {
    parts.push(renderTabCollection(active));
  }

  const trashed = state.ghostTrashed.filter(
    (entry) => !state.ghostFilter || entry.folderId === state.ghostFilter,
  );
  if (trashed.length) {
    parts.push(h('h2', { class: 'ghost-trash-head', text: t('ghost_trash_head') }));
    parts.push(renderTabCollection(trashed));
  }

  dom.content.replaceChildren(...parts);
}

/** Editable-entry resolution: authenticates and decrypts on demand. */
async function resolveEditableEntry(entry) {
  if (!entry || entryPrivacy(entry) === 'normal') return entry;
  if (!isUnlocked()) {
    state.pendingVaultAction = () => openEditDialog(entry);
    openVaultUnlockDialog();
    return null;
  }
  if (entry.url) return entry; // already decrypted (ghost view overlay)
  const rows = await vault.listProtectedRows('protected');
  const row = rows.tabs.find((r) => r.id === entry.id);
  if (!row?.encrypted) return entry;
  const payload = await decryptPrivate(row.id, 'tab', row.encrypted);
  return { ...entry, ...payload, privacy: entryPrivacy(entry) };
}

/** Saves edits to a protected record by re-encrypting (no plaintext write). */
async function saveProtectedEdit(entry, changes) {
  const gen = await assertSession();
  const previousPayload = {
    title: entry.title || '',
    url: entry.url || '',
    hostname: entry.hostname || '',
    note: entry.note || '',
    tags: Array.isArray(entry.tags) ? [...entry.tags] : [],
    folderName: entry.folderName || '',
    faviconUrl: entry.faviconUrl || '',
    readingStatus: entry.readingStatus || 'unread',
    readLater: entry.readLater === true,
    favorite: entry.favorite === true,
    openedCount: entry.openedCount ?? null,
    lastOpenedAt: entry.lastOpenedAt ?? null,
    workspaceIds: Array.isArray(entry.workspaceIds) ? entry.workspaceIds : [],
    protectedAt: entry.protectedAt,
  };
  const nextPayload = {
    ...previousPayload,
    title: changes.title,
    note: changes.note,
    tags: changes.tags,
    readingStatus: changes.readingStatus,
    readLater: changes.readLater,
  };
  const record = await encryptPrivate(entry.id, 'tab', nextPayload);
  await decryptPrivate(entry.id, 'tab', record); // verify before commit
  await vault.applyPrivacyChanges({
    tabs: [{ id: entry.id, privacy: entryPrivacy(entry), encrypted: record }],
  });
  assertGen(gen);
  pushUndo('protected edit', async () => {
    try {
      const gen2 = await assertSession();
      const prevRecord = await encryptPrivate(entry.id, 'tab', previousPayload);
      await vault.applyPrivacyChanges({
        tabs: [{ id: entry.id, privacy: entryPrivacy(entry), encrypted: prevRecord }],
      });
      assertGen(gen2);
      await load({ resetLimit: false });
      return { ok: true };
    } catch (error) {
      return { ok: false, message: errText(error) };
    }
  });
}

// ------------------------------------------------------- security dashboard

async function openSecurityDashboard() {
  hideError(dom.securityError);
  const status = state.vaultStatus || (await refreshVaultStatus(), state.vaultStatus);
  dom.securityState.textContent = !status.enabled
    ? t('security_state_off')
    : status.unlocked
      ? t('security_state_open')
      : t('security_state_locked');

  dom.securityAutolock.replaceChildren();
  for (const minutes of AUTO_LOCK_OPTIONS) {
    dom.securityAutolock.append(
      h('option', {
        value: String(minutes),
        text: minutes === 0 ? t('autolock_close') : t('autolock_minutes', { n: minutes }),
      }),
    );
  }
  dom.securityAutolock.value = String(status.prefs?.autoLockMinutes ?? DEFAULT_AUTO_LOCK_MINUTES);
  dom.securityAutolock.disabled = !status.enabled;
  dom.securityGhostConceal.checked = status.prefs?.ghostConceal === true;
  dom.securityLogoHold.checked = status.prefs?.logoHold !== false;
  dom.securityChangePw.disabled = !status.unlocked;
  dom.securityRecovery.disabled = !status.enabled;
  dom.securityExportComplete.disabled = !status.enabled;
  dom.securityEmergencyLock.disabled = !status.unlocked;

  const pref = await readBackupReminder();
  dom.securityBackupReminder.replaceChildren();
  for (const interval of ['weekly', 'biweekly', 'monthly', 'off']) {
    dom.securityBackupReminder.append(
      h('option', {
        value: interval,
        text: t(`reminder_${interval}`),
        selected: interval === pref.interval ? true : null,
      }),
    );
  }
  dom.securityBackupState.textContent = pref.lastBackupAt
    ? t('reminder_last', {
        when: localeDate(pref.lastBackupAt),
        complete: pref.lastCompleteAt ? t('reminder_complete_yes') : t('reminder_complete_no'),
      })
    : t('reminder_never');

  dom.dialogSecurity.showModal();
}

// ------------------------------------------------------------------ backups

async function exportBackupComplete() {
  dom.btnExportComplete.disabled = true;
  try {
    const backup = await vault.exportBackup(state.version, { includePrivate: true });
    const hasPrivate = Boolean(backup.privateVault);
    const total = backup.counts.tabs;
    if (!total && !hasPrivate) {
      showToast(t('Your vault is empty — nothing to export yet.'), { tone: 'error' });
      return;
    }
    downloadJson(backup, `cofretabs-complete-backup-${fileTimestamp()}.json`);
    await writeBackupReminder({ lastBackupAt: Date.now(), lastCompleteAt: Date.now() });
    await checkBackupReminder();
    showToast(t('export_complete_toast', { n: formatNumber(total) }));
  } catch (error) {
    showToast(error?.message || t('backup_failed'), { tone: 'error' });
  } finally {
    dom.btnExportComplete.disabled = false;
  }
}

function downloadJson(backup, filename) {
  const json = JSON.stringify(backup, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

// ------------------------------------------------------------ import (039)

function sameVaultConfig(a, b) {
  return Boolean(a && b && a.kdf?.salt === b.kdf?.salt && a.wrap?.ct === b.wrap?.ct);
}

async function updateImportPrivateBlock(normalized) {
  state.importHasPrivate = Boolean(normalized.privateVault);
  state.importPrivateConfig = normalized.privateVault?.config ?? null;
  dom.importPrivate.hidden = !state.importHasPrivate;
  if (!state.importHasPrivate) return;
  const storedRaw = await vault.getMeta('privateVault').catch(() => null);
  const stored = storedRaw ? JSON.parse(storedRaw) : null;
  state.importSameVault = sameVaultConfig(stored, state.importPrivateConfig);
  const differs = Boolean(stored) && !state.importSameVault;
  dom.importPrivateReplaceRow.hidden = !differs;
  dom.importPrivatePassword.value = '';
  const skip = document.querySelector('input[name="import-private-policy"][value="skip"]');
  const replace = document.querySelector('input[name="import-private-policy"][value="replace"]');
  if (replace) replace.checked = !differs; // only meaningful when replacing is needed
  if (skip) skip.checked = Boolean(differs);
}

/** Proves the backup's ciphertext decrypts BEFORE anything is written. */
async function verifyPrivateImport(password) {
  const config = state.importPrivateConfig;
  const alreadyProven = isUnlocked() && state.importSameVault;
  if (alreadyProven) return true;
  if (!password) return false;
  await unlockWithPassword(password); // throws BAD_PASSWORD / RATE_LIMITED
  const sample = state.importParsed?.privateVault?.tabs?.[0];
  if (sample?.encrypted) {
    await decryptPrivate(sample.id, 'tab', sample.encrypted); // must decrypt under THIS config
  }
  return true;
}

// --------------------------------------------------------------------- misc


function togglePasswordReveal(button, input) {
  const showing = input.type === 'text';
  input.type = showing ? 'password' : 'text';
  button.textContent = showing ? t('pw_show') : t('pw_hide');
  button.setAttribute('aria-pressed', showing ? 'false' : 'true');
}
