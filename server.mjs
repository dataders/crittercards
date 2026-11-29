import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { open, readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { createGunzip, gzipSync, gunzipSync } from 'node:zlib';

import { advanceDuelFlip, applyAction, botAction, createDuel, createRun, duelOpponent, replayDailyResult, COUSINS, CRITTERS, startingLibraryFor } from './game.mjs';

import { DAILY_LEVELS } from './data.mjs';

const roomLifetime = 6 * 60 * 60 * 1000;
const publicWaitLifetime = 45 * 1000;
const reconnectGrace = 20000;
const disconnectAfter = 8000;
const roomCapacity = 300;
const jsonLimit = 65536;
const cachedRecoveryCodes = new WeakMap();
const roomInstances = new WeakMap();
const codeAlphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const concurrentCombatActions = new Set(['play', 'companionStrike', 'usePotion', 'endTurn']);
const hourSoundtrackFile = 'crittercards-faster-soundtrack-one-hour.mp3';
const hourSoundtrackDownload = `/downloads/${hourSoundtrackFile}`;
const enchantedWoodsAlbum = '/assets/crittercards-enchanted-woods-album.zip';
const staticFiles = new Set([
  '/index.html', '/soundtrack.html', '/styles.css', '/app.mjs', '/game.mjs', '/transport.mjs',
  '/audio.mjs', '/solo-progress.mjs', '/combat-input.mjs', '/combat-effects.mjs', '/data.mjs', '/storage.mjs', '/view-state.mjs', '/views.mjs', '/godot-loader.mjs',
  '/assets/crittercards-soundtrack.zip', enchantedWoodsAlbum,
  '/godot-client.html', '/godot-client.css', '/godot-client.mjs', '/godot-models.mjs',
  '/tutorial.css', '/tutorial.mjs', '/release-notice.mjs',
  '/moment-tools.mjs', '/moment-tools.css', '/moments.mjs',
  ...['godot', 'godot-third-party', 'card-framework', 'card-art'].map((name) => '/godot-preview/licenses/' + name + '.txt'),
  ...['html', 'js', 'wasm', 'pck', 'png', 'icon.png', 'apple-touch-icon.png',
    'audio.worklet.js', 'audio.position.worklet.js'].map((ext) => '/godot-preview/index.' + ext),
]);
const devFiles = new Map([
  ['/dev-box/controls', 'dev-controls.html'],
  ['/dev-box.mjs', 'dev-box.mjs'],
  ['/dev-controls.mjs', 'dev-controls.mjs'],
  ['/moment-replay.html', 'moment-replay.html'],
  ['/moment-replay.mjs', 'moment-replay.mjs'],
  ['/moment-replay.css', 'moment-replay.css'],
]);
const devSessionSeconds = 8 * 60 * 60;
const assetPath = /^\/assets\/(?:[\w-]+\/)*[\w.-]+\.(?:avif|gif|ico|jpe?g|mp3|png|svg|webp|woff2)$/i;
const types = {
  avif: 'image/avif', css: 'text/css; charset=utf-8', gif: 'image/gif',
  html: 'text/html; charset=utf-8', ico: 'image/x-icon', jpeg: 'image/jpeg',
  jpg: 'image/jpeg', mjs: 'text/javascript; charset=utf-8', mp3: 'audio/mpeg', png: 'image/png',
  txt: 'text/plain; charset=utf-8', js: 'text/javascript; charset=utf-8', pck: 'application/octet-stream', wasm: 'application/wasm',
  svg: 'image/svg+xml', webp: 'image/webp', woff2: 'font/woff2', zip: 'application/zip',
};

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function sendJson(response, status, data, headers = {}) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...headers,
  });
  response.end(JSON.stringify(data));
}

async function readJson(request, limit = jsonLimit) {
  if (!/^application\/json(?:;|$)/i.test(request.headers['content-type'] ?? '')) {
    throw new RequestError(415, 'Send a JSON request.');
  }

  if (Number(request.headers['content-length']) > limit) throw new RequestError(413, 'Request is too large.');
  const chunks = [];
  let bytes = 0;
  // Leave the socket open long enough to send the 413 response, then close it.
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length;
    if (bytes > limit) throw new RequestError(413, 'Request is too large.');
    chunks.push(chunk);
  }

  let data;
  try {
    data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new RequestError(400, 'Invalid JSON.');
  }
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    throw new RequestError(400, 'Expected a JSON object.');
  }
  return data;
}

function newRoomCode(rooms) {
  let code;
  do {
    code = Array.from({ length: 6 }, () => codeAlphabet[randomInt(codeAlphabet.length)]).join('');
  } while (rooms.has(code));
  return code;
}

function isWaitingForPublicMatch(room) {
  return room.publicMatch && !room.state && !room.tokens[1] && !room.bot;
}

function isExpired(room, now) {
  const lifetime = isWaitingForPublicMatch(room) ? publicWaitLifetime : roomLifetime;
  return now - room.updatedAt >= lifetime;
}

function pruneExpiredRooms(rooms, now) {
  for (const [code, room] of rooms) {
    if (isExpired(room, now)) rooms.delete(code);
  }
}

function createRoom(rooms, { critterId, publicMatch, duel, now }) {
  const code = newRoomCode(rooms);
  const token = randomBytes(32).toString('base64url');
  const dealt = critterId ? startingLibraryFor(critterId) : null;
  const room = {
    code, tokens: [token, null], picks: [critterId, null], companions: [null, null],
    dealtDecks: [dealt, null],
    decks: [critterId && !COUSINS[critterId] ? dealt : null, null],
    state: null, revision: 0, updatedAt: now, lastSeen: [now, null], publicMatch, duel,
  };
  rooms.set(code, room);
  return { ...snapshot(room, 0), token };
}

function joinRoom(room, critterId, now) {
  if (room.tokens[1] || room.bot) throw new RequestError(409, 'This room is full.');
  if (critterId !== null) validateCritter(critterId);
  const token = randomBytes(32).toString('base64url');
  room.tokens[1] = token;
  (room.lastSeen ??= [now, null])[1] = now;
  room.picks[1] = critterId;
  room.dealtDecks[1] = critterId ? startingLibraryFor(critterId) : null;
  room.decks[1] = critterId && !COUSINS[critterId] ? room.dealtDecks[1] : null;
  room.updatedAt = now;
  room.revision += 1;
  return { ...snapshot(room, 1), token };
}

async function handleFriends(profiles, rooms, request, response, pathname) {
  if (pathname === '/api/friends' && request.method === 'POST') {
    const { name } = await readJson(request);
    if (typeof name !== 'string' || !name.trim() || name.trim().length > 24) {
      throw new RequestError(400, 'Enter a display name of 1 to 24 characters.');
    }
    if (profiles.size >= 5000) throw new RequestError(503, 'Friend profiles are temporarily full.');
    let code;
    do {
      code = Array.from({ length: 8 }, () => codeAlphabet[randomInt(codeAlphabet.length)]).join('');
    } while (profiles.has(code));
    const token = randomBytes(32).toString('base64url');
    profiles.set(code, { name: name.trim(), token, friends: new Set(), incoming: new Set(), outgoing: new Set(), invites: new Map() });
    sendJson(response, 201, { code, token });
    return;
  }
  const code = /^\/api\/friends\/([A-Z2-9]{8})$/.exec(pathname)?.[1];
  const profile = profiles.get(code);
  if (!profile) throw new RequestError(404, 'This friend profile is no longer available.');
  if (request.headers.authorization !== `Bearer ${profile.token}`) throw new RequestError(403, 'This friend profile belongs to another browser.');

  const pruneInvites = (inbox, now) => {
    for (const [sender, invite] of inbox) {
      const room = rooms.get(invite.roomCode);
      if (!room || isExpired(room, now) || room.tokens[1] || now >= invite.expires) inbox.delete(sender);
    }
  };
  let joinedRoom;
  if (request.method === 'POST') {
    const { action, target, roomCode, roomToken } = await readJson(request);
    const now = Date.now();
    pruneInvites(profile.invites, now);
    const other = profiles.get(target);
    if (!other || target === code) throw new RequestError(400, 'Enter another player’s friend code.');
    if (action === 'invite') {
      if (!profile.friends.has(target)) throw new RequestError(403, 'You can only invite friends.');
      pruneInvites(other.invites, now);
      if (!other.invites.has(code) && other.invites.size >= 20) throw new RequestError(409, 'This friend has too many duel invites.');
      let room = rooms.get(roomCode);
      if (roomCode !== undefined) {
        if (!room || isExpired(room, now) || !room.duel || room.publicMatch || room.tokens[0] !== roomToken || room.tokens[1]) {
          throw new RequestError(409, 'Start a private duel room before inviting your friend.');
        }
      } else {
        pruneExpiredRooms(rooms, now);
        if (rooms.size >= roomCapacity) throw new RequestError(503, 'All rooms are currently in use.');
        joinedRoom = createRoom(rooms, { critterId: null, publicMatch: false, duel: true, now });
        room = rooms.get(joinedRoom.code);
      }
      other.invites.set(code, { roomCode: room.code, expires: now + 10 * 60 * 1000 });
    } else if (action === 'joinInvite' || action === 'declineInvite') {
      const invite = profile.invites.get(target);
      if (!invite) throw new RequestError(409, 'That duel invite expired or the room is full.');
      if (action === 'joinInvite') joinedRoom = joinRoom(rooms.get(invite.roomCode), null, now);
      profile.invites.delete(target);
    } else if (action === 'request') {
      if (profile.friends.has(target)) throw new RequestError(409, 'You are already friends.');
      if (profile.incoming.has(target)) throw new RequestError(409, 'This player has already sent you a request. Accept it below.');
      if (profile.outgoing.size >= 30 || other.incoming.size >= 30) throw new RequestError(409, 'Too many pending friend requests.');
      profile.outgoing.add(target);
      other.incoming.add(code);
    } else if (action === 'accept' || action === 'decline') {
      if (!profile.incoming.has(target)) throw new RequestError(409, 'That friend request is no longer pending.');
      if (action === 'accept') {
        if (profile.friends.size >= 100 || other.friends.size >= 100) throw new RequestError(409, 'One of the friend lists is full.');
        profile.friends.add(target);
        other.friends.add(code);
      }
      profile.incoming.delete(target);
      other.outgoing.delete(code);
    } else if (action === 'cancel') {
      profile.outgoing.delete(target);
      other.incoming.delete(code);
    } else {
      throw new RequestError(400, 'Choose a friend action.');
    }
  } else if (request.method !== 'GET') {
    throw new RequestError(405, 'Method not allowed.');
  }
  pruneInvites(profile.invites, Date.now());
  const list = (codes) => [...codes].map((friendCode) => ({ code: friendCode, name: profiles.get(friendCode).name }));
  sendJson(response, 200, {
    code, name: profile.name, friends: list(profile.friends), incoming: list(profile.incoming), outgoing: list(profile.outgoing),
    gameInvites: list(profile.invites.keys()),
    ...(joinedRoom ? { room: joinedRoom } : {}),
  });
}

function signedRecoveryCode(room) {
  const secret = process.env.ROOM_RECOVERY_SECRET;
  if (!secret) return undefined;
  const cached = cachedRecoveryCodes.get(room);
  if (cached?.revision === room.revision && cached.secret === secret) return cached.code;
  const payload = gzipSync(JSON.stringify(room)).toString('base64url');
  const signature = createHmac('sha256', secret).update(payload).digest('base64url');
  const code = `CR2-${payload}.${signature}`;
  cachedRecoveryCodes.set(room, { revision: room.revision, secret, code });
  return code;
}

function roomInstanceId(room) {
  if (!roomInstances.has(room)) roomInstances.set(room, randomBytes(12).toString('base64url'));
  return roomInstances.get(room);
}

function snapshot(room, seat) {
  const state = room.duel && room.state ? {
    ...room.state,
    seed: undefined,
    duelStats: room.state.phase === 'duelResult' ? room.state.duelStats : undefined,
    enemies: [duelOpponent(room.state, seat)],
    players: room.state.players.map((player, index) => index === seat ? player : {
      ...player, hand: [], deck: [], drawPile: [], discardPile: [],
    }),
  } : room.state;
  return {
    code: room.code,
    seat,
    state,
    revision: room.revision,
    instanceId: roomInstanceId(room),
    publicMatch: room.publicMatch,
    duel: room.duel === true,
    joined: [true, Boolean(room.tokens[1] || room.bot)],
    bot: room.bot === true,
    ...(room.duel ? {
      balanced: room.balanced === true, bestOfThree: room.bestOfThree === true,
      seriesScore: room.bestOfThree ? seriesScore(room) : null,
      seriesRecap: room.bestOfThree ? seriesRecap(room) : null,
      searchingWithBot: Boolean(room.searchWithBot),
      humanReady: Boolean(room.waitingHuman),
      waitingForHost: false,
      serverNow: Date.now(),
    } : {}),
    picks: room.picks,
    companions: room.companions,
    deck: room.decks[seat],
    dealtDeck: room.dealtDecks[seat],
    ready: room.decks.map(Boolean),
    ...(room.state?.phase === 'duelResult' ? { rematch: room.rematch ?? [null, null] } : {}),
    ...(seat === 0 && !room.duel && process.env.ROOM_RECOVERY_SECRET ? { recoveryCode: signedRecoveryCode(room) } : {}),
  };
}

function recoverRoom(rooms, recoveryCode) {
  const secret = process.env.ROOM_RECOVERY_SECRET;
  if (!secret) throw new RequestError(503, 'Room recovery is unavailable.');
  const parts = typeof recoveryCode === 'string' && /^CR2-([\w-]+)\.([\w-]{43})$/.exec(recoveryCode);
  if (!parts) throw new RequestError(400, 'Invalid recovery code.');
  const expected = createHmac('sha256', secret).update(parts[1]).digest();
  const received = Buffer.from(parts[2], 'base64url');
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) throw new RequestError(400, 'Invalid recovery code.');
  let room;
  try { room = JSON.parse(gunzipSync(Buffer.from(parts[1], 'base64url'), { maxOutputLength: 262144 }).toString('utf8')); }
  catch { throw new RequestError(400, 'Invalid recovery code.'); }
  if (!room || !/^[A-Z2-9]{6}$/.test(room.code) || !Array.isArray(room.tokens) || room.tokens.length !== 2 ||
      typeof room.tokens[0] !== 'string' || !room.tokens.every((token) => token === null || /^[\w-]{43}$/.test(token)) ||
      !Array.isArray(room.picks) || !Array.isArray(room.decks) || !Array.isArray(room.companions) ||
      !Number.isSafeInteger(room.revision) || room.revision < 0 || (room.state !== null && typeof room.state !== 'object')) {
    throw new RequestError(400, 'Invalid recovery code.');
  }
  const now = Date.now();
  if (!Number.isSafeInteger(room.updatedAt) || room.updatedAt < 0 || room.updatedAt > now) {
    throw new RequestError(400, 'This recovery code has an invalid timestamp. Use a newer code or start a new room.');
  }
  if (now - room.updatedAt >= roomLifetime) {
    throw new RequestError(410, 'This recovery code has expired. Use a new code or start a new room.');
  }
  pruneExpiredRooms(rooms, now);
  if (rooms.has(room.code)) throw new RequestError(409, 'This room is already active.');
  if (rooms.size >= roomCapacity) throw new RequestError(503, 'All rooms are currently in use.');
  room.dealtDecks ??= room.picks.map((pick, seat) => room.decks[seat] ?? (pick ? startingLibraryFor(pick) : null));
  room.updatedAt = now;
  rooms.set(room.code, room);
  return { ...snapshot(room, 0), token: room.tokens[0] };
}

function authenticate(room, request) {
  const authorization = request.headers.authorization ?? '';
  const seat = room.tokens.findIndex((token) => token && authorization === `Bearer ${token}`);
  if (seat < 0) throw new RequestError(403, 'This seat link is no longer valid.');
  return seat;
}

function validateCritter(critterId) {
  if (typeof critterId !== 'string' || !Object.hasOwn(CRITTERS, critterId)) {
    throw new RequestError(400, 'Choose an available critter.');
  }
}

function seriesScore(room) {
  const score = [...(room.seriesWins ?? [0, 0])];
  if (room.state?.phase === 'duelResult') score[room.state.winner] += 1;
  return score;
}

function seriesRecap(room) {
  const recap = [...(room.seriesGames ?? [])];
  if (room.state?.phase === 'duelResult') {
    const { winner, players } = room.state;
    recap.push({ winner, fighters: players.map(({ critterId, hp, maxHp }) => ({ critterId, hp, maxHp })) });
  }
  return recap;
}

function waitingHumanSnapshot(room) {
  return { code: room.code, seat: 1, state: null, revision: room.revision, instanceId: roomInstanceId(room), duel: true,
    publicMatch: true, waitingForHost: true, joined: [true, true], picks: [null, null] };
}

function startDuel(room) {
  room.state = createDuel([...room.picks], randomBytes(4).readUInt32LE(), room.decks, room.companions, Date.now(), {
    firstSeat: room.seriesNextFirst, balanced: room.balanced === true,
  });
  room.state.runId = randomBytes(16).toString('hex');
  room.graceUsed = [false, false];
  delete room.rematch;
}

function takeAction(room, seat, action) {
  if (!action || typeof action !== 'object' || Array.isArray(action)) {
    throw new RequestError(400, 'Choose an action.');
  }

  if (['acceptHuman', 'stopBotSearch'].includes(action.type)) {
    if (seat !== 0 || !room.bot || !room.searchWithBot) throw new RequestError(409, 'The bot queue is closed.');
    const opponent = room.waitingHuman;
    if (action.type === 'acceptHuman' && !opponent) throw new RequestError(409, 'That opponent is no longer waiting.');
    room.searchWithBot = false;
    delete room.waitingHuman;
    if (action.type === 'acceptHuman') {
      room.bot = false;
      room.tokens[1] = opponent.token;
      room.lastSeen[1] = opponent.lastSeen;
      room.picks[1] = null;
      room.dealtDecks[1] = null;
      room.decks[1] = null;
      room.state = null;
      delete room.rematch;
    }
    return;
  }

  if (room.state) {
    if (action.type === 'rematch') {
      if (room.state.phase !== 'duelResult' || !['keep', 'change'].includes(action.choice)) {
        throw new RequestError(400, 'Choose a rematch option after the duel.');
      }
      room.rematch ??= [null, room.bot ? 'keep' : null];
      room.rematch[seat] = action.choice;
      if (!room.rematch.every(Boolean)) return;
      if (room.bestOfThree) {
        const score = seriesScore(room);
        room.seriesWins = score.includes(2) ? [0, 0] : score;
        room.seriesGames = score.includes(2) ? [] : seriesRecap(room);
        room.seriesNextFirst = score.includes(2) ? undefined : 1 - room.state.firstSeat;
      }
      if (room.rematch.every((choice) => choice === 'keep')) {
        startDuel(room);
      } else {
        for (const [index, choice] of room.rematch.entries()) {
          if (choice === 'change') {
            for (const field of ['picks', 'companions', 'dealtDecks', 'decks']) room[field][index] = null;
          }
        }
        room.state = null;
        delete room.rematch;
      }
      return;
    }
    try {
      room.state = applyAction(room.state, { ...action, player: seat });
    } catch (error) {
      throw new RequestError(400, error.message);
    }
    return;
  }

  if (action.type === 'duelOptions') {
    if (!room.duel || seat !== 0 || room.publicMatch || room.seriesWins?.some(Boolean) ||
        typeof action.balanced !== 'boolean' || typeof action.bestOfThree !== 'boolean') {
      throw new RequestError(400, 'Only the friend-room host can set duel options before a series.');
    }
    room.balanced = action.balanced;
    room.bestOfThree = action.bestOfThree;
    return;
  }

  if (action.type === 'addBot') {
    if (seat !== 0 || !isWaitingForPublicMatch(room)) throw new RequestError(409, 'This room is no longer waiting for a public match.');
    const pick = room.picks[0] === 'fox' ? 'hare' : 'fox';
    room.picks[1] = pick;
    room.dealtDecks[1] = startingLibraryFor(pick);
    room.decks[1] = room.dealtDecks[1];
    room.bot = true;
    room.searchWithBot = room.duel;
    return;
  }

  if (action.type === 'select') {
    validateCritter(action.critterId);
    if (room.picks[seat] !== action.critterId || !room.dealtDecks[seat]) {
      room.dealtDecks[seat] = startingLibraryFor(action.critterId);
    }
    room.picks[seat] = action.critterId;
    room.companions[seat] = null;
    room.decks[seat] = null;
    return;
  }

  if (action.type === 'companion') {
    if (!Object.hasOwn(COUSINS, room.picks[seat] ?? '')) throw new RequestError(400, 'Choose a cousin first.');
    validateCritter(action.companionId);
    if (!CRITTERS[action.companionId].animal) throw new RequestError(400, 'Choose an animal companion.');
    room.companions[seat] = action.companionId;
    room.decks[seat] = null;
    return;
  }

  if (action.type === 'deck') {
    if (!room.picks[seat]) throw new RequestError(409, 'Choose your creature first.');
    if (COUSINS[room.picks[seat]] && !room.companions[seat]) throw new RequestError(409, 'Choose an animal companion first.');
    if (action.cards !== undefined) throw new RequestError(400, 'Starting cards are assigned by character.');
    room.decks[seat] = room.dealtDecks[seat];
    return;
  }

  if (action.type !== 'start') throw new RequestError(400, 'Start the expedition first.');
  if (seat !== 0) throw new RequestError(403, 'The host starts the expedition.');
  if (room.picks.some((pick) => pick === null)) {
    throw new RequestError(409, 'Both players need to choose a critter.');
  }
  if (!room.decks.every(Boolean)) throw new RequestError(409, 'Both players need to confirm their decks.');
  if (room.picks.some((pick, index) => COUSINS[pick] && !room.companions[index])) throw new RequestError(409, 'Each cousin needs an animal companion.');
  if (room.duel) {
    startDuel(room);
  } else {
    room.state = createRun([...room.picks], randomBytes(4).readUInt32LE(), room.decks, room.companions, { simultaneous: true, shortCampaign: true });
  }
}

function canApplyConcurrentCombatAction(room, seat, { action, revision }) {
  return room.state?.simultaneous === true && room.state.phase === 'combat' &&
    concurrentCombatActions.has(action?.type) && Number.isSafeInteger(revision) &&
    revision < room.revision && revision >= (room.combatRevisions?.[seat] ?? room.revision);
}

function recordCombatRevision(room, seat, previous) {
  if (!room.state?.simultaneous || room.state.phase !== 'combat') return;
  if (!room.combatRevisions || previous?.phase !== 'combat' || previous.round !== room.state.round) {
    // A new hand invalidates requests based on any earlier round for either seat.
    room.combatRevisions = room.tokens.map(() => room.revision);
  } else {
    // A partner's move can leave the actor's hand valid at an older revision.
    room.combatRevisions[seat] = room.revision;
  }
}

function advanceBot(room, now) {
  if (!room.bot || !room.state || now < (room.nextBotMoveAt ?? 0)) return;
  const action = botAction(room.state, 1);
  if (!action) return;
  const previous = room.state;
  room.state = applyAction(previous, action);
  updateDuelClock(room, previous, now);
  room.revision += 1;
  room.updatedAt = now;
  room.nextBotMoveAt = now + 600;
  recordCombatRevision(room, 1, previous);
}

function updateDuelClock(room, previous, now) {
  if (room.duel && room.state?.phase === 'combat' &&
      (previous?.phase !== 'combat' || previous.activePlayer !== room.state.activePlayer)) {
    room.state.turnDeadline = now + 60000;
    delete room.state.reconnectUntil;
  }
}

function advanceDuelClock(room, now) {
  const state = room.state;
  if (!room.duel || state?.phase !== 'combat' || now < state.turnDeadline) return;
  const seat = state.activePlayer;
  if (!(room.bot && seat === 1) && !room.graceUsed[seat] &&
      now - room.lastSeen[seat] >= disconnectAfter && now < state.turnDeadline + reconnectGrace) {
    room.graceUsed[seat] = true;
    state.turnDeadline += reconnectGrace;
    state.reconnectUntil = state.turnDeadline;
  } else {
    room.state = applyAction(state, { type: 'endTurn', player: seat });
    const name = CRITTERS[state.players[seat].critterId].name;
    room.state.log = [`${name} ran out of time. Their turn ended.`, ...room.state.log.slice(0, 11)];
    updateDuelClock(room, state, now);
  }
  room.revision += 1;
  room.updatedAt = now;
}

function loadDailyBoard(file) {
  if (file) {
    try {
      const { day, entries, allTime } = JSON.parse(readFileSync(file, 'utf8'));
      const capScores = (scores) => scores.map(([member, entry]) =>
        [member, { ...entry, levels: Math.min(entry.levels, DAILY_LEVELS) }]);
      return {
        day, entries: new Map(capScores(entries)), file,
        allTime: new Map(capScores(allTime ?? entries.map(([member, entry]) => [member, { ...entry, date: day }]))),
      };
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  return { day: null, entries: new Map(), allTime: new Map(), file };
}

function rankLeaderboard(entries) {
  return [...entries].sort(([, a], [, b]) =>
    b.levels - a.levels || (a.date ?? '').localeCompare(b.date ?? '') || a.name.localeCompare(b.name));
}

async function handleDailyBoard(board, request, response, allTime) {
  const submission = request.method === 'POST' ? await readJson(request, 384 * 1024) : null;
  const day = new Date().toISOString().slice(0, 10);
  if (board.day !== day) {
    board.day = day;
    board.entries.clear();
  }
  if (request.method === 'POST') {
    const { date, name, actions, member } = submission;
    if (date !== day || typeof name !== 'string' || !name.trim() || name.trim().length > 24 ||
        typeof member !== 'string' || !/^[\da-f-]{36}$/i.test(member)) {
      throw new RequestError(400, 'Enter a name and submit a score from today’s challenge.');
    }
    let levels;
    try { levels = replayDailyResult(date, actions); }
    catch { throw new RequestError(400, 'This daily result could not be verified. Finish a new daily run and try again.'); }
    const previous = board.entries.get(member);
    const entries = new Map(board.entries).set(member, { name: name.trim(), levels: Math.max(levels, previous?.levels ?? 0) });
    const ranked = rankLeaderboard(entries).slice(0, 1000);
    const best = new Map(board.allTime);
    const previousBest = best.get(member);
    if (!previousBest || levels > previousBest.levels) best.set(member, { name: name.trim(), levels, date });
    const bestRanked = rankLeaderboard(best).slice(0, 1000);
    if (board.file) {
      const temp = board.file + '.tmp';
      writeFileSync(temp, JSON.stringify({ day, entries: ranked, allTime: bestRanked }), { mode: 0o600 });
      renameSync(temp, board.file);
    }
    board.entries = new Map(ranked);
    board.allTime = new Map(bestRanked);
  } else if (request.method !== 'GET') {
    throw new RequestError(405, 'Method not allowed.');
  }
  const ranked = rankLeaderboard(allTime ? board.allTime : board.entries);
  sendJson(response, 200, { day, entries: ranked.slice(0, 100).map(([, entry]) => entry) });
}

async function serveStatic(request, response, pathname) {
  const download = pathname === hourSoundtrackDownload;
  const landing = { '/': '/index.html', '/godot': '/index.html', '/classic': '/index.html', '/godot-preview/': '/godot-preview/index.html' };
  const path = download ? `/assets/${hourSoundtrackFile}` : landing[pathname] ?? pathname;
  if (!['GET', 'HEAD'].includes(request.method) || (!staticFiles.has(path) && !assetPath.test(path))) {
    throw new RequestError(404, 'Page not found.');
  }

  const compressedWasm = path === '/godot-preview/index.wasm';
  const gzipAccepted = /(?:^|,)\s*gzip\s*(?:,|$)/i.test(request.headers['accept-encoding'] ?? '');
  let file;
  try {
    file = await open(new URL(`.${path}${compressedWasm ? '.gz' : ''}`, import.meta.url), 'r');
    const details = await file.stat();
    if (!details.isFile()) throw new RequestError(404, 'Page not found.');
    const { size } = details;
    const etag = `W/"${size.toString(16)}-${Math.trunc(details.mtimeMs).toString(16)}"`;
    const lastModified = details.mtime.toUTCString();
    const headers = {
      'Content-Type': types[path.split('.').at(-1).toLowerCase()],
      'Content-Length': size,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-cache',
      ETag: etag,
      'Last-Modified': lastModified,
      'Accept-Ranges': 'bytes',
    };
    if (compressedWasm) {
      delete headers['Accept-Ranges'];
      headers.Vary = 'Accept-Encoding';
      if (gzipAccepted) headers['Content-Encoding'] = 'gzip';
      else {
        delete headers['Content-Length'];
        delete headers.ETag;
      }
    }
    if (download || path === enchantedWoodsAlbum) {
      headers['Content-Disposition'] = `attachment; filename="${path.split('/').at(-1)}"`;
    }
    const validators = request.headers['if-none-match']?.split(',').map((value) => value.trim().replace(/^W\//, ''));
    if (headers.ETag && validators?.some((value) => value === '*' || value === etag.slice(2))) {
      delete headers['Content-Length'];
      response.writeHead(304, headers).end();
      return;
    }

    if (compressedWasm) {
      response.writeHead(200, headers);
      if (request.method === 'HEAD') response.end();
      else if (gzipAccepted) await pipeline(file.createReadStream(), response);
      else await pipeline(file.createReadStream(), createGunzip(), response);
      return;
    }
    const ifRange = request.headers['if-range'];
    const range = request.method === 'GET' && (!ifRange || ifRange === lastModified) &&
      /^bytes=(\d*)-(\d*)$/.exec(request.headers.range ?? '');
    let status = 200;
    let byteRange;
    if (range && (range[1] || range[2])) {
      const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
      const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
      if (start > end) {
        response.writeHead(416, { ...headers, 'Content-Range': `bytes */${size}`, 'Content-Length': 0 }).end();
        return;
      }
      status = 206;
      byteRange = { start, end };
      headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
      headers['Content-Length'] = end - start + 1;
    }
    response.writeHead(status, headers);
    if (request.method === 'HEAD') response.end();
    else await pipeline(file.createReadStream(byteRange), response);
  } catch (error) {
    if (error.code === 'ENOENT') throw new RequestError(404, 'Page not found.');
    if (!response.destroyed) throw error;
  } finally {
    await file?.close();
  }
}

async function serveDevFile(request, response, filename, status = 200) {
  if (!['GET', 'HEAD'].includes(request.method)) throw new RequestError(405, 'Method not allowed.');
  const content = await readFile(new URL(filename, import.meta.url));
  response.writeHead(status, {
    'Content-Type': types[filename.split('.').at(-1)],
    'Content-Length': content.length,
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN',
    'Referrer-Policy': 'no-referrer',
    Vary: 'Cookie',
  });
  response.end(request.method === 'HEAD' ? undefined : content);
}

export function createGameServer({ leaderboardFile = process.env.CRITTERCARDS_LEADERBOARD_FILE } = {}) {
  const rooms = new Map();
  const friendProfiles = new Map();
  const dailyBoard = loadDailyBoard(leaderboardFile);
  const devPassword = process.env.CRITTERCARDS_DEV_PASSWORD;
  const onRender = process.env.RENDER === 'true';
  const renderHostname = process.env.RENDER_EXTERNAL_HOSTNAME;
  const devSessions = new Map();
  const sessionCookie = (token, maxAge) =>
    `crittercards_dev=${token}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Strict${onRender ? '; Secure' : ''}`;
  const release = process.env.RENDER_GIT_COMMIT || 'local';
  let devFailures = 0;
  let devRetryAt = 0;
  const digest = (value) => createHash('sha256').update(value).digest();

  return createServer({ requestTimeout: 10000 }, async (request, response) => {
    try {
      const { pathname } = new URL(request.url, 'http://localhost');
      if (pathname === '/api/build' && request.method === 'GET') {
        const commit = process.env.RENDER_GIT_COMMIT;
        sendJson(response, 200, { build: /^[a-f0-9]{40}$/i.test(commit ?? '') ? commit : null }, { 'Cache-Control': 'no-store' });
        return;
      }
      if (pathname === '/dev-box' || pathname.startsWith('/dev-box/') || devFiles.has(pathname)) {
        const localHost = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(request.headers.host ?? '');
        const localAddress = ['127.0.0.1', '::ffff:127.0.0.1', '::1'].includes(request.socket.remoteAddress);
        const allowedHost = onRender
          ? Boolean(renderHostname && request.headers.host === renderHostname)
          : localHost && localAddress;
        if (!devPassword || !allowedHost) throw new RequestError(404, 'Page not found.');

        const token = /(?:^|;\s*)crittercards_dev=([a-zA-Z0-9_-]{43})(?:;|$)/.exec(request.headers.cookie ?? '')?.[1];
        const now = Date.now();
        const authenticated = (devSessions.get(token) ?? 0) > now;
        if (pathname === '/dev-box/available' && request.method === 'GET') {
          sendJson(response, 200, { available: true, authenticated }, { Vary: 'Cookie' });
          return;
        }
        if (pathname === '/dev-box/login' || pathname === '/dev-box/logout') {
          const protocol = onRender ? 'https' : 'http';
          if (request.method !== 'POST' || request.headers.origin !== `${protocol}://${request.headers.host}`) {
            throw new RequestError(403, 'Open Dev Box from the game menu.');
          }
          if (pathname === '/dev-box/logout') {
            devSessions.delete(token);
            sendJson(response, 200, { ok: true }, { 'Set-Cookie': sessionCookie('', 0) });
            return;
          }
          const { password } = await readJson(request);
          if (now >= devRetryAt) {
            devFailures = 0;
            devRetryAt = now + 300000;
          }
          if (devFailures >= 5) throw new RequestError(429, 'Too many attempts. Try again in a few minutes.');
          if (typeof password !== 'string' || !timingSafeEqual(digest(password), digest(devPassword))) {
            devFailures++;
            throw new RequestError(401, 'Incorrect password.');
          }
          for (const [id, expires] of devSessions) {
            if (now >= expires) devSessions.delete(id);
          }
          devSessions.delete(token);
          if (devSessions.size >= 500) devSessions.delete(devSessions.keys().next().value);
          const next = randomBytes(32).toString('base64url');
          devSessions.set(next, now + devSessionSeconds * 1000);
          sendJson(response, 200, { ok: true }, { 'Set-Cookie': sessionCookie(next, devSessionSeconds) });
          return;
        }
        if (pathname === '/dev-box' && ['GET', 'HEAD'].includes(request.method)) {
          if (authenticated) {
            response.writeHead(302, { Location: '/?dev-box', 'Cache-Control': 'private, no-store', Vary: 'Cookie' }).end();
          } else {
            await serveDevFile(request, response, 'dev-login.html');
          }
          return;
        }
        if (devFiles.has(pathname)) {
          if (!authenticated && pathname === '/moment-replay.html') {
            await serveDevFile(request, response, 'dev-login.html', 401);
            return;
          }
          if (!authenticated) throw new RequestError(401, 'Sign in to Dev Box first.');
          await serveDevFile(request, response, devFiles.get(pathname));
          return;
        }
        throw new RequestError(404, 'Page not found.');
      }
      if (pathname === '/release.mjs' && request.method === 'GET') {
        response.writeHead(200, {
          'Content-Type': 'text/javascript; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        }).end(`import { watchForRelease } from '/release-notice.mjs'; watchForRelease(${JSON.stringify(release)});`);
        return;
      }
      if (pathname === '/api/version' && request.method === 'GET') {
        sendJson(response, 200, { release });
        return;
      }
      if (!pathname.startsWith('/api/')) {
        await serveStatic(request, response, pathname);
        return;
      }
      if (pathname === '/api/friends' || pathname.startsWith('/api/friends/')) {
        await handleFriends(friendProfiles, rooms, request, response, pathname);
        return;
      }

      if (pathname === '/api/daily-leaderboard' || pathname === '/api/all-time-leaderboard') {
        await handleDailyBoard(dailyBoard, request, response, pathname === '/api/all-time-leaderboard');
        return;
      }
      const publicMatch = pathname === '/api/matchmaking';
      if (request.method === 'POST' && pathname === '/api/rooms/recover') {
        const { recoveryCode } = await readJson(request);
        sendJson(response, 200, recoverRoom(rooms, recoveryCode));
        return;
      }
      if (request.method === 'POST' && (pathname === '/api/rooms' || publicMatch)) {
        const { critterId = null, duel = false } = await readJson(request);
        if (typeof duel !== 'boolean') throw new RequestError(400, 'Choose a valid match mode.');
        if (critterId !== null) validateCritter(critterId);

        const now = Date.now();
        pruneExpiredRooms(rooms, now);
        if (publicMatch) {
          const waitingRoom = [...rooms.values()].find((room) =>
            isWaitingForPublicMatch(room) && (room.duel === true) === duel);
          if (waitingRoom) {
            sendJson(response, 200, joinRoom(waitingRoom, critterId, now));
            return;
          }
          const botRoom = duel && [...rooms.values()].find((room) =>
            room.bot && room.searchWithBot && !room.waitingHuman && now - room.lastSeen[0] < disconnectAfter);
          if (botRoom) {
            const token = randomBytes(32).toString('base64url');
            botRoom.waitingHuman = { token, lastSeen: now };
            botRoom.revision += 1;
            sendJson(response, 200, { ...waitingHumanSnapshot(botRoom), token });
            return;
          }
        }
        if (rooms.size >= roomCapacity) throw new RequestError(503, 'All rooms are currently in use.');

        sendJson(response, 201, createRoom(rooms, { critterId, publicMatch, duel, now }));
        return;
      }

      const route = /^\/api\/rooms\/([A-Z2-9]{6})(?:\/(join|actions|invite))?$/.exec(pathname);
      if (!route) throw new RequestError(404, 'Room not found.');

      const [, code, operation] = route;
      const isPost = request.method === 'POST' && ['join', 'actions'].includes(operation);
      if (!isPost && !(request.method === 'GET' && (!operation || operation === 'invite'))) {
        throw new RequestError(405, 'Method not allowed.');
      }
      const body = isPost ? await readJson(request) : null;
      const room = rooms.get(code);
      if (!room) throw new RequestError(404, 'Room not found.');
      const now = Date.now();
      if (isExpired(room, now)) {
        rooms.delete(code);
        throw new RequestError(410, 'This room has expired.');
      }

      if (operation === 'invite') {
        sendJson(response, 200, { duel: room.duel === true, full: Boolean(room.tokens[1] || room.bot) });
        return;
      }
      if (operation === 'join') {
        sendJson(response, 200, joinRoom(room, body.critterId ?? null, now));
        return;
      }

      if (room.waitingHuman && (now - room.waitingHuman.lastSeen >= publicWaitLifetime ||
          now - room.lastSeen[0] >= publicWaitLifetime)) {
        delete room.waitingHuman;
        room.revision += 1;
      }
      if (room.waitingHuman && request.headers.authorization === `Bearer ${room.waitingHuman.token}`) {
        if (operation === 'actions') {
          if (body.action?.type !== 'leaveBotWait') throw new RequestError(409, 'Wait for the other player to accept.');
          delete room.waitingHuman;
          room.revision += 1;
        } else {
          room.waitingHuman.lastSeen = now;
        }
        sendJson(response, 200, waitingHumanSnapshot(room));
        return;
      }
      const seat = authenticate(room, request);
      advanceDuelClock(room, now);
      (room.lastSeen ??= [null, null])[seat] = now;
      const currentState = advanceDuelFlip(room.state, now);
      if (currentState !== room.state) {
        const previous = room.state;
        room.state = currentState;
        updateDuelClock(room, previous, now);
        room.revision += 1;
        room.updatedAt = now;
        if (room.bot) room.nextBotMoveAt = now + 600;
      }
      if (operation === 'actions') {
        const changedInstance = body.instanceId !== undefined && body.instanceId !== roomInstanceId(room);
        const staleRevision = body.revision !== room.revision && !canApplyConcurrentCombatAction(room, seat, body);
        if (changedInstance || staleRevision) {
          sendJson(response, 409, { message: 'The room changed. Review the update and try again.', snapshot: snapshot(room, seat) });
          return;
        }
        if (body.action?.type === 'cancelMatch') {
          if (seat !== 0 || !isWaitingForPublicMatch(room)) {
            throw new RequestError(409, 'This room is no longer waiting for a public match.');
          }
          rooms.delete(code);
          sendJson(response, 200, snapshot(room, seat));
          return;
        }
        const previous = room.state;
        takeAction(room, seat, body.action);
        updateDuelClock(room, previous, now);
        room.updatedAt = now;
        room.revision += 1;
        recordCombatRevision(room, seat, previous);
      } else {
        if (seat === 0 && isWaitingForPublicMatch(room)) room.updatedAt = now;
        advanceBot(room, now);
      }
      if (request.method === 'GET' && !room.duel) {
        const etag = `W/"${room.code}:${seat}:${roomInstanceId(room)}:${room.revision}"`;
        if (request.headers['if-none-match'] === etag) {
          response.writeHead(304, { ETag: etag, 'Cache-Control': 'no-store' });
          response.end();
          return;
        }
        sendJson(response, 200, snapshot(room, seat), { ETag: etag });
        return;
      }
      sendJson(response, 200, snapshot(room, seat));
    } catch (error) {
      if (response.destroyed) return;
      if (error instanceof RequestError) {
        const headers = error.status === 413 ? { Connection: 'close' } : {};
        sendJson(response, error.status, { message: error.message }, headers);
        return;
      }
      console.error(error);
      sendJson(response, 500, { message: 'The room server encountered an error.' });
    }
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT ?? process.argv[2] ?? 4173);
  const host = process.env.HOST ?? (process.env.RENDER === 'true' ? '0.0.0.0' : '127.0.0.1');
  const server = createGameServer();
  server.listen(port, host, () => {
    const address = server.address();
    const urlHost = address.family === 'IPv6' ? `[${address.address}]` : address.address;
    console.log(`Crittercards is running at http://${urlHost}:${address.port}`);
  });
}
