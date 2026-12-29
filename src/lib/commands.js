/**
 * Whitelisted command registry for the command palette (Task 023).
 *
 * Commands are data, never code: every entry names an action id that the
 * interface dispatches through the same validated functions ordinary buttons
 * use. Nothing here evaluates user input. The registry is extensible for
 * future roadmap phases.
 */
import { fuzzyScore } from './productivity.js';

/**
 * scope: where the command can run.
 *  - 'library': the library page (default surface)
 *  - 'anywhere': usable wherever the palette exists
 * needsTabs: requires the optional `tabs` permission (requested at run time
 * with a user gesture; denial degrades to a clear message).
 */
export const COMMANDS = Object.freeze([
  // Saving
  { id: 'save-current', titleKey: 'cmd_save_current', group: 'save', scope: 'anywhere', needsTabs: true, aliases: ['save tab', 'bookmark current'] },
  { id: 'save-close-current', titleKey: 'cmd_save_close_current', group: 'save', scope: 'anywhere', needsTabs: true, aliases: ['save and close', 'close tab'] },
  { id: 'multi-save', titleKey: 'cmd_multi_save', group: 'save', aliases: ['save multiple tabs', 'bulk save', 'save tabs'] },
  { id: 'import-bookmarks', titleKey: 'cmd_import_bookmarks', group: 'save', aliases: ['bookmarks', 'import html'] },
  { id: 'add-tab', titleKey: 'cmd_add_tab', group: 'save', aliases: ['add url', 'new entry'] },
  // Create
  { id: 'new-folder', titleKey: 'cmd_new_folder', group: 'create', aliases: ['create folder'] },
  { id: 'new-workspace', titleKey: 'cmd_new_workspace', group: 'create', aliases: ['create workspace'] },
  { id: 'save-session', titleKey: 'cmd_save_session', group: 'create', needsTabs: true, aliases: ['capture session', 'save window'] },
  { id: 'open-sessions', titleKey: 'cmd_open_sessions', group: 'create', aliases: ['sessions list'] },
  // Navigate
  { id: 'goto-all', titleKey: 'cmd_goto_all', group: 'navigate', aliases: ['all tabs', 'library home'] },
  { id: 'goto-folders', titleKey: 'cmd_goto_folders', group: 'navigate', aliases: ['folders view'] },
  { id: 'goto-stats', titleKey: 'cmd_goto_stats', group: 'navigate', aliases: ['statistics', 'dashboard'] },
  { id: 'goto-workspaces', titleKey: 'cmd_goto_workspaces', group: 'navigate', aliases: ['workspace list'] },
  { id: 'goto-trash', titleKey: 'cmd_goto_trash', group: 'navigate', aliases: ['deleted'] },
  { id: 'focus-search', titleKey: 'cmd_focus_search', group: 'navigate', aliases: ['find', 'search library'] },
  // Appearance & settings
  { id: 'cycle-theme', titleKey: 'cmd_cycle_theme', group: 'settings', aliases: ['theme', 'next theme', 'change theme'] },
  { id: 'toggle-density', titleKey: 'cmd_toggle_density', group: 'settings', aliases: ['compact', 'comfortable', 'density'] },
  { id: 'toggle-view', titleKey: 'cmd_toggle_view', group: 'settings', aliases: ['grid', 'list view'] },
  { id: 'open-keyboard', titleKey: 'cmd_open_keyboard', group: 'settings', aliases: ['shortcuts', 'hotkeys'] },
  { id: 'open-language', titleKey: 'cmd_open_language', group: 'settings', aliases: ['language', 'idioma', 'spanish', 'english'] },
  // Data
  { id: 'export-backup', titleKey: 'cmd_export_backup', group: 'data', aliases: ['download backup', 'json'] },
  { id: 'import-backup', titleKey: 'cmd_import_backup', group: 'data', aliases: ['restore backup'] },
  // Undo
  { id: 'undo', titleKey: 'cmd_undo', group: 'data', aliases: ['revert', 'last action'] },
  // Private Vault (Task 035/037) — the ghost command opens the PROMPT only,
  // never content; concealment preference can hide it from suggestions.
  { id: 'ghost', titleKey: 'cmd_ghost', group: 'settings', aliases: ['/ghost', 'ghost', 'private vault'] },
  { id: 'lock-vault', titleKey: 'cmd_lock_vault', group: 'settings', aliases: ['emergency lock', 'lock vault'] },
  { id: 'security', titleKey: 'cmd_security_settings', group: 'settings', aliases: ['privacy', 'security', 'vault settings'] },
]);

/** Workspace-switch commands are generated dynamically from user data. */
export function workspaceCommands(workspaces, activeId) {
  return workspaces.map((workspace) => ({
    id: `workspace:${workspace.id}`,
    titleKey: null,
    title: workspace.name,
    group: 'workspace',
    aliases: ['workspace', workspace.name],
    active: workspace.id === activeId,
    workspaceId: workspace.id,
  }));
}

/**
 * Matches a query against commands and dynamic entities.
 * items: [{ id, title, titleKey?, aliases?, group?, ... }]
 * Returns ranked matches (limit).
 */
export function matchCommands(query, items, limit = 12) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return items.slice(0, limit);
  const scored = [];
  for (const item of items) {
    const haystacks = [item.title || '', ...(item.aliases || [])];
    let best = -1;
    for (const text of haystacks) {
      const score = fuzzyScore(q, text);
      if (score > best) best = score;
    }
    if (best >= 0) scored.push({ item, score: best });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((entry) => entry.item);
}
