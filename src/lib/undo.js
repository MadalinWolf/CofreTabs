/**
 * Session-scoped bounded undo stack (Task 014).
 *
 * Each entry is one logical operation: a label plus an async `run` that
 * restores the previous state. Bulk operations push a single entry. The stack
 * is memory-only — it never survives a page reload, and it never stores whole
 * collections, only the minimal previous state needed for each action.
 *
 * Safety contract for `run` implementations:
 *  - return { ok: true } on success, or { ok: false, message } when the
 *    action can no longer be safely reversed (for example because the item
 *    changed after the original operation);
 *  - never create duplicates, never restore invalid relationships, and never
 *    discard newer edits — verify before writing.
 */

export const UNDO_STACK_LIMIT = 50;

export function createUndoStack(limit = UNDO_STACK_LIMIT) {
  const entries = [];
  return {
    get size() {
      return entries.length;
    },
    clear() {
      entries.length = 0;
    },
    /** Pushes one logical action; older entries beyond the limit are dropped. */
    push(entry) {
      if (!entry || typeof entry.run !== 'function' || typeof entry.label !== 'string') return false;
      entries.push(entry);
      while (entries.length > limit) entries.shift();
      return true;
    },
    /** Pops and executes the newest entry. */
    async undoLast() {
      const entry = entries.pop();
      if (!entry) return { ok: false, message: 'Nothing left to undo.' };
      return runEntry(entry, null);
    },
    /**
     * Executes one specific entry (used by toast UNDO actions) and removes it
     * from the stack. If the action fails it is put back so the user can see
     * the explanation without silently losing history.
     */
    async run(entry) {
      const index = entries.indexOf(entry);
      if (index === -1) {
        return { ok: false, message: 'That action is no longer in the undo history.' };
      }
      entries.splice(index, 1);
      const result = await runEntry(entry, null);
      if (result.ok === false) entries.splice(index, 0, entry);
      return result;
    },
    /** Newest label for UI hints, or null. */
    peekLabel() {
      return entries.length ? entries[entries.length - 1].label : null;
    },
  };
}

async function runEntry(entry) {
  try {
    const result = await entry.run();
    if (result && result.ok === false) {
      return { ok: false, label: entry.label, message: result.message || 'That action could no longer be reversed.' };
    }
    return { ok: true, label: entry.label };
  } catch (error) {
    return { ok: false, label: entry.label, message: error?.message || 'That action could no longer be reversed.' };
  }
}
