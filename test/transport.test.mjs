import assert from 'node:assert/strict';
import test from 'node:test';
import { isTerminalRoomError, isUnavailableRoomError, resumeRoom } from '../transport.mjs';

const state = {
  phase: 'reward', runId: 'run', encounter: 2, eliteReward: true, hardReward: true,
  rewardOptions: [['mark'], ['guard']], rewardPicks: [null, null],
};
const pick = { cardId: 'mark', perkId: 'bark', hardPerkId: 'bondWard' };
const incomingPick = { cardId: 'guard', perkId: 'shell', hardPerkId: 'trailWard', recruitId: 'badger' };

for (const [description, changed, retry] of [
  ['the other seat claims the same reward', { rewardPicks: [pick, null] }, true],
  ['the seat already claimed', { rewardPicks: [pick, incomingPick] }, false],
  ['the room moved to another reward', { encounter: 3, rewardPicks: [pick, null] }, false],
]) {
  test('stale online draft when ' + description, async (t) => {
    const response = (revision, state) => ({ code: 'ROOM', seat: 1, revision, state });
    const revisions = [];
    const initial = response(12, state);
    const snapshot = response(13, { ...state, ...changed });
    t.mock.method(globalThis, 'fetch', async (_url, options) => {
      if (options.method === 'GET') return Response.json(initial);
      const { revision, action } = JSON.parse(options.body);
      revisions.push(revision);
      assert.deepEqual(action, { type: 'draft', ...incomingPick });
      if (revision === 12) return Response.json({ message: 'The room has changed.', snapshot }, { status: 409 });
      return Response.json(response(14, { ...state, phase: 'route' }));
    });
    const room = await resumeRoom('ROOM', 'test-seat');
    const moves = [];
    const draft = room.act({ type: 'draft', ...incomingPick }, (move) => moves.push(move));
    if (retry) assert.equal((await draft).state.phase, 'route');
    else await assert.rejects(draft, /room has changed/);
    assert.deepEqual(revisions, retry ? [12, 13] : [12]);
    assert.deepEqual(moves, retry ? [{
      before: snapshot.state, action: { type: 'draft', ...incomingPick, player: 1 }, after: room.state,
    }] : []);
  });
}

test('an accepted simultaneous action skips capture if its predecessor was unseen', async (t) => {
  const initial = { code: 'ROOM', seat: 0, revision: 3, instanceId: 'instance', state: { phase: 'combat' } };
  t.mock.method(globalThis, 'fetch', async (_url, options) =>
    Response.json(options.method === 'GET' ? initial : { ...initial, revision: 5 }));
  const room = await resumeRoom('ROOM', 'test-seat');
  await room.act({ type: 'endTurn' }, () => assert.fail('Missing the other seat’s move'));
  assert.equal(room.revision, 5);
});

for (const [description, changed, retry] of [
  ['the other player has rested', { campChoices: ['heal', null] }, true],
  ['this player already chose', { campChoices: ['heal', 'heal'] }, false],
  ['the party is at a later camp', { encounter: 6, campChoices: ['heal', null] }, false],
]) {
  test('stale online camp choice when ' + description, async (t) => {
    const state = { phase: 'camp', runId: 'run', encounter: 2, campChoices: [null, null] };
    const snapshot = (revision, state) => ({ code: 'ROOM', seat: 1, revision, state });
    const action = { type: 'camp', choice: 'heal' };
    const revisions = [];
    t.mock.method(globalThis, 'fetch', async (_url, options) => {
      if (options.method === 'GET') return Response.json(snapshot(12, state));
      const body = JSON.parse(options.body);
      assert.deepEqual(body.action, action);
      revisions.push(body.revision);
      if (body.revision === 12) {
        return Response.json({ message: 'The room has changed.', snapshot: snapshot(13, { ...state, ...changed }) }, { status: 409 });
      }
      return Response.json(snapshot(14, { ...state, phase: 'route' }));
    });
    const room = await resumeRoom('ROOM', 'test-seat');
    if (retry) assert.equal((await room.act(action)).state.phase, 'route');
    else await assert.rejects(room.act(action), /room has changed/);
    assert.deepEqual(revisions, retry ? [12, 13] : [12]);
  });
}

test('a watching seat adopts the restored revision and ignores a delayed action reply', { timeout: 5000 }, async (t) => {
  const original = { code: 'ROOM', seat: 1, instanceId: 'original', revision: 13, state };
  const restored = { ...original, instanceId: 'restored', revision: 11, state: { phase: 'route' } };
  const oldReply = { ...original, revision: 14, state: { phase: 'camp' } };
  const pending = Promise.withResolvers();
  let reads = 0;
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    if (options.method === 'POST') return pending.promise;
    return Response.json(reads++ === 0 ? original : restored);
  });
  const room = await resumeRoom('ROOM', 'test-seat');
  const action = room.act({ type: 'draft', ...incomingPick }, () => assert.fail('Stale action was captured'));
  t.after(() => pending.resolve(Response.json(oldReply)));
  const updated = new Promise((resolve, reject) => t.after(room.watch(resolve, reject)));
  assert.deepEqual(await updated, restored);
  pending.resolve(Response.json(oldReply));
  await action;
  assert.equal(room.revision, 11);
  assert.equal(room.instanceId, 'restored');
  assert.equal(room.state.phase, 'route');
});

test('a stale setup action is never retried after switching room instances', async (t) => {
  const original = {
    code: 'ROOM', seat: 1, instanceId: 'original', revision: 12, state: null,
    picks: ['fox', 'hare'], companions: [null, null], deck: null,
  };
  const restored = { ...original, instanceId: 'restored', revision: 13 };
  const actions = [];
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    if (options.method === 'GET') return Response.json(original);
    actions.push(JSON.parse(options.body));
    return actions.length === 1
      ? Response.json({ message: 'The room changed.', snapshot: restored }, { status: 409 })
      : Response.json({ ...restored, revision: 14 });
  });
  const room = await resumeRoom('ROOM', 'test-seat');
  const action = { type: 'deck' };
  await assert.rejects(room.act(action), { status: 409 });
  assert.deepEqual(actions, [{ revision: 12, instanceId: 'original', action }]);
  assert.equal(room.instanceId, 'restored');
  assert.equal(room.revision, 13);
});

test('a late expired poll from before recovery does not disconnect the restored room', { timeout: 5000 }, async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const original = { code: 'ROOM', seat: 1, instanceId: 'original', revision: 12, state: null };
  const restored = { ...original, instanceId: 'restored', revision: 10 };
  const advanced = { ...restored, revision: 11 };
  const started = Promise.withResolvers();
  const pending = Promise.withResolvers();
  let reads = 0;
  t.mock.method(globalThis, 'fetch', async (_url, { method }) => {
    if (method === 'POST') {
      return Response.json({ message: 'The room changed.', snapshot: restored }, { status: 409 });
    }
    reads += 1;
    if (reads === 1) return Response.json(original);
    if (reads === 2) {
      started.resolve();
      return pending.promise;
    }
    return Response.json(advanced);
  });
  const room = await resumeRoom('ROOM', 'test-seat');
  const errors = [];
  const resumedPolling = new Promise((resolve) => {
    t.after(room.watch((snapshot) => {
      if (snapshot.revision === advanced.revision) resolve(snapshot);
    }, (error) => errors.push(error.status)));
  });
  t.mock.timers.tick(0);
  await started.promise;
  await assert.rejects(room.act({ type: 'deck' }), { status: 409 });
  assert.equal(room.instanceId, 'restored');

  pending.resolve(Response.json({ message: 'This room has expired.' }, { status: 410 }));
  await new Promise(setImmediate);
  t.mock.timers.tick(800);
  assert.deepEqual(await resumedPolling, advanced);
  assert.deepEqual(errors, []);
});

test('an unchanged conditional poll clears a temporary connection error', { timeout: 5000 }, async (t) => {
  const snapshot = { code: 'ROOM', seat: 1, revision: 12, state };
  const tag = 'W/"ROOM:1:12"';
  const validators = [];
  t.mock.method(globalThis, 'fetch', async (_url, { headers }) => {
    validators.push(headers['If-None-Match']);
    if (validators.length <= 2) return Response.json(snapshot, { headers: { ETag: tag } });
    if (validators.length === 3) return Response.json({ message: 'Temporarily unavailable' }, { status: 503 });
    return new Response(null, { status: 304, headers: { ETag: tag } });
  });
  const errors = [];
  const room = await resumeRoom('ROOM', 'test-seat');
  const recovered = await new Promise((resolve) => {
    t.after(room.watch(resolve, (error) => errors.push(error.status)));
  });
  assert.deepEqual(validators, [undefined, undefined, tag, tag]);
  assert.deepEqual(errors, [503]);
  assert.deepEqual(recovered, snapshot);
});

test('expired room polling stops and leaves the original seat available for reconnect', { timeout: 2000 }, async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const snapshot = { code: 'ROOM', seat: 1, revision: 12, state };
  const token = 'test-seat';
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async (_url, { headers }) => {
    assert.equal(headers.Authorization, 'Bearer ' + token);
    if (++requests === 1) return Response.json(snapshot);
    return Response.json({ message: 'This room has expired.' }, { status: 410 });
  });

  const room = await resumeRoom(snapshot.code, token);
  const disconnected = new Promise((resolve) => {
    t.after(room.watch(() => assert.fail('Unexpected snapshot after expiry'), resolve));
  });
  t.mock.timers.tick(0);
  const error = await disconnected;
  assert.equal(error.message, 'This room has expired.');
  assert.equal(isTerminalRoomError(error), true);
  assert.equal(isUnavailableRoomError(error), true);
  assert.equal(isUnavailableRoomError({ status: 404 }), true);
  assert.equal(isUnavailableRoomError({ status: 403 }), false);
  assert.deepEqual({ code: room.code, token: room.token }, { code: snapshot.code, token });

  t.mock.timers.tick(1600);
  assert.equal(requests, 2);
});
