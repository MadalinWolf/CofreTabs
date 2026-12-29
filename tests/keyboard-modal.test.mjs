import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [html, css, js] = await Promise.all([
  readFile(new URL('../src/library/library.html', import.meta.url), 'utf8'),
  readFile(new URL('../src/styles/library.css', import.meta.url), 'utf8'),
  readFile(new URL('../src/library/library.js', import.meta.url), 'utf8'),
]);

test('the sidebar keeps only a compact KEYBOARD SHORTCUTS button (FIX 001)', () => {
  const sidebarStart = html.indexOf('<aside class="sidebar"');
  assert.ok(sidebarStart >= 0, 'sidebar exists');
  const sidebar = html.slice(sidebarStart, html.indexOf('</aside>'));
  assert.match(sidebar, /id="btn-keyboard"/, 'compact launcher lives in the sidebar');
  assert.match(sidebar, /KEYBOARD SHORTCUTS/);
  // The expanded list must NOT be in the sidebar anymore.
  assert.ok(!sidebar.includes('id="kb-list"'), 'kb-list moved out of the sidebar');
  assert.ok(!sidebar.includes('id="kb-browser"'), 'browser link moved out of the sidebar');
  assert.ok(!sidebar.includes('id="kb-reset"'), 'reset moved out of the sidebar');
});

test('the keyboard modal hosts the full configuration with proper controls', async () => {
  const dialog = html.slice(html.indexOf('id="dialog-keyboard"'), html.indexOf('</dialog>', html.indexOf('id="dialog-keyboard"')));
  assert.ok(dialog.length > 200, 'dialog-keyboard exists');
  assert.match(dialog, /id="kb-list"/, 'list rendered inside the modal');
  assert.match(dialog, /id="kb-hint"/);
  assert.match(dialog, /id="kb-reset"/, 'reset preserved');
  assert.match(dialog, /id="kb-browser"/, 'browser shortcut settings preserved');
  assert.match(dialog, /id="kb-conflict-note"/, 'conflict indicator');
  assert.match(dialog, /data-close-dialog/, 'visible close button');
  assert.match(dialog, /aria-labelledby="keyboard-title"/);
  assert.match(dialog, /data-i18n="kb_title"/, 'localizable title');
  // Every shortcut action keeps a translated label key (rendered dynamically
  // from SHORTCUT_ACTIONS in lib/productivity.js).
  const { SHORTCUT_ACTIONS } = await import('../src/lib/productivity.js');
  const { getDictionary } = await import('../src/lib/i18n.js');
  const en = getDictionary('en');
  const es = getDictionary('es');
  assert.ok(SHORTCUT_ACTIONS.length >= 9, `all actions present (${SHORTCUT_ACTIONS.length})`);
  for (const action of SHORTCUT_ACTIONS) {
    assert.ok(en[action.labelKey], `en missing ${action.labelKey}`);
    assert.ok(es[action.labelKey], `es missing ${action.labelKey}`);
  }
});

test('the modal is styled for internal scrolling and readable combos', () => {
  assert.match(css, /\.dialog-keyboard\s*\{[^}]*width:\s*min\(/, 'responsive width');
  assert.match(css, /\.dialog-keyboard \.dialog-body\s*\{[^}]*overflow-y:\s*auto/, 'internal scrolling');
  assert.match(css, /\.dialog-keyboard \.kb-label\s*\{[^}]*white-space:\s*normal/, 'no truncated action names');
  // Combos always render on the accent fill with the derived ink token.
  assert.match(css, /\.kb-combo\s*\{[^}]*color:\s*var\(--btn-primary-text, var\(--green\)\)/, 'ink fallback token on keycaps');
  assert.match(css, /\.kb-combo:focus-visible\s*\{[^}]*var\(--btn-primary-text/, 'focus ring contrasts with the fill');
});

test('the modal opens via the launcher and the palette command', () => {
  assert.match(js, /dom\.btnKeyboard\.addEventListener\('click', openKeyboardDialog\)/);
  assert.match(js, /function openKeyboardDialog\(\)/);
  // Shortcuts stay inert while any modal dialog is open (except capture).
  assert.match(js, /if \(document\.querySelector\('dialog\[open\]'\)\) return;/);
  // Ordering inside handleInternalShortcut: capture check first.
  const fnStart = js.indexOf('function handleInternalShortcut');
  const fnBody = js.slice(fnStart, js.indexOf('\nfunction ', fnStart + 10));
  const captureIdx = fnBody.indexOf('if (state.kbCapturing)');
  const guardIdx = fnBody.indexOf("if (document.querySelector('dialog[open]')) return;");
  assert.ok(captureIdx >= 0 && guardIdx >= 0, 'both guards exist in the handler');
  assert.ok(captureIdx < guardIdx, 'capture mode is checked before the dialog guard so Esc cancels first');
});
