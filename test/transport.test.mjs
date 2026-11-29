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
    const draft = room.act({ type: 'draft', ...incomingPick });
    if (retry) assert.equal((await draft).state.phase, 'route');
    else await assert.rejects(draft, /room has changed/);
    assert.deepEqual(revisions, retry ? [12, 13] : [12]);
  });
}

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
