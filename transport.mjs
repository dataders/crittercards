const pollDelay = 800;

export function isUnavailableRoomError(error) {
  return error.status === 404 || error.status === 410;
}

export function isTerminalRoomError(error) {
  return error.status === 403 || isUnavailableRoomError(error);
}

async function request(path, { method = 'GET', token, data, poll = false, etag } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (data !== undefined) headers['Content-Type'] = 'application/json';
  if (etag) headers['If-None-Match'] = etag;

  const response = await fetch(path, {
    method,
    headers,
    body: data === undefined ? undefined : JSON.stringify(data),
    signal: AbortSignal.timeout(10000),
  });
  if (poll && etag && response.status === 304) return { snapshot: null, etag };
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload) {
    const error = new Error(payload?.message ?? 'The room server is unavailable.');
    error.status = response.status;
    error.snapshot = payload?.snapshot;
    throw error;
  }
  return poll ? { snapshot: payload, etag: response.headers.get('etag') } : payload;
}

function roomPath(code) {
  return `/api/rooms/${encodeURIComponent(String(code).trim().toUpperCase())}`;
}

function canRetryDraft(before, after, seat) {
  if (before?.phase !== 'reward' || after?.phase !== 'reward' ||
      before.runId !== after.runId || before.encounter !== after.encounter ||
      before.eliteReward !== after.eliteReward || before.hardReward !== after.hardReward) return false;
  const other = 1 - seat;
  return !before.rewardPicks[seat] && !after.rewardPicks[seat] &&
    !before.rewardPicks[other] && Boolean(after.rewardPicks[other]) &&
    JSON.stringify(before.rewardOptions[seat]) === JSON.stringify(after.rewardOptions[seat]);
}

function canRetryCamp(before, after, seat) {
  if (before?.phase !== 'camp' || after?.phase !== 'camp' ||
      before.runId !== after.runId || before.encounter !== after.encounter) return false;
  const other = 1 - seat;
  return !before.campChoices[seat] && !after.campChoices[seat] &&
    !before.campChoices[other] && Boolean(after.campChoices[other]);
}

function connect(data) {
  const { token, ...initial } = data;
  const path = roomPath(initial.code);
  let subscription;
  let latest = initial;

  const room = {
    ...initial,
    clockOffset: initial.serverNow === undefined ? 0 : initial.serverNow - Date.now(),
    token,
    async act(action, onApplied) {
      const before = latest;
      const seat = before.seat;
      const setupAction = ['select', 'companion', 'deck'].includes(action.type);
      for (let attempt = 0; ; attempt += 1) {
        const { revision, instanceId, state } = latest;
        try {
          const snapshot = await request(`${path}/actions`, {
            method: 'POST', token, data: { action, revision, instanceId },
          });
          accept(snapshot, instanceId);
          // Simultaneous moves may share a starting revision. Only attribute an
          // action when its exact predecessor and current result are both known.
          if (onApplied && state && !state.duel && latest.state && latest.instanceId === instanceId &&
              snapshot.instanceId === instanceId && snapshot.revision === revision + 1 && latest.revision === snapshot.revision) {
            onApplied({ before: state, action: { ...action, player: seat }, after: latest.state });
          }
          return latest;
        } catch (error) {
          if (error.snapshot) accept(error.snapshot, instanceId);
          if (attempt >= 2 || error.status !== 409 || !error.snapshot ||
              latest.instanceId !== instanceId || latest.revision <= revision) throw error;
          // Retry independent choices that still belong to the same screen.
          const sameSetup = setupAction && !before.state && !latest.state &&
            before.picks[seat] === latest.picks[seat] &&
            before.companions[seat] === latest.companions[seat] &&
            JSON.stringify(before.deck) === JSON.stringify(latest.deck);
          const sameDraft = action.type === 'draft' && canRetryDraft(before.state, latest.state, seat);
          const sameCamp = action.type === 'camp' && canRetryCamp(before.state, latest.state, seat);
          const sameRematch = action.type === 'rematch' && before.state?.phase === 'duelResult' &&
            latest.state?.phase === 'duelResult' && before.state.runId === latest.state.runId &&
            before.rematch[seat] === latest.rematch[seat];
          const sameSurrender = action.type === 'surrender' && latest.state?.phase === 'combat' &&
            before.state?.runId === latest.state.runId;
          const sameBotQueue = ['acceptHuman', 'stopBotSearch'].includes(action.type) &&
            latest.searchingWithBot && (action.type !== 'acceptHuman' || latest.humanReady);
          if (!sameSetup && !sameDraft && !sameCamp && !sameRematch && !sameSurrender && !sameBotQueue) throw error;
        }
      }
    },

    watch(onSnapshot, onError) {
      subscription?.stop();
      let stopped = false;
      let timer;
      let lastError;
      let etag;

      async function poll() {
        const { instanceId } = latest;
        let result;
        try {
          result = await request(path, { token, poll: true, etag });
        } catch (error) {
          if (stopped) return;
          if (instanceId === latest.instanceId) {
            if (lastError !== error.message) onError?.(error);
            lastError = error.message;
            if (isTerminalRoomError(error)) {
              stop();
              return;
            }
          }
        }

        if (stopped) return;
        if (instanceId !== latest.instanceId) etag = undefined;
        else if (result) {
          etag = result.etag;
          const recovered = Boolean(lastError);
          lastError = undefined;
          if (result.snapshot) accept(result.snapshot, instanceId, recovered);
          else if (recovered) accept(latest, instanceId, true);
        }
        if (!stopped) timer = setTimeout(poll, pollDelay);
      }

      function stop() {
        stopped = true;
        clearTimeout(timer);
        if (subscription?.stop === stop) subscription = undefined;
      }

      subscription = { stop, onSnapshot };
      timer = setTimeout(poll, 0);
      return stop;
    },
  };

  function accept(snapshot, requestedInstance, recovered = false) {
    const changedInstance = snapshot.instanceId !== latest.instanceId;
    // A restored checkpoint may have an earlier revision. A late reply from
    // an earlier request cannot move the connection back to the old instance.
    if (changedInstance && (!snapshot.instanceId || requestedInstance !== latest.instanceId)) return;
    if (changedInstance || snapshot.revision > latest.revision) {
      latest = snapshot;
      Object.assign(room, snapshot);
      if (snapshot.serverNow !== undefined) room.clockOffset = snapshot.serverNow - Date.now();
      subscription?.onSnapshot?.(latest);
    } else if (recovered) {
      subscription?.onSnapshot?.(latest);
    }
  }

  return room;
}

export async function createRoom(critterId, { duel = false } = {}) {
  return connect(await request('/api/rooms', { method: 'POST', data: { critterId, duel } }));
}

export async function findPublicMatch({ duel = false } = {}) {
  return connect(await request('/api/matchmaking', { method: 'POST', data: { duel } }));
}

export function dailyLeaderboard(score, allTime = false) {
  const path = allTime ? '/api/all-time-leaderboard' : '/api/daily-leaderboard';
  return request(path, score ? { method: 'POST', data: score } : {});
}

export function roomInvite(code) {
  return request(`${roomPath(code)}/invite`);
}

export function createFriendProfile(name) {
  return request('/api/friends', { method: 'POST', data: { name } });
}

export function friendProfile(profile, action) {
  return request('/api/friends/' + encodeURIComponent(profile.code), {
    token: profile.token, ...(action ? { method: 'POST', data: action } : {}),
  });
}

export async function joinRoom(code, critterId) {
  return connect(await request(`${roomPath(code)}/join`, { method: 'POST', data: { critterId } }));
}

export async function resumeRoom(code, token) {
  return connect({ ...await request(roomPath(code), { token }), token });
}

export async function recoverRoom(recoveryCode) {
  return connect(await request('/api/rooms/recover', { method: 'POST', data: { recoveryCode: recoveryCode.trim() } }));
}
