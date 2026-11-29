import assert from 'node:assert/strict';
import test from 'node:test';

import { watchGodotLoad } from '../godot-loader.mjs';

function loaderFixture(t) {
  const frame = new EventTarget();
  const observed = new Map();
  let downloaded = null;
  const progress = { getAttribute: (field) => field === 'value' ? downloaded : null };
  const notice = { textContent: '' };
  const elements = { 'status-progress': progress, 'status-notice': notice };
  frame.contentDocument = { getElementById: (id) => elements[id] };
  const original = globalThis.MutationObserver;
  globalThis.MutationObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(element) { observed.set(element, this.callback); }
    disconnect() { observed.clear(); }
  };
  t.after(() => {
    if (original === undefined) delete globalThis.MutationObserver;
    else globalThis.MutationObserver = original;
  });
  return {
    frame,
    report(bytes) {
      downloaded = String(bytes);
      observed.get(progress)?.();
    },
    fail(message) {
      notice.textContent = message;
      observed.get(notice)?.();
    },
  };
}

test('Godot stays selected after 12 seconds and times out only after its last progress', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const loader = loaderFixture(t);
  const events = [];
  const stop = watchGodotLoad(loader.frame, {
    onSlow: () => events.push('slow'), onFailure: () => events.push('failure'),
  });
  t.after(stop);
  loader.frame.dispatchEvent(new Event('load'));
  t.mock.timers.tick(12_000);
  assert.deepEqual(events, ['slow']);

  for (let index = 1; index <= 6; index++) {
    t.mock.timers.tick(10_000);
    loader.report(300 * index);
  }
  assert.deepEqual(events, ['slow']);
  t.mock.timers.tick(59_999);
  loader.report(1800); // Duplicate progress does not extend the deadline.
  assert.deepEqual(events, ['slow']);
  t.mock.timers.tick(1);
  assert.deepEqual(events, ['slow', 'failure']);
});

test('a loader error is immediate, and a new attempt can stop on attach', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const loader = loaderFixture(t);
  const events = [];
  const callbacks = { onSlow: () => events.push('slow'), onFailure: () => events.push('failure') };
  t.after(watchGodotLoad(loader.frame, callbacks));
  loader.frame.dispatchEvent(new Event('load'));
  loader.fail('Pack could not be downloaded');
  assert.deepEqual(events, ['failure']);

  loader.fail('');
  const stop = watchGodotLoad(loader.frame, callbacks);
  loader.frame.dispatchEvent(new Event('load'));
  stop();
  loader.fail('Late notices no longer belong to the attached attempt');
  t.mock.timers.tick(60_000);
  assert.deepEqual(events, ['failure']);
});
