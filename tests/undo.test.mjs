import test from 'node:test';
import assert from 'node:assert/strict';

import { createUndoStack, UNDO_STACK_LIMIT } from '../src/lib/undo.js';

test('undo runs entries last-in-first-out and reports labels', async () => {
  const stack = createUndoStack();
  const order = [];
  assert.equal(stack.push({ label: 'first', run: async () => { order.push('first'); return { ok: true }; } }), true);
  assert.equal(stack.push({ label: 'second', run: async () => { order.push('second'); return { ok: true }; } }), true);
  assert.equal(stack.size, 2);
  assert.equal(stack.peekLabel(), 'second');

  const second = await stack.undoLast();
  assert.equal(second.ok, true);
  assert.equal(second.label, 'second');
  const first = await stack.undoLast();
  assert.equal(first.label, 'first');
  assert.deepEqual(order, ['second', 'first']);
  assert.equal(stack.size, 0);

  const empty = await stack.undoLast();
  assert.equal(empty.ok, false);
  assert.match(empty.message, /nothing left/i);
});

test('the stack is bounded and drops the oldest entries', () => {
  const stack = createUndoStack(5);
  for (let i = 0; i < 12; i += 1) {
    stack.push({ label: `op-${i}`, run: async () => ({ ok: true }) });
  }
  assert.equal(stack.size, 5);
  assert.equal(stack.peekLabel(), 'op-11');
  assert.equal(stack.size, UNDO_STACK_LIMIT >= 5 ? 5 : stack.size);
});

test('malformed entries are rejected', () => {
  const stack = createUndoStack();
  assert.equal(stack.push(null), false);
  assert.equal(stack.push({ label: 'no run' }), false);
  assert.equal(stack.push({ run: async () => ({ ok: true }) }), false);
  assert.equal(stack.size, 0);
});

test('run(entry) executes a specific toast action and removes it', async () => {
  const stack = createUndoStack();
  const executed = [];
  const a = { label: 'a', run: async () => { executed.push('a'); return { ok: true }; } };
  const b = { label: 'b', run: async () => { executed.push('b'); return { ok: true }; } };
  stack.push(a);
  stack.push(b);

  // Undoing the older toast action must not run the newer operation.
  const result = await stack.run(a);
  assert.equal(result.ok, true);
  assert.deepEqual(executed, ['a']);
  assert.equal(stack.size, 1);
  assert.equal(stack.peekLabel(), 'b');

  // Running it again is refused instead of double-applying.
  const again = await stack.run(a);
  assert.equal(again.ok, false);
  assert.match(again.message, /no longer in the undo history/i);
  assert.deepEqual(executed, ['a']);
});

test('a failed undo is put back so history is not silently lost', async () => {
  const stack = createUndoStack();
  const entry = {
    label: 'risky',
    run: async () => ({ ok: false, message: 'The folder was created again.' }),
  };
  stack.push(entry);
  const result = await stack.run(entry);
  assert.equal(result.ok, false);
  assert.equal(result.message, 'The folder was created again.');
  assert.equal(stack.size, 1, 'failed entries stay in the stack');
  assert.equal(stack.peekLabel(), 'risky');
});

test('throwing undo implementations become clear failure messages', async () => {
  const stack = createUndoStack();
  stack.push({
    label: 'boom',
    run: async () => {
      throw new Error('vault closed');
    },
  });
  const result = await stack.undoLast();
  assert.equal(result.ok, false);
  assert.equal(result.message, 'vault closed');
  assert.equal(stack.size, 0, 'thrown entries are consumed with an explanation');
});

test('clear() empties the session history', () => {
  const stack = createUndoStack();
  stack.push({ label: 'x', run: async () => ({ ok: true }) });
  stack.clear();
  assert.equal(stack.size, 0);
  assert.equal(stack.peekLabel(), null);
});
