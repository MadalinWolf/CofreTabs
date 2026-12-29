/**
 * CofreTabs in-page slide-over panel.
 *
 * Injected on demand by the service worker via chrome.scripting (activeTab
 * only). The UI lives in a Shadow DOM so page styles cannot leak in
 * and panel styles cannot leak out. All data is rendered with textContent.
 *
 * This file runs as a classic content script and therefore cannot use ES
 * module imports. Message names mirror src/lib/messages.js.
 */
(() => {
  'use strict';

  const HOST_ID = 'cofretabs-panel-host';
  const MSG = {
    PANEL_INIT: 'cofre:panel-init',
    PANEL_PING: 'cofre:panel-ping',
    PANEL_CLOSE: 'cofre:panel-close',
    SAVE_TAB: 'cofre:save-tab',
    PANEL_SNAPSHOT: 'cofre:panel-snapshot',
    SEARCH: 'cofre:search',
    TRASH_TAB: 'cofre:trash-tab',
    TOGGLE_FAVORITE: 'cofre:toggle-favorite',
    OPEN_URL: 'cofre:open-url',
    OPEN_LIBRARY: 'cofre:open-library',
    THEME_CHANGED: 'cofre:theme-changed',
    CLOSE_TAB: 'cofre:close-tab',
  };
  const THEMES = new Set(['dark', 'light', 'blush', 'obsidian', 'porcelain', 'lavender', 'midnight']);
  const SAVE_MIN_ANIMATION_MS = 360;
  // Folder grid: 3 columns x 3 rows visible, advancing one row (3 folders)
  // per navigation click. Must stay in sync with the CSS grid.
  const GRID_VISIBLE = 9;
  const GRID_STEP = 3;
  const FAVORITES_FOLDER_ID = '__favorites__';
  const PLAYFUL_GLYPHS = ['=^.^=', '<-<', ':3', '>_', '~/ ', '=^._.^=', '>w<', '~~>', '^.^', '<3'];

  if (window.__cofreTabsPanel && window.__cofreTabsPanel.open) return;

  const state = {
    open: false,
    busy: false,
    page: null,
    existing: null,
    snapshot: null,
    results: null,
    query: '',
    version: '1.4.0',
    theme: 'dark',
    density: 'comfortable',
    accentVarKeys: [],
    lang: 'en',
    strings: {},
    workspaceId: null,
    host: null,
    shadow: null,
    panel: null,
    els: {},
    previouslyFocused: null,
    searchTimer: 0,
    searchSeq: 0,
    closeTimer: 0,
    messageListener: null,
    outsideListener: null,
    folderOffset: 0,
    folderId: null,
    folderPath: [],
  };

  // ---------------------------------------------------------------- utilities

  /**
   * Panel-side translation (Task 026): the dictionary arrives with the panel
   * data, so this classic content script needs no module imports. Unknown
   * keys fall back to the key/English text — never HTML.
   */
  function tr(key, params) {
    let text = state.strings?.[key];
    if (text === undefined) text = key;
    if (params) {
      for (const [name, value] of Object.entries(params)) {
        text = text.split(`{${name}}`).join(String(value));
      }
    }
    return text;
  }

  function el(tag, props = {}, children = []) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (value === null || value === undefined || value === false) continue;
      if (key === 'class') node.className = value;
      else if (key === 'text') node.textContent = value;
      else if (key === 'dataset') Object.assign(node.dataset, value);
      else node.setAttribute(key, value === true ? '' : String(value));
    }
    for (const child of children) {
      if (child === null || child === undefined) continue;
      node.append(child);
    }
    return node;
  }

  function svgEl(tag, attrs) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
    return node;
  }

  function brandMark() {
    const svg = svgEl('svg', {
      viewBox: '0 0 24 24',
      width: '22',
      height: '22',
      'aria-hidden': 'true',
      focusable: 'false',
      class: 'ct-mark',
    });
    svg.append(
      svgEl('path', {
        d: 'M4 2.75h12.2L20 6.55V21.25H4z',
        fill: 'var(--logo-surface, #101610)',
        stroke: 'var(--logo-accent, #39FF72)',
        'stroke-width': '1.4',
        'stroke-linejoin': 'round',
      }),
      svgEl('path', { d: 'M14.1 2.9v4.2h4.1', fill: 'none', stroke: 'var(--logo-accent-2, #20C85A)', 'stroke-width': '1.2' }),
      svgEl('rect', { x: '6.4', y: '10.4', width: '11.2', height: '8.4', fill: 'none', stroke: 'var(--logo-accent-2, #20C85A)', 'stroke-width': '1' }),
      svgEl('path', { d: 'M8.2 12.7l2.2 1.9-2.2 1.9', fill: 'none', stroke: 'var(--logo-accent, #39FF72)', 'stroke-width': '1.5' }),
      svgEl('path', { d: 'M12.4 16.5h3.5', stroke: 'var(--logo-accent, #39FF72)', 'stroke-width': '1.5' }),
    );
    return svg;
  }

  function reducedMotion() {
    try {
      return Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch {
      return false;
    }
  }

  /** Stable string hash so a folder always renders the same playful glyph. */
  function hashString(value) {
    const text = String(value || '');
    let hash = 0x811c9dc5;
    for (let i = 0; i < text.length; i += 1) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return hash >>> 0;
  }

  // ---------------------------------------------------------------- appearance
  // Accent overrides arrive pre-derived from the service worker (see
  // src/lib/appearance.js). Only whitelisted properties with a safe value
  // shape are ever assigned; user input never reaches CSS as raw text.

  const ACCENT_VAR_KEYS = [
    '--green',
    '--green-2',
    '--btn-primary-bg',
    '--btn-primary-text',
    '--btn-primary-hover-bg',
    '--btn-primary-glow',
    '--logo-accent',
    '--logo-accent-2',
  ];
  const VAR_VALUE_RE = /^(#[0-9a-f]{6}|rgba\(\s*\d{1,3},\s*\d{1,3},\s*\d{1,3},\s*0?\.\d+\s*\))$/i;

  function sanitizePanelVars(vars) {
    if (!vars || typeof vars !== 'object') return null;
    const out = {};
    for (const key of ACCENT_VAR_KEYS) {
      const value = vars[key];
      if (typeof value === 'string' && VAR_VALUE_RE.test(value)) out[key] = value;
    }
    return Object.keys(out).length ? out : null;
  }

  function applyAccentVars(host, vars) {
    if (!host || !host.style || typeof host.style.setProperty !== 'function') return;
    for (const key of state.accentVarKeys) host.style.removeProperty(key);
    state.accentVarKeys = [];
    const clean = sanitizePanelVars(vars);
    if (!clean) return;
    for (const [key, value] of Object.entries(clean)) {
      host.style.setProperty(key, value);
      state.accentVarKeys.push(key);
    }
  }

  function folderGlyph(seed) {
    return PLAYFUL_GLYPHS[hashString(seed) % PLAYFUL_GLYPHS.length];
  }

  function folderIcon(kind) {
    const svg = svgEl('svg', {
      viewBox: '0 0 24 24',
      width: '14',
      height: '14',
      'aria-hidden': 'true',
      focusable: 'false',
      class: `ct-folder-icon ct-folder-icon-${kind}`,
    });
    if (kind === 'favorites') {
      svg.append(
        svgEl('path', {
          d: 'M12 20.4 4.6 13a4.6 4.6 0 0 1 0-6.5 4.7 4.7 0 0 1 6.6 0l.8.8.8-.8a4.7 4.7 0 0 1 6.6 0 4.6 4.6 0 0 1 0 6.5Z',
          fill: 'currentColor',
        }),
      );
    } else {
      svg.append(
        svgEl('path', {
          d: 'M3.5 6.5h5.6l1.7 2h9.7v9.4a1.2 1.2 0 0 1-1.2 1.2H4.7a1.2 1.2 0 0 1-1.2-1.2Z',
          fill: 'none',
          stroke: 'currentColor',
          'stroke-width': '1.6',
          'stroke-linejoin': 'round',
        }),
      );
    }
    return svg;
  }

  /**
   * Clamps the folder grid window: 9 folders visible, advancing one row of 3
   * per step, never past the last valid position (final page may be partial).
   */
  function folderGridOffset(total, offset) {
    const count = Number.isFinite(total) ? Math.max(0, Math.floor(total)) : 0;
    const maxOffset = Math.max(0, Math.ceil((count - GRID_VISIBLE) / GRID_STEP) * GRID_STEP);
    const wanted = Number.isFinite(offset) ? Math.floor(offset) : 0;
    return Math.min(Math.max(0, wanted), maxOffset);
  }

  function delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function send(message) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const finish = (fn, value) => {
        if (settled) return;
        settled = true;
        fn(value);
      };
      try {
        const maybePromise = chrome.runtime.sendMessage(message, (response) => {
          const error = chrome.runtime.lastError;
          if (error) finish(reject, new Error(error.message || 'The extension did not respond.'));
          else finish(resolve, response);
        });
        if (maybePromise && typeof maybePromise.then === 'function') {
          maybePromise.then(
            (value) => finish(resolve, value),
            (error) => finish(reject, error),
          );
        }
      } catch (error) {
        finish(reject, error);
      }
    });
  }

  function prettyUrl(value) {
    const text = String(value || '');
    const stripped = text.replace(/^https?:\/\//i, '').replace(/^www\./i, '');
    return stripped.length > 96 ? `${stripped.slice(0, 95)}\u2026` : stripped;
  }

  function monogram(hostname) {
    const cleaned = String(hostname || '').replace(/^www\./i, '');
    const match = cleaned.match(/[a-z0-9]/i);
    return match ? match[0].toUpperCase() : '>';
  }

  function timeAgo(timestamp) {
    const value = Number(timestamp);
    if (!Number.isFinite(value) || value <= 0) return 'just now';
    const seconds = Math.max(0, Math.round((Date.now() - value) / 1000));
    if (seconds < 45) return 'just now';
    if (seconds < 90) return '1 min ago';
    const minutes = Math.round(seconds / 60);
    if (minutes < 60) return `${minutes} min ago`;
    const hours = Math.round(minutes / 60);
    if (hours < 24) return `${hours} h ago`;
    const days = Math.round(hours / 24);
    if (days < 7) return `${days} d ago`;
    try {
      return new Date(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    } catch {
      return 'saved earlier';
    }
  }

  function announce(message, assertive = false) {
    const node = assertive ? state.els.srAlert : state.els.srStatus;
    if (!node) return;
    node.textContent = '';
    // A tick allows repeated identical announcements to be read again.
    setTimeout(() => {
      node.textContent = message;
    }, 20);
  }

  // ------------------------------------------------------------------- styles

  async function loadStyles() {
    const urls = ['src/styles/panel.css', 'src/styles/themes.css'].map((path) => chrome.runtime.getURL(path));
    try {
      const responses = await Promise.all(urls.map((url) => fetch(url, { cache: 'no-store' })));
      if (responses.some((response) => !response.ok)) throw new Error('A local panel stylesheet was unavailable.');
      const stylesheets = await Promise.all(responses.map((response) => response.text()));
      return { css: stylesheets.join('\n'), links: [] };
    } catch {
      // Fall back to stylesheet links; still works in most browsers.
      return { css: '', links: urls };
    }
  }

  // --------------------------------------------------------------------- view

  function build(data, styles) {
    state.page = data.page;
    state.existing = data.existing;
    state.snapshot = data.snapshot;
    state.version = data.version || '1.0.0';
    state.theme = THEMES.has(data.theme) ? data.theme : 'dark';
    state.density = data.density === 'compact' ? 'compact' : 'comfortable';
    state.accentVars = sanitizePanelVars(data.vars);
    // Task 026: resolved language + dictionary arrive with the panel data.
    state.lang = data.lang === 'es' ? 'es' : 'en';
    state.strings = data.strings && typeof data.strings === 'object' ? data.strings : {};
    state.workspaceId = null;
    state.folderId = null;
    state.folderOffset = 0;
    state.previouslyFocused = document.activeElement;

    const host = document.createElement('div');
    host.id = HOST_ID;
    host.setAttribute('data-cofretabs-panel', '');
    const shadow = host.attachShadow({ mode: 'open' });

    if (styles.css) shadow.append(el('style', { text: styles.css }));
    for (const url of styles.links || []) shadow.append(el('link', { rel: 'stylesheet', href: url }));

    const closeBtn = el('button', {
      class: 'ct-close',
      type: 'button',
      'aria-label': tr('Close CofreTabs panel'),
      title: tr('Close (Esc)'),
    }, [document.createTextNode('\u00d7')]);

    const brandTitle = el('span', { class: 'ct-title', id: 'ct-panel-title', text: tr('COFRETABS') });
    const versionChip = el('span', { class: 'ct-version', text: `v${state.version}` });

    const header = el('header', { class: 'ct-header' }, [
      el('div', { class: 'ct-brand' }, [brandMark(), brandTitle, versionChip]),
      closeBtn,
    ]);

    const faviconWrap = el('div', { class: 'ct-favicon', 'aria-hidden': 'true' });
    const pageTitle = el('div', { class: 'ct-page-title' });
    const pageUrl = el('div', { class: 'ct-page-url' });
    const pageCard = el('div', { class: 'ct-page-card' }, [
      faviconWrap,
      el('div', { class: 'ct-page-text' }, [pageTitle, pageUrl]),
    ]);

    const saveBtn = el('button', { class: 'ct-save-btn', type: 'button', id: 'ct-save-btn' });
    const saveCloseBtn = el('button', {
      class: 'ct-save-btn ct-save-close-btn',
      type: 'button',
      id: 'ct-save-close-btn',
    });
    const terminal = el('div', {
      class: 'ct-terminal',
      id: 'ct-terminal',
      role: 'status',
      'aria-live': 'polite',
      'aria-relevant': 'additions text',
    });

    const existingBanner = el('div', { class: 'ct-existing', hidden: true });

    const saveSection = el('section', { class: 'ct-section ct-save-section', 'aria-labelledby': 'ct-save-heading' }, [
      el('h2', { class: 'ct-label', id: 'ct-save-heading', text: tr('Save') }),
      saveBtn,
      saveCloseBtn,
      terminal,
      existingBanner,
    ]);

    const pageSection = el(
      'section',
      { class: 'ct-section ct-page-section', 'aria-labelledby': 'ct-page-heading' },
      [el('h2', { class: 'ct-label', id: 'ct-page-heading', text: tr('Detected page') }), pageCard],
    );

    const vaultCount = el('span', { class: 'ct-count', text: tr('0') });
    const vaultHead = el('div', { class: 'ct-vault-head' }, [
      el('h2', { class: 'ct-label', text: tr('Vault') }),
      el('span', { class: 'ct-vault-meta' }, [vaultCount, document.createTextNode(' TABS')]),
      el('button', { class: 'ct-link', type: 'button', 'data-action': 'multi-save' }, [
        document.createTextNode(tr('multi_open') + ' \u2192'),
      ]),
      el('button', { class: 'ct-link', type: 'button', 'data-action': 'open-library' }, [
        document.createTextNode('OPEN LIBRARY \u2192'),
      ]),
    ]);

    const searchInput = el('input', {
      class: 'ct-search-input',
      type: 'search',
      placeholder: tr('search title, url, folder...'),
      'aria-label': tr('Search your vault'),
      autocomplete: 'off',
      spellcheck: 'false',
    });
    const folderGrid = el('div', { class: 'ct-folders', role: 'group', 'aria-label': tr('Vault folders') });
    const pinnedRow = el('div', { class: 'ct-pinned', role: 'group', 'aria-label': tr('Pinned folders'), hidden: true });
    const workspaceRow = el('div', { class: 'ct-workspaces', role: 'group', 'aria-label': tr('Workspaces'), hidden: true });
    const pathBar = el('div', { class: 'ct-path', hidden: true });
    const results = el('div', { class: 'ct-results' });

    const vaultSection = el('section', { class: 'ct-section ct-vault-section', 'aria-labelledby': 'ct-vault-heading' }, [
      vaultHead,
      el('div', { class: 'ct-search' }, [el('span', { class: 'ct-search-prompt', 'aria-hidden': 'true', text: tr('>') }), searchInput]),
      workspaceRow,
      pinnedRow,
      pathBar,
      folderGrid,
      results,
    ]);
    vaultHead.querySelector('.ct-label').id = 'ct-vault-heading';

    const body = el('div', { class: 'ct-body' }, [pageSection, saveSection, vaultSection]);
    const footer = el('footer', { class: 'ct-footer' }, [
      el('span', { text: tr('LOCAL ONLY \u00b7 NO CLOUD') }),
      el('span', { text: `v${state.version}` }),
    ]);

    const srStatus = el('p', { class: 'ct-sr-only', role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' });
    const srAlert = el('p', { class: 'ct-sr-only', role: 'alert', 'aria-live': 'assertive', 'aria-atomic': 'true' });

    const panel = el(
      'aside',
      {
        class: 'ct-panel',
        role: 'dialog',
        'aria-modal': 'false',
        'aria-labelledby': 'ct-panel-title',
        'aria-describedby': 'ct-panel-desc',
        'data-theme': state.theme,
        'data-density': state.density,
      },
      [header, body, footer, srStatus, srAlert],
    );

    const description = el('p', {
      id: 'ct-panel-desc',
      class: 'ct-sr-only',
      text: tr('CofreTabs panel. Review the detected page and choose Save This Tab to store it in your local vault. Press Escape to close.'),
    });
    panel.insertBefore(description, body);

    shadow.append(panel);
    document.documentElement.append(host);
    // Accent vars must live on the panel element itself: the theme token blocks
    // re-declare the same properties there and would shadow host inheritance.
    applyAccentVars(panel, state.accentVars);

    state.host = host;
    state.shadow = shadow;
    state.panel = panel;
    state.els = {
      closeBtn,
      saveBtn,
      saveCloseBtn,
      terminal,
      existingBanner,
      pageTitle,
      pageUrl,
      faviconWrap,
      vaultCount,
      searchInput,
      folderGrid,
      pinnedRow,
      workspaceRow,
      pathBar,
      results,
      srStatus,
      srAlert,
      saveSection,
    };

    renderPage();
    renderSaveState();
    renderVault();
    addTerminalLine(tr('> local vault online. nothing leaves this device.'), 'muted');

    closeBtn.addEventListener('click', () => closePanel());
    saveBtn.addEventListener('click', () => void handleSaveClick(false));
    saveCloseBtn.addEventListener('click', () => {
      // Same button, two meanings: close-without-saving when the page is
      // already stored, save-and-close otherwise (Task 017).
      if (state.existing) void handleCloseTabClick();
      else void handleSaveClick(true);
    });
    panel.addEventListener('click', handlePanelClick);
    searchInput.addEventListener('input', handleSearchInput);
    shadow.addEventListener('keydown', handleKeydown);
    attachOutsideClick();

    try {
      const listener = (message, _sender, sendResponse) => {
        if (!message || typeof message.type !== 'string') return false;
        if (message.type === MSG.PANEL_PING) {
          sendResponse({ open: Boolean(state.open) });
          return false;
        }
        if (message.type === MSG.PANEL_CLOSE) {
          closePanel();
          sendResponse({ closed: true });
          return false;
        }
        if (message.type === MSG.THEME_CHANGED) {
          if (THEMES.has(message.theme)) {
            state.theme = message.theme;
            state.panel?.setAttribute('data-theme', state.theme);
          }
          if (message.density === 'compact' || message.density === 'comfortable') {
            state.density = message.density;
            state.panel?.setAttribute('data-density', state.density);
          }
          state.accentVars = sanitizePanelVars(message.vars);
          applyAccentVars(state.panel, state.accentVars);
          // Re-read the snapshot so folder colors re-derive for the new theme.
          send({
            type: MSG.PANEL_SNAPSHOT,
            payload: snapshotPayload(),
          })
            .then((response) => {
              if (response && response.ok && response.data) {
                state.snapshot = response.data;
                renderVault();
              }
            })
            .catch(() => {});
          sendResponse({ theme: state.theme });
          return false;
        }
        return false;
      };
      state.messageListener = listener;
      chrome.runtime.onMessage.addListener(listener);
    } catch {
      // Non-fatal: toolbar toggling just falls back to injecting again.
    }

    state.open = true;
    window.__cofreTabsPanel = {
      open: true,
      close: () => closePanel(),
    };

    const focusTarget = state.existing ? closeBtn : saveBtn;
    const raf = window.requestAnimationFrame || ((fn) => setTimeout(fn, 0));
    raf(() => {
      try {
        focusTarget.focus({ preventScroll: true });
      } catch {
        focusTarget.focus();
      }
    });
  }

  function renderPage() {
    const { pageTitle, pageUrl, faviconWrap } = state.els;
    const page = state.page || {};
    const title = String(page.title || '').trim();
    const hostname = String(page.hostname || '').replace(/^www\./i, '');

    pageTitle.textContent = title || hostname || 'Untitled page';
    pageTitle.title = pageTitle.textContent;
    pageUrl.textContent = prettyUrl(page.url);
    pageUrl.title = String(page.url || '');

    faviconWrap.replaceChildren();
    const favicon = typeof page.faviconUrl === 'string' && page.faviconUrl.startsWith('data:image/') ? page.faviconUrl : '';
    if (favicon) {
      const img = el('img', { src: favicon, alt: '', width: '18', height: '18' });
      img.addEventListener('error', () => {
        faviconWrap.replaceChildren(el('span', { class: 'ct-monogram', text: monogram(hostname || page.url) }));
      });
      faviconWrap.append(img);
    } else {
      faviconWrap.append(el('span', { class: 'ct-monogram', text: monogram(hostname || page.url) }));
    }
  }

  function renderSaveState() {
    const { saveBtn, saveCloseBtn, existingBanner, saveSection } = state.els;
    if (!saveBtn) return;

    saveBtn.replaceChildren();
    existingBanner.replaceChildren();
    saveBtn.classList.toggle('is-busy', state.busy);
    saveBtn.classList.toggle('is-saved', Boolean(state.existing) && !state.busy);
    saveSection.setAttribute('aria-busy', state.busy ? 'true' : 'false');

    const prompt = el('span', { class: 'ct-prompt', 'aria-hidden': 'true', text: tr('>') });
    const label = el('span', { class: 'ct-save-label' });
    const cursor = el('span', { class: 'ct-save-cursor', 'aria-hidden': 'true', text: tr('_') });

    const renderSecondary = () => {
      if (!saveCloseBtn) return;
      saveCloseBtn.replaceChildren();
      saveCloseBtn.classList.toggle('is-busy', state.busy);
      if (state.busy) {
        saveCloseBtn.disabled = true;
        saveCloseBtn.setAttribute('aria-label', tr('saving_aria'));
        saveCloseBtn.append(
          el('span', { class: 'ct-prompt', 'aria-hidden': 'true', text: tr('>') }),
          el('span', { class: 'ct-save-label', text: tr('saving') }),
          el('span', { class: 'ct-save-cursor', 'aria-hidden': 'true', text: tr('_') }),
        );
        return;
      }
      saveCloseBtn.disabled = false;
      if (state.existing) {
        // The page is already stored: the secondary action becomes the
        // explicit "close without saving another copy" option (Task 017).
        saveCloseBtn.append(
          el('span', { class: 'ct-prompt', 'aria-hidden': 'true', text: tr('>') }),
          el('span', { class: 'ct-save-label', text: tr('close_tab') }),
        );
        saveCloseBtn.setAttribute('aria-label', tr('close_tab_aria'));
        saveCloseBtn.title = tr('close_tab_hint');
      } else {
        saveCloseBtn.append(
          el('span', { class: 'ct-prompt', 'aria-hidden': 'true', text: tr('>') }),
          el('span', { class: 'ct-save-label', text: tr('save_close') }),
        );
        saveCloseBtn.setAttribute('aria-label', tr('save_close_aria'));
        saveCloseBtn.title = tr('save_close_hint');
      }
    };

    if (state.busy) {
      label.textContent = 'SAVING...';
      saveBtn.disabled = true;
      saveBtn.setAttribute('aria-label', tr('saving_aria'));
      saveBtn.append(prompt, label, cursor);
      renderSecondary();
      return;
    }

    if (state.existing) {
      label.textContent = tr('saved_label');
      const tick = el('span', { class: 'ct-tick', 'aria-hidden': 'true', text: tr('\u2713') });
      saveBtn.disabled = true;
      saveBtn.setAttribute('aria-label', tr('already_saved_aria'));
      saveBtn.append(prompt, label, tick);

      existingBanner.hidden = false;
      const meta = el('div', { class: 'ct-existing-meta' }, [
        document.createTextNode(tr('filed_under') + ' '),
        el('strong', { text: state.existing.folderName || 'Unsorted' }),
        document.createTextNode(` \u00b7 ${timeAgo(state.existing.createdAt)}`),
      ]);
      existingBanner.append(
        el('div', { class: 'ct-existing-title', text: tr('already_in_vault') }),
        meta,
        el('button', { class: 'ct-link', type: 'button', 'data-action': 'open-library-current' }, [
          document.createTextNode(tr('open_in_library') + ' \u2192'),
        ]),
      );
      renderSecondary();
      return;
    }

    label.textContent = tr('save_this_tab');
    saveBtn.disabled = false;
    saveBtn.setAttribute('aria-label', tr('save_aria'));
    saveBtn.append(prompt, label, cursor);
    existingBanner.hidden = true;
    existingBanner.replaceChildren();
    renderSecondary();
  }

  function renderVault() {
    const { vaultCount, results } = state.els;
    if (!vaultCount) return;

    const snapshot = state.snapshot || { stats: { active: 0, folders: 0, trashed: 0 }, folders: [], recent: [] };
    vaultCount.textContent = String(snapshot.stats?.active ?? 0);

    renderPinned();
    renderWorkspaces();
    renderPathBar();
    renderFolderGrid();
    const folders = Array.isArray(snapshot.folders) ? snapshot.folders : [];

    if (state.query) {
      renderResults(state.results || []);
      return;
    }

    // Drill-down view: this folder's own pages (subfolders live in the grid).
    if (snapshot.folderMode) {
      const items = Array.isArray(snapshot.recent) ? snapshot.recent : [];
      if (!items.length && !folders.length) {
        results.replaceChildren(
          el('div', { class: 'ct-empty' }, [
            el('div', { class: 'ct-empty-title', text: tr('[ FOLDER EMPTY ]') }),
            el('p', { text: tr('Nothing saved in this folder yet. Save a page while you are here, or pick a subfolder above.') }),
          ]),
        );
      } else if (!items.length) {
        results.replaceChildren(el('div', { class: 'ct-hint', text: tr('no saved pages in this folder yet.') }));
      } else {
        renderItems(items);
      }
      return;
    }

    if ((snapshot.stats?.active ?? 0) === 0 && !folders.length) {
      results.replaceChildren(
        el('div', { class: 'ct-empty' }, [
          el('div', { class: 'ct-empty-title', text: tr('[ VAULT EMPTY ]') }),
          el('p', { text: tr('Click SAVE THIS TAB to start your local collection.') }),
        ]),
      );
    } else {
      renderItems(snapshot.recent || []);
    }
  }

  /** Compact pinned-folder chips (Task011): references, quick drill-down. */
  function renderPinned() {
    const { pinnedRow } = state.els;
    if (!pinnedRow) return;
    const pinned = Array.isArray(state.snapshot?.pinnedFolders) ? state.snapshot.pinnedFolders : [];
    pinnedRow.replaceChildren();
    pinnedRow.hidden = pinned.length === 0;
    if (!pinned.length) return;
    pinnedRow.append(el('span', { class: 'ct-pinned-label', 'aria-hidden': 'true', text: tr('PIN') }));
    for (const folder of pinned) {
      const chip = el(
        'button',
        {
          class: 'ct-pin-chip',
          type: 'button',
          'data-action': 'enter-folder',
          'data-folder-id': folder.id,
          title: `Open ${String(folder.name || 'folder')} (${Number(folder.count) || 0} tabs)`,
          'aria-label': `Open pinned folder ${folder.name}, ${Number(folder.count) || 0} tabs`,
        },
        [
          el('span', { class: 'ct-pin-chip-name', text: String(folder.name || 'Folder') }),
          el('span', { class: 'ct-pin-chip-count', text: String(Number(folder.count) || 0) }),
        ],
      );
      if (typeof folder.color === 'string' && /^#[0-9a-f]{6}$/i.test(folder.color)) {
        chip.style.setProperty('--folder-accent', folder.color);
      }
      pinnedRow.append(chip);
    }
  }

  /** Breadcrumb path + up control while drilled into a folder (Task007). */
  function renderPathBar() {
    const { pathBar } = state.els;
    if (!pathBar) return;
    const snapshot = state.snapshot || {};
    if (!snapshot.folderMode || !state.folderId) {
      pathBar.replaceChildren();
      pathBar.hidden = true;
      return;
    }
    const path = Array.isArray(snapshot.path) ? snapshot.path : [];
    const nodes = [
      el('button', {
        class: 'ct-path-up',
        type: 'button',
        'data-action': 'folder-up',
        'aria-label': tr('Back to all folders'),
        title: tr('Back to all folders'),
        text: tr('\u2191'),
      }),
    ];
    path.forEach((crumb, index) => {
      if (index) nodes.push(el('span', { class: 'ct-path-sep', 'aria-hidden': 'true', text: tr('\u203a') }));
      nodes.push(
        index === path.length - 1
          ? el('span', { class: 'ct-path-current', 'aria-current': 'page', text: String(crumb.name || '') })
          : el('button', {
              class: 'ct-path-crumb',
              type: 'button',
              'data-action': 'folder-crumb',
              'data-folder-id': crumb.id,
              text: String(crumb.name || ''),
            }),
      );
    });
    nodes.push(
      el('button', {
        class: 'ct-link ct-path-lib',
        type: 'button',
        'data-action': 'open-folder-library',
        'data-folder-id': state.folderId,
        text: tr('LIBRARY \u2192'),
      }),
    );
    pathBar.replaceChildren(...nodes);
    pathBar.hidden = false;
  }

  /** Workspace chips (Task019): quick scope switching inside the panel. */
  function renderWorkspaces() {
    const { workspaceRow } = state.els;
    if (!workspaceRow) return;
    const list = Array.isArray(state.snapshot?.workspaces) ? state.snapshot.workspaces : [];
    workspaceRow.replaceChildren();
    workspaceRow.hidden = list.length === 0;
    if (!list.length) return;

    const chip = (id, label, active, accent) => {
      const node = el(
        'button',
        {
          class: 'ct-ws-chip',
          type: 'button',
          'data-action': 'workspace-chip',
          'data-ws-id': id,
          'aria-pressed': active ? 'true' : 'false',
          title: label,
          'aria-label': `Workspace ${label}`,
        },
        [
          accent
            ? el('span', { class: 'ct-ws-dot', 'aria-hidden': 'true' })
            : el('span', { class: 'ct-ws-dot ct-ws-dot-all', 'aria-hidden': 'true' }),
          el('span', { class: 'ct-ws-name', text: label }),
        ],
      );
      if (accent) node.style.setProperty('--ws-accent', accent);
      return node;
    };

    workspaceRow.append(chip('', tr('ws_all'), !state.workspaceId, null));
    for (const ws of list) {
      const glyph = typeof ws.emoji === 'string' && ws.emoji ? ws.emoji : null;
      const node = chip(ws.id, glyph ? `${glyph} ${ws.name}` : ws.name, state.workspaceId === ws.id, ws.color || null);
      workspaceRow.append(node);
    }
  }

  /** Snapshot request payload for the current folder + workspace scope. */
  function snapshotPayload() {
    const payload = {};
    if (state.folderId) payload.folderId = state.folderId;
    if (state.workspaceId) payload.workspaceId = state.workspaceId;
    return Object.keys(payload).length ? payload : undefined;
  }

  /** Requests a snapshot for `folderId` (null = root) and re-renders. */
  async function drillTo(folderId) {
    state.folderId = folderId || null;
    state.folderOffset = 0;
    state.query = '';
    state.results = null;
    const { searchInput } = state.els;
    if (searchInput) searchInput.value = '';
    try {
      const response = await send({
        type: MSG.PANEL_SNAPSHOT,
        payload: snapshotPayload(),
      });
      if (response?.ok && response.data) {
        state.snapshot = response.data;
      } else if (folderId) {
        state.folderId = null; // folder vanished; fall back to the root view
      }
    } catch {
      if (folderId) state.folderId = null;
    }
    renderVault();
  }

  /**
   * Compact 3x3 folder grid. At most 9 folders are visible; the down control
   * advances one row of 3 folders at a time, the up control steps back. The
   * window is clamped so navigation can never pass the final folders and the
   * layout stays 3x3 even when the last page is partial.
   */
  function renderFolderGrid() {
    const { folderGrid } = state.els;
    if (!folderGrid) return;
    folderGrid.replaceChildren();

    const snapshot = state.snapshot || {};
    const folders = Array.isArray(snapshot.folders) ? snapshot.folders : [];
    if (!folders.length) {
      folderGrid.append(
        el('span', {
          class: 'ct-hint',
          text: snapshot.folderMode
            ? 'no subfolders here.'
            : 'no folders yet \u2014 save your first page.',
        }),
      );
      return;
    }

    const total = folders.length;
    state.folderOffset = folderGridOffset(total, state.folderOffset);
    const offset = state.folderOffset;
    const visible = folders.slice(offset, offset + GRID_VISIBLE);

    const grid = el('div', { class: 'ct-folder-grid' });
    for (let index = 0; index < GRID_VISIBLE; index += 1) {
      const folder = visible[index];
      if (!folder) {
        grid.append(el('span', { class: 'ct-folder-tile ct-folder-tile-empty', 'aria-hidden': 'true' }));
        continue;
      }
      grid.append(folderTile(folder));
    }
    folderGrid.append(grid);

    const maxOffset = folderGridOffset(total, Number.MAX_SAFE_INTEGER);
    if (maxOffset > 0) {
      const nav = el('div', { class: 'ct-folder-nav' }, [
        offset > 0
          ? el('button', {
              class: 'ct-folder-nav-btn',
              type: 'button',
              'data-action': 'folders-up',
              'aria-label': tr('Show previous folders'),
              title: tr('Previous folders'),
              text: tr('\u25b4'),
            })
          : el('span', { class: 'ct-folder-nav-gap', 'aria-hidden': 'true' }),
        el('span', {
          class: 'ct-folder-position',
          'aria-live': 'polite',
          text: `${offset + 1}\u2013${Math.min(offset + GRID_VISIBLE, total)} / ${total}`,
        }),
        offset < maxOffset
          ? el('button', {
              class: 'ct-folder-nav-btn',
              type: 'button',
              'data-action': 'folders-down',
              'aria-label': tr('Show more folders'),
              title: tr('More folders'),
              text: tr('\u25be'),
            })
          : el('span', { class: 'ct-folder-nav-gap', 'aria-hidden': 'true' }),
      ]);
      folderGrid.append(nav);
    }
  }

  function folderTile(folder) {
    const name = String(folder.name || 'Folder');
    const kind = folder.type === 'favorites' ? 'favorites' : folder.type === 'custom' ? 'custom' : 'site';
    const count = Number(folder.count) || 0;

    const iconHost = el('span', { class: 'ct-folder-tile-icon', 'aria-hidden': 'true' });
    const emoji = typeof folder.emoji === 'string' ? folder.emoji.replace(/[<>]/g, '').slice(0, 8) : '';
    if (emoji) {
      iconHost.append(el('span', { class: 'ct-folder-glyph ct-folder-emoji', text: emoji }));
    } else if (kind === 'custom') {
      iconHost.append(el('span', { class: 'ct-folder-glyph', text: folderGlyph(folder.id || name) }));
    } else {
      iconHost.append(folderIcon(kind));
    }

    const tile = el(
      'button',
      {
        class: 'ct-folder-tile',
        type: 'button',
        'data-action': 'enter-folder',
        'data-folder-id': folder.id,
        title: `Open ${name} in the panel`,
        'aria-label': `Open folder ${name}, ${count} ${count === 1 ? 'tab' : 'tabs'}`,
      },
      [
        iconHost,
        el('span', { class: 'ct-folder-tile-name', text: name }),
        el('span', { class: 'ct-folder-tile-count', text: `${count}` }),
      ],
    );
    if (typeof folder.color === 'string' && /^#[0-9a-f]{6}$/i.test(folder.color)) {
      tile.style.setProperty('--folder-accent', folder.color);
    }
    return tile;
  }

  function renderResults(items) {
    const { results } = state.els;
    results.replaceChildren();
    if (!state.query) {
      renderItems(state.snapshot?.recent || []);
      return;
    }
    if (!items.length) {
      results.append(
        el('div', { class: 'ct-empty' }, [
          el('div', { class: 'ct-empty-title', text: tr('[ NO MATCHES ]') }),
          el('p', { text: tr('Nothing in your vault matches that search.') }),
        ]),
      );
      return;
    }
    renderItems(items, true);
  }

  function renderItems(items, showFolder = false) {
    const { results } = state.els;
    results.replaceChildren();
    if (!Array.isArray(items) || !items.length) {
      if (state.query) return;
      results.append(el('div', { class: 'ct-hint ct-empty-recent', text: tr('recent saves will appear here.') }));
      return;
    }

    for (const item of items) {
      const title = String(item.title || 'Untitled page');
      const metaChildren = [
        el('span', { text: showFolder ? item.folderName || 'Unsorted' : timeAgo(item.createdAt) }),
        document.createTextNode(' \u00b7 '),
        el('span', { text: prettyUrl(item.url) }),
      ];
      // Reading status + Read Later markers (Task013) — never color-only.
      if (item.readingStatus === 'in_progress' || item.readingStatus === 'completed') {
        const reading = item.readingStatus === 'completed';
        metaChildren.push(
          document.createTextNode(' \u00b7 '),
          el('span', {
            class: `ct-status ct-status-${item.readingStatus}`,
            text: reading ? '\u25cf READ' : '\u25d0 READING',
          }),
        );
      }
      if (item.readLater === true) {
        metaChildren.push(document.createTextNode(' \u00b7 '), el('span', { class: 'ct-later', text: tr('LATER') }));
      }
      const main = el('button', {
        class: 'ct-item-main',
        type: 'button',
        'data-action': 'open-item',
        'data-url': item.url,
        title: `${title}\n${item.url}`,
      }, [
        el('span', { class: 'ct-item-title', text: title }),
        el('span', { class: 'ct-item-meta' }, metaChildren),
      ]);

      const isFavorite = item.favorite === true;
      const heart = el('button', {
        class: `ct-item-fav${isFavorite ? ' is-active' : ''}`,
        type: 'button',
        'data-action': 'toggle-favorite',
        'data-id': item.id,
        'aria-pressed': isFavorite ? 'true' : 'false',
        'aria-label': isFavorite ? `Remove ${title} from favorites` : `Add ${title} to favorites`,
        title: isFavorite ? 'Remove from favorites' : 'Add to favorites',
        text: isFavorite ? '\u2665' : '\u2661',
      });

      const trash = el('button', {
        class: 'ct-item-del',
        type: 'button',
        'data-action': 'trash-item',
        'data-id': item.id,
        title: tr('Move to trash'),
        'aria-label': `Move ${title} to trash`,
        text: tr('DEL'),
      });

      results.append(el('div', { class: 'ct-item' }, [main, heart, trash]));
    }
  }

  // -------------------------------------------------------------------- save

  function addTerminalLine(text, kind = '') {
    const { terminal } = state.els;
    if (!terminal) return null;
    const line = el('div', { class: `ct-line${kind ? ` ct-line-${kind}` : ''}`, text });
    terminal.append(line);
    while (terminal.childElementCount > 5) terminal.firstElementChild.remove();
    terminal.scrollTop = terminal.scrollHeight;
    return line;
  }

  function clearTerminal() {
    state.els.terminal?.replaceChildren();
  }

  async function handleSaveClick(closeAfter = false) {
    if (state.busy || state.existing || !state.page) return;
    const started = Date.now();
    state.busy = true;
    renderSaveState();
    clearTerminal();
    addTerminalLine(tr('> INITIALIZING STORAGE...'));
    const writingLine = addTerminalLine(tr('[ WRITING TO DISK... ]'), 'write');
    announce(closeAfter ? 'Saving and closing this tab.' : 'Saving tab to your local vault.');

    let response;
    try {
      response = await send({
        type: MSG.SAVE_TAB,
        payload: {
          url: state.page.url,
          title: state.page.title,
          faviconUrl: state.page.faviconUrl,
          // Task 017: the service worker closes this tab only after the
          // write is acknowledged, and only if the page did not navigate.
          closeAfter: closeAfter === true,
        },
      });
    } catch {
      finishFailure('The extension did not respond. Nothing was saved.');
      return;
    }

    if (!response || response.ok !== true) {
      const message = response?.error?.message || 'The local vault could not save this tab.';
      finishFailure(message);
      return;
    }

    const data = response.data || {};
    if (writingLine && writingLine.isConnected) {
      writingLine.textContent = '[ WRITE ACKNOWLEDGED ]';
      writingLine.className = 'ct-line ct-line-muted';
    }

    if (data.duplicate) {
      state.busy = false;
      state.existing = data.entry
        ? {
            id: data.entry.id,
            title: data.entry.title,
            folderName: data.folderName || data.entry.folderName || 'Unsorted',
            createdAt: data.entry.createdAt,
          }
        : state.existing;
      renderSaveState();
      addTerminalLine(tr('[ ALREADY IN VAULT ]'), 'warn');
      if (closeAfter) {
        addTerminalLine(tr('[ nothing duplicated — use CLOSE TAB to close this page ]'), 'muted');
      }
      announce(tr('This tab is already saved in your vault.'));
      refreshSnapshot();
      return;
    }

    // The tab-closing branch skips the cosmetic delay: the page may be gone
    // by the next frame, and a failed close must be visible immediately.
    const elapsed = Date.now() - started;
    if (!closeAfter && !reducedMotion() && elapsed < SAVE_MIN_ANIMATION_MS) {
      await delay(SAVE_MIN_ANIMATION_MS - elapsed);
    }

    state.busy = false;
    state.existing = {
      id: data.entry?.id || '',
      title: data.entry?.title || state.page.title,
      folderName: data.folder?.name || data.entry?.folderName || 'Unsorted',
      createdAt: data.entry?.createdAt || Date.now(),
    };
    renderSaveState();

    if (closeAfter) {
      if (data.closed) {
        addTerminalLine(tr('[ SAVED \u2713 + TAB CLOSED \u2713 ]'), 'success');
        announce(tr('Saved and closed the tab.'));
      } else if (data.closeError === 'CHANGED') {
        addTerminalLine(tr('[ SAVED \u2713 — TAB LEFT OPEN (the page changed) ]'), 'warn');
        announce(tr('Saved, but the tab was left open because the page changed.'));
      } else {
        addTerminalLine(tr('[ SAVED \u2713 — CLOSE FAILED, tab left open ]'), 'error');
        announce(tr('Saved, but the browser did not close the tab.'), true);
      }
      refreshSnapshot();
      return;
    }

    addTerminalLine(tr('term_save_complete', { folder: state.existing.folderName }), 'success');
    refreshSnapshot();
  }

  /**
   * Explicit close-without-saving (Task 017). Runs only from the panel's own
   * button; the service worker closes the sender's own tab after re-checking
   * that the page has not navigated.
   */
  async function handleCloseTabClick() {
    if (state.busy || !state.page) return;
    state.busy = true;
    renderSaveState();
    clearTerminal();
    addTerminalLine(tr('> CLOSING THIS TAB...'));
    let response;
    try {
      response = await send({ type: MSG.CLOSE_TAB });
    } catch {
      state.busy = false;
      renderSaveState();
      addTerminalLine(tr('[ CLOSE FAILED ]'), 'error');
      addTerminalLine(tr('The extension did not respond. The tab was left open.'), 'error');
      announce(tr('Closing failed. The tab was left open.'), true);
      return;
    }
    state.busy = false;
    if (response?.ok === true && response.data?.closed) {
      addTerminalLine(tr('[ TAB CLOSED \u2713 ]'), 'success');
      announce(tr('Closed the tab.'));
      // The tab is going away; nothing else to render.
      return;
    }
    const message = response?.error?.message || response?.data?.message || 'The browser refused to close this tab.';
    renderSaveState();
    addTerminalLine(tr('[ CLOSE FAILED ]'), 'error');
    addTerminalLine(String(message), 'error');
    announce(tr('announce_closing_failed', { message }), true);
  }
  function finishFailure(message) {
    state.busy = false;
    renderSaveState();
    addTerminalLine(tr('[ SAVE FAILED ]'), 'error');
    addTerminalLine(String(message || 'Unknown storage error.'), 'error');
    announce(tr('announce_save_failed', { message }), true);
  }

  async function refreshSnapshot() {
    try {
      const response = await send({
        type: MSG.PANEL_SNAPSHOT,
        payload: snapshotPayload(),
      });
      if (response?.ok && response.data) {
        state.snapshot = response.data;
        renderVault();
      }
    } catch {
      // The local list will refresh next time the panel opens.
    }
  }

  // ------------------------------------------------------------------- search

  function handleSearchInput(event) {
    const query = String(event.target.value || '').trim();
    state.query = query;
    state.results = null;
    clearTimeout(state.searchTimer);

    if (!query) {
      renderVault();
      return;
    }

    renderLoadingResults();
    const seq = ++state.searchSeq;
    state.searchTimer = setTimeout(async () => {
      try {
        const response = await send({ type: MSG.SEARCH, query });
        if (seq !== state.searchSeq) return;
        if (response?.ok) {
          state.results = Array.isArray(response.data) ? response.data : [];
          renderResults(state.results);
        } else {
          state.results = [];
          renderResults([]);
        }
      } catch {
        if (seq !== state.searchSeq) return;
        state.results = [];
        renderResults([]);
      }
    }, 170);
  }

  function renderLoadingResults() {
    state.els.results.replaceChildren(el('div', { class: 'ct-hint', text: tr('searching local vault...') }));
  }

  // ------------------------------------------------------------------- events

  function handlePanelClick(event) {
    const target = event.target instanceof Element ? event.target.closest('[data-action]') : null;
    if (!target) return;
    const action = target.getAttribute('data-action');

    if (action === 'open-library') {
      void send({ type: MSG.OPEN_LIBRARY, payload: { view: 'all' } });
      return;
    }
    if (action === 'multi-save') {
      // Opens the library with the multi-tab dialog ready (Task 018).
      void send({ type: MSG.OPEN_LIBRARY, payload: { action: 'multi' } });
      return;
    }
    if (action === 'workspace-chip') {
      // Task 019: switch the panel's workspace scope (empty id = All).
      const id = target.getAttribute('data-ws-id') || '';
      if ((state.workspaceId || '') === id) return;
      state.workspaceId = id || null;
      state.folderId = null;
      state.folderOffset = 0;
      void refreshSnapshot();
      return;
    }
    if (action === 'open-library-current') {
      void send({ type: MSG.OPEN_LIBRARY, payload: { q: state.page?.url || '' } });
      return;
    }
    if (action === 'open-folder' || action === 'enter-folder') {
      // Drill down inside the panel; the path bar offers the library link.
      void drillTo(target.getAttribute('data-folder-id') || '');
      return;
    }
    if (action === 'folder-up') {
      void drillTo(null);
      return;
    }
    if (action === 'folder-crumb') {
      void drillTo(target.getAttribute('data-folder-id') || '');
      return;
    }
    if (action === 'open-folder-library') {
      const folderId = target.getAttribute('data-folder-id') || '';
      if (folderId) void send({ type: MSG.OPEN_LIBRARY, payload: { folderId, view: 'folder' } });
      else void send({ type: MSG.OPEN_LIBRARY, payload: { view: 'folders' } });
      return;
    }
    if (action === 'open-item') {
      const url = target.getAttribute('data-url') || '';
      void send({ type: MSG.OPEN_URL, payload: { url } });
      return;
    }
    if (action === 'folders-up') {
      state.folderOffset = folderGridOffset(
        state.snapshot?.folders?.length ?? 0,
        state.folderOffset - GRID_STEP,
      );
      renderFolderGrid();
      focusFolderNav('folders-up');
      return;
    }
    if (action === 'folders-down') {
      state.folderOffset = folderGridOffset(
        state.snapshot?.folders?.length ?? 0,
        state.folderOffset + GRID_STEP,
      );
      renderFolderGrid();
      focusFolderNav('folders-down');
      return;
    }
    if (action === 'toggle-favorite') {
      void handleToggleFavorite(target.getAttribute('data-id') || '');
      return;
    }
    if (action === 'trash-item') {
      void handleTrashItem(target.getAttribute('data-id') || '');
    }
  }

  /** Keeps keyboard focus on the equivalent nav control after the grid re-renders. */
  function focusFolderNav(action) {
    if (!state.shadow) return;
    const next = state.shadow.querySelector(`[data-action="${action}"]`);
    if (next) {
      try {
        next.focus({ preventScroll: true });
      } catch {
        next.focus();
      }
    }
  }

  async function handleToggleFavorite(id) {
    if (!id) return;
    try {
      const response = await send({ type: MSG.TOGGLE_FAVORITE, id });
      if (!response?.ok) throw new Error(response?.error?.message || 'Favorite toggle failed');
      const favorite = Boolean(response.data?.favorite);
      for (const item of [...(state.results || []), ...((state.snapshot && state.snapshot.recent) || [])]) {
        if (item && item.id === id) item.favorite = favorite;
      }
      if (state.existing && state.existing.id === id) state.existing.favorite = favorite;
      announce(favorite ? 'Added to favorites.' : 'Removed from favorites.');
      renderVault();
      await refreshSnapshot();
    } catch {
      announce(tr('Could not update favorites. Nothing was changed.'), true);
    }
  }

  async function handleTrashItem(id) {
    if (!id) return;
    try {
      const response = await send({ type: MSG.TRASH_TAB, id });
      if (!response?.ok) throw new Error(response?.error?.message || 'Trash failed');
      if (state.existing && state.existing.id === id) {
        state.existing = null;
        renderSaveState();
      }
      announce(tr('Moved to trash. You can restore it from the library.'));
      if (state.query) {
        state.results = (state.results || []).filter((item) => item.id !== id);
        renderResults(state.results);
      }
      await refreshSnapshot();
    } catch {
      announce(tr('Could not move that tab to the trash. Nothing was changed.'), true);
    }
  }

  // ------------------------------------------------------------ outside click

  /**
   * Closes the panel when the user clicks anywhere on the page outside it.
   *
   * - The listener lives on `document` in the capture phase so it also sees
   *   clicks that land on elements behind the panel or inside nested shadow
   *   content; `composedPath()` makes the inside/outside test reliable across
   *   Shadow DOM retargeting.
   * - Exactly one listener is registered while the panel is open and it is
   *   removed as soon as the panel starts closing, so reopening the panel can
   *   never stack duplicate listeners.
   * - Clicks inside the panel (folders, URLs, navigation controls) are never
   *   swallowed: propagation is untouched, only genuinely outside clicks
   *   close the panel.
   */
  function attachOutsideClick() {
    detachOutsideClick();
    state.outsideListener = (event) => {
      if (!state.open || !state.host) return;
      const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
      if (path.includes(state.host)) return;
      if (event.target && typeof event.target.nodeType === 'number' && state.host.contains(event.target)) return;
      closePanel();
    };
    document.addEventListener('click', state.outsideListener, true);
  }

  function detachOutsideClick() {
    if (!state.outsideListener) return;
    try {
      document.removeEventListener('click', state.outsideListener, true);
    } catch {
      /* the browsing context may be unloading */
    }
    state.outsideListener = null;
  }

  function handleKeydown(event) {
    if (event.key === 'Escape') {
      event.preventDefault();
      closePanel();
      return;
    }
    if (event.key !== 'Tab' || !state.shadow) return;

    const nodes = Array.from(
      state.shadow.querySelectorAll(
        'button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
      ),
    ).filter((node) => !node.hasAttribute('hidden') && node.getClientRects().length > 0);

    if (!nodes.length) return;
    const first = nodes[0];
    const last = nodes[nodes.length - 1];
    const active = state.shadow.activeElement;

    if (event.shiftKey && (active === first || !state.shadow.contains(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  }

  function closePanel() {
    if (!state.open) return;
    state.open = false;
    clearTimeout(state.searchTimer);
    clearTimeout(state.closeTimer);
    detachOutsideClick();

    const panel = state.panel;
    const host = state.host;
    const previous = state.previouslyFocused;
    if (panel) panel.classList.add('ct-closing');

    const finish = () => {
      host?.remove();
      if (state.messageListener) {
        try {
          chrome.runtime.onMessage.removeListener(state.messageListener);
        } catch {
          // Ignore: the context may be gone during navigation.
        }
        state.messageListener = null;
      }
      try {
        delete window.__cofreTabsPanel;
      } catch {
        window.__cofreTabsPanel = undefined;
      }
      if (previous && previous.isConnected && typeof previous.focus === 'function') {
        try {
          previous.focus({ preventScroll: true });
        } catch {
          previous.focus();
        }
      }
    };

    if (reducedMotion()) finish();
    else state.closeTimer = setTimeout(finish, 220);
  }

  // --------------------------------------------------------------------- boot

  async function start() {
    document.getElementById(HOST_ID)?.remove();

    const styles = await loadStyles();
    let response;
    try {
      response = await send({ type: MSG.PANEL_INIT });
    } catch {
      await send({ type: MSG.OPEN_LIBRARY, payload: { notice: 'panel-unavailable' } }).catch(() => {});
      return;
    }

    if (!response || response.ok !== true || !response.data?.page) {
      await send({ type: MSG.OPEN_LIBRARY, payload: { notice: 'panel-unavailable' } }).catch(() => {});
      return;
    }

    build(response.data, styles);
  }

  start().catch(() => {
    document.getElementById(HOST_ID)?.remove();
  });
})();
