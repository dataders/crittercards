import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import test from 'node:test';

import { CARDS, startingLibraryFor } from '../game.mjs';
import { createGameServer } from '../server.mjs';
import { findPublicMatch, recoverRoom, resumeRoom } from '../transport.mjs';


function createClient() {
  // Exercise the HTTP handler without opening a socket during node --test.
  const [handleRequest] = createGameServer().listeners('request');
  return async (path, { body, token, headers = {} } = {}) => {
    const request = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
    request.url = path;
    request.method = body === undefined ? 'GET' : 'POST';
    request.headers = { ...headers };
    if (body !== undefined) request.headers['content-type'] = 'application/json';
    if (token) request.headers.authorization = `Bearer ${token}`;

    const received = {};
    await handleRequest(request, {
      writeHead(status, headers) {
        received.status = status;
        received.headers = headers;
      },
      end(data) { if (data !== undefined) received.body = JSON.parse(data); },
    });
    return received;
  };
}

const enterQueue = (request) => request('/api/matchmaking', { body: {} });
const roomPath = (room) => `/api/rooms/${room.code}`;
const readRoom = (request, room) => request(roomPath(room), { token: room.token });
const cancelQueue = (request, room, revision = room.revision) => request(`${roomPath(room)}/actions`, {
  token: room.token,
  body: { revision, action: { type: 'cancelMatch' } },
});

function useRecoverySecret(t) {
  const previous = process.env.ROOM_RECOVERY_SECRET;
  process.env.ROOM_RECOVERY_SECRET = 'test-only-signing-key-never-use-in-production';
  t.after(() => {
    if (previous === undefined) delete process.env.ROOM_RECOVERY_SECRET;
    else process.env.ROOM_RECOVERY_SECRET = previous;
  });
}

test('private recovery code restores both players and game after a server restart', async (t) => {
  useRecoverySecret(t);
  let now = 1000;
  t.mock.method(Date, 'now', () => now);
  const firstServer = createClient();
  const host = (await firstServer('/api/rooms', { body: {} })).body;
  const path = roomPath(host);
  const guest = (await firstServer(`${path}/join`, { body: {} })).body;
  assert.equal(guest.recoveryCode, undefined);
  let revision = guest.revision;
  for (const [token, action] of [[host.token, { type: 'select', critterId: 'fox' }], [guest.token, { type: 'select', critterId: 'hare' }], [host.token, { type: 'deck' }], [guest.token, { type: 'deck' }], [host.token, { type: 'start' }]]) {
    const result = await firstServer(`${path}/actions`, { token, body: { revision, action } });
    assert.equal(result.status, 200);
    revision = result.body.revision;
  }
  const backup = (await readRoom(firstServer, host)).body;
  assert.equal(backup.state.phase, 'route');
  assert.equal((await firstServer('/api/rooms/recover', { body: { recoveryCode: backup.recoveryCode } })).status, 409);
  const restarted = createClient();
  assert.equal((await readRoom(restarted, guest)).status, 404);
  assert.equal((await restarted('/api/rooms/recover', { body: { recoveryCode: 'invalid' } })).status, 400);
  const forged = backup.recoveryCode.replace(/\.([\w-])/, (_, first) => `.${first === 'A' ? 'B' : 'A'}`);
  assert.equal((await restarted('/api/rooms/recover', { body: { recoveryCode: forged } })).status, 400);
  now += 6 * 60 * 60 * 1000 - 1;
  const restored = await restarted('/api/rooms/recover', { body: { recoveryCode: backup.recoveryCode } });
  assert.equal(restored.status, 200);
  assert.equal(restored.body.code, host.code);
  assert.equal(restored.body.token, host.token);
  assert.equal(restored.body.revision, revision);
  assert.deepEqual(restored.body.state, backup.state);
  const guestResume = await readRoom(restarted, guest);
  assert.equal(guestResume.status, 200);
  assert.equal(guestResume.body.revision, revision);
  assert.equal(guestResume.body.recoveryCode, undefined);
});

test('signed recovery checkpoints expire at six hours without restoring a room', async (t) => {
  useRecoverySecret(t);
  const savedAt = 1000;
  let now = savedAt;
  t.mock.method(Date, 'now', () => now);
  const firstServer = createClient();
  const { body: host } = await firstServer('/api/rooms', { body: {} });
  const recover = (client) => client('/api/rooms/recover', { body: { recoveryCode: host.recoveryCode } });

  for (const age of [6 * 60 * 60 * 1000, 6 * 60 * 60 * 1000 + 1]) {
    now = savedAt + age;
    const restarted = createClient();
    const result = await recover(restarted);
    assert.equal(result.status, 410, `checkpoint age ${age}`);
    assert.match(result.body.message, /expired.*new code/i);
    assert.equal((await readRoom(restarted, host)).status, 404);
  }
});

test('signed recovery checkpoints reject missing, invalid, or future timestamps', async (t) => {
  useRecoverySecret(t);
  const restoreAt = 1000;
  let now = restoreAt;
  t.mock.method(Date, 'now', () => now);
  for (const savedAt of [undefined, -1, restoreAt + 1]) {
    now = savedAt;
    const firstServer = createClient();
    const { body: host } = await firstServer('/api/rooms', { body: {} });
    now = restoreAt;
    const restarted = createClient();
    const result = await restarted('/api/rooms/recover', { body: { recoveryCode: host.recoveryCode } });
    assert.equal(result.status, 400);
    assert.match(result.body.message, /invalid timestamp.*newer code/i);
    assert.equal((await readRoom(restarted, host)).status, 404);
  }
});

test('room partners can play and end concurrently while stale repeats are rejected after recovery', async (t) => {
  useRecoverySecret(t);
  const request = createClient();
  const host = (await request('/api/rooms', { body: { critterId: 'fox' } })).body;
  const path = roomPath(host);
  const guest = (await request(`${path}/join`, { body: { critterId: 'hare' } })).body;
  const act = (send, { token }, revision, action) =>
    send(`${path}/actions`, { token, body: { revision, action } });
  const deck = { type: 'deck' };
  const hostReady = await act(request, host, guest.revision, deck);
  const bothReady = await act(request, guest, hostReady.body.revision, deck);
  const started = await act(request, host, bothReady.body.revision, { type: 'start' });
  assert.equal(started.body.state.simultaneous, true);
  const battle = await act(request, host, started.body.revision, { type: 'route', routeId: 'steady' });
  assert.equal(battle.body.state.phase, 'combat');
  const { revision: openingRevision, state: opening } = battle.body;

  const moves = opening.players.map(({ hand }, seat) => ({
    type: 'play', cardIndex: 0, ...(CARDS[hand[0]].target === 'enemy' ? { target: seat } : {}),
  }));
  const played = await Promise.all([
    act(request, host, openingRevision, moves[0]),
    act(request, guest, openingRevision, moves[1]),
  ]);
  assert.deepEqual(played.map(({ status }) => status), [200, 200]);
  const checkpoint = (await readRoom(request, host)).body;
  assert.equal(checkpoint.revision, openingRevision + 2);
  assert.deepEqual(checkpoint.state.players.map(({ hand }) => hand.length), [4, 4]);
  assert.equal(checkpoint.state.round, opening.round);

  const restarted = createClient();
  const restored = await restarted('/api/rooms/recover', { body: { recoveryCode: checkpoint.recoveryCode } });
  assert.equal(restored.status, 200);
  const replay = await act(restarted, guest, openingRevision, moves[1]);
  assert.equal(replay.status, 409);
  assert.equal(replay.body.snapshot.revision, checkpoint.revision);
  assert.deepEqual(replay.body.snapshot.state, checkpoint.state);

  const finished = await Promise.all([host, guest].map((seat) =>
    act(restarted, seat, checkpoint.revision, { type: 'endTurn' })));
  assert.deepEqual(finished.map(({ status }) => status), [200, 200]);
  const [firstDone, nextRound] = finished.map(({ body }) => body).toSorted((a, b) => a.revision - b.revision);
  assert.equal(firstDone.state.round, opening.round);
  assert.deepEqual(firstDone.state.players.map(({ hp }) => hp), checkpoint.state.players.map(({ hp }) => hp));
  assert.equal(nextRound.state.round, opening.round + 1);
  assert.deepEqual(nextRound.state.players.map(({ hand }) => hand.length), [5, 5]);

  const oldRound = await act(restarted, host, checkpoint.revision, { type: 'endTurn' });
  assert.equal(oldRound.status, 409);
  assert.deepEqual(oldRound.body.snapshot.state, nextRound.state);
  const resumed = await readRoom(restarted, guest);
  assert.equal(resumed.body.revision, nextRound.revision);
  assert.deepEqual(resumed.body.state, nextRound.state);
});

test('concurrent public requests share one room and leave private rooms available by code', async () => {
  const request = createClient();
  const { body: privateRoom } = await request('/api/rooms', { body: {} });

  const results = await Promise.all([enterQueue(request), enterQueue(request)]);
  const [host, guest] = results.toSorted((one, other) => one.body.seat - other.body.seat);
  assert.deepEqual([host.status, guest.status], [201, 200]);
  assert.deepEqual([host.body.publicMatch, guest.body.publicMatch, privateRoom.publicMatch], [true, true, false]);
  assert.deepEqual([host.body.seat, guest.body.seat], [0, 1]);
  assert.equal(host.body.code, guest.body.code);
  assert.notEqual(host.body.code, privateRoom.code);
  assert.notEqual(host.body.token, guest.body.token);
  assert.equal(guest.body.revision, host.body.revision + 1);
  assert.deepEqual((await readRoom(request, host.body)).body.joined, [true, true]);
  const next = await enterQueue(request);
  assert.equal(next.status, 201);
  assert.notEqual(next.body.code, host.body.code);

  const privateGuest = await request(`${roomPath(privateRoom)}/join`, { body: {} });
  assert.equal(privateGuest.status, 200);
  assert.equal(privateGuest.body.code, privateRoom.code);
  assert.equal(privateGuest.body.seat, 1);
});

test('only the waiting host can cancel and a stale cancellation leaves a matched room intact', async () => {
  const request = createClient();
  const { body: abandoned } = await enterQueue(request);
  assert.equal((await cancelQueue(request, { ...abandoned, token: 'wrong' })).status, 403);
  assert.equal((await cancelQueue(request, abandoned)).status, 200);
  assert.equal((await readRoom(request, abandoned)).status, 404);

  const { body: waiting } = await enterQueue(request);
  const { body: guest } = await enterQueue(request);
  const stale = await cancelQueue(request, waiting);
  assert.equal(stale.status, 409);
  assert.equal(stale.body.snapshot.revision, guest.revision);
  assert.deepEqual(stale.body.snapshot.joined, [true, true]);
  assert.equal((await cancelQueue(request, waiting, guest.revision)).status, 409);
  assert.equal((await readRoom(request, guest)).status, 200);
});

test('only authenticated host polls extend the short public waiting lifetime', async (t) => {
  let now = 0;
  t.mock.method(Date, 'now', () => now);
  const request = createClient();
  const { body: abandoned } = await enterQueue(request);
  const { body: privateRoom } = await request('/api/rooms', { body: {} });

  now = 40000;
  assert.equal((await readRoom(request, { ...abandoned, token: 'wrong' })).status, 403);
  now = 45000;
  assert.equal((await readRoom(request, abandoned)).status, 410);
  assert.equal((await readRoom(request, privateRoom)).status, 200);

  const { body: waiting } = await enterQueue(request);
  now += 40000;
  assert.equal((await readRoom(request, waiting)).status, 200);
  now += 40000;
  const pair = await enterQueue(request);
  assert.equal(pair.status, 200);
  assert.equal(pair.body.code, waiting.code);

  now += 45000;
  assert.equal((await readRoom(request, waiting)).status, 200);
});

test('a reloaded guest can resume with the original ticket after the host restores', async (t) => {
  useRecoverySecret(t);
  const original = createClient();
  const host = (await original('/api/rooms', { body: { critterId: 'fox' } })).body;
  const { body: guest } = await original(`${roomPath(host)}/join`, { body: { critterId: 'hare' } });
  const { body: backup } = await readRoom(original, host);
  const restarted = createClient();
  t.mock.method(globalThis, 'fetch', async (path, { headers, body }) => {
    const result = await restarted(path, {
      token: headers.Authorization?.slice('Bearer '.length),
      body: body === undefined ? undefined : JSON.parse(body),
    });
    return Response.json(result.body, { status: result.status });
  });

  await assert.rejects(resumeRoom(guest.code, guest.token), { status: 404 });
  const restored = await recoverRoom(backup.recoveryCode);
  assert.equal(restored.revision, backup.revision);
  const resumed = await resumeRoom(guest.code, guest.token);
  assert.equal(resumed.seat, 1);
  assert.equal(resumed.revision, restored.revision);
  assert.deepEqual(resumed.picks, ['fox', 'hare']);
});

test('unchanged recovery codes are reused and an expired room can be restored', async (t) => {
  useRecoverySecret(t);
  let now = 1;
  t.mock.method(Date, 'now', () => now);
  const request = createClient();
  const { body: waiting } = await enterQueue(request);
  now += 40000;
  const { body: refreshed } = await readRoom(request, waiting);
  assert.equal(refreshed.revision, waiting.revision);
  assert.equal(refreshed.recoveryCode, waiting.recoveryCode);

  now += 45000;
  const restore = await request('/api/rooms/recover', { body: { recoveryCode: waiting.recoveryCode } });
  assert.equal(restore.status, 200);
  assert.equal(restore.body.code, waiting.code);
  const { body: guest } = await request(`${roomPath(waiting)}/join`, { body: { critterId: 'hare' } });
  assert.ok(guest.revision > refreshed.revision);
  const { body: matched } = await readRoom(request, waiting);
  assert.notEqual(matched.recoveryCode, restore.body.recoveryCode);
});

test('public teammates can pick and confirm their own decks on the same revision', async (t) => {
  const client = createClient();
  t.mock.method(globalThis, 'fetch', async (path, { headers, body }) => {
    const result = await client(path, {
      token: headers.Authorization?.slice('Bearer '.length),
      body: body === undefined ? undefined : JSON.parse(body),
    });
    return Response.json(result.body, { status: result.status });
  });
  const first = await findPublicMatch();
  const guest = await findPublicMatch();
  const host = await resumeRoom(first.code, first.token);
  await Promise.all([
    host.act({ type: 'select', critterId: 'fox' }),
    guest.act({ type: 'select', critterId: 'hare' }),
  ]);
  const hostDeck = host.dealtDeck;
  const guestDeck = guest.dealtDeck;
  await assert.rejects(host.act({ type: 'deck', cards: startingLibraryFor('hare') }), { status: 400 });
  await Promise.all([
    host.act({ type: 'deck' }),
    guest.act({ type: 'deck' }),
  ]);
  const ready = await resumeRoom(host.code, host.token);
  assert.deepEqual(ready.ready, [true, true]);
  const started = await ready.act({ type: 'start' });
  assert.deepEqual(started.state.players.map(({ deck }) => deck.slice(0, 13)), [hostDeck, guestDeck]);
});

test('conditional room polls are authenticated and scoped to the seat and revision', async () => {
  const request = createClient();
  const { body: host } = await request('/api/rooms', { body: {} });
  const { body: guest } = await request(`${roomPath(host)}/join`, { body: { critterId: 'hare' } });
  const response = await readRoom(request, host);
  const tag = response.headers.ETag;
  assert.ok(tag, 'host snapshot should have a validator');

  const headers = { 'if-none-match': tag };
  const unchanged = await request(roomPath(host), { token: host.token, headers });
  assert.equal(unchanged.status, 304);
  assert.equal(unchanged.body, undefined);
  assert.equal(unchanged.headers.ETag, tag);

  const wrongSeat = await request(roomPath(host), { token: guest.token, headers });
  assert.equal(wrongSeat.status, 200);
  assert.notEqual(wrongSeat.headers.ETag, tag);
  assert.equal((await request(roomPath(host), { headers })).status, 403);

  const picked = await request(`${roomPath(host)}/actions`, {
    token: guest.token, body: { revision: guest.revision, action: { type: 'deck' } },
  });
  assert.equal(picked.status, 200);
  const updated = await request(roomPath(host), { token: host.token, headers });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.revision, picked.body.revision);
  assert.notEqual(updated.headers.ETag, tag);
});

test('room recovery invalidates old validators and actions at the same revision', async (t) => {
  useRecoverySecret(t);
  const original = createClient();
  const host = (await original('/api/rooms', { body: { critterId: 'fox' } })).body;
  const path = roomPath(host);
  const previous = await readRoom(original, host);

  const restarted = createClient();
  const restored = await restarted('/api/rooms/recover', { body: { recoveryCode: host.recoveryCode } });
  assert.equal(restored.body.revision, previous.body.revision);
  const updated = await restarted(path, {
    token: host.token, headers: { 'if-none-match': previous.headers.ETag },
  });
  assert.equal(updated.status, 200);
  assert.notEqual(updated.headers.ETag, previous.headers.ETag);

  const action = { type: 'deck' };
  const stale = await restarted(`${path}/actions`, {
    token: host.token, body: { revision: host.revision, instanceId: host.instanceId, action },
  });
  assert.equal(stale.status, 409);
  assert.equal(stale.body.snapshot.instanceId, restored.body.instanceId);
  assert.equal(stale.body.snapshot.revision, restored.body.revision);

  const current = await restarted(`${path}/actions`, {
    token: host.token, body: { revision: host.revision, instanceId: restored.body.instanceId, action },
  });
  assert.equal(current.status, 200);
  assert.equal(current.body.instanceId, restored.body.instanceId);
});
