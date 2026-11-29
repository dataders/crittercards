import { applyAction, TRAIL } from './game.mjs';
import { DAILY_LEVELS } from './data.mjs';
import { validateSavedRun } from './storage.mjs';

export const momentLimit = 1024 * 1024;
export const momentNoteLimit = 500;

const format = 'crittercards-moment';
const phases = new Set(['route', 'combat', 'camp', 'shop', 'reward', 'defeat', 'victory']);
const runFields = [
  'runId', 'seed', 'phase', 'encounter', 'players', 'enemies', 'path', 'gold', 'visitedShops',
  'visitedCamps', 'campChoices', 'soldCards', 'soldPotions', 'log', 'shortCampaign', 'simultaneous',
  'daily', 'round', 'activePlayer', 'endedTurns', 'rewardOptions', 'rewardPicks', 'hardReward',
  'eliteReward', 'regularLevelUp', 'mysteryReward', 'distinctRivalLevels', 'practiceEnemy',
  'lastAttacker', 'lastTarget', 'bondTriggered', 'bondWardUsed', 'combatEffects', 'recruited',
  'recruitedMutations', 'mutationSeed', 'mutationFinds', 'potionSeed', 'potionFinds',
];
const actionFields = {
  route: ['routeId'], buy: ['cardId'], buyPotion: ['potionId'], leaveShop: [],
  removeCard: ['cardIndex'], camp: ['choice', 'cardIndex'], play: ['cardIndex', 'target'],
  endTurn: [], companionStrike: ['target'], usePotion: ['potionIndex'],
  draft: ['cardId', 'perkId', 'hardPerkId', 'bossPerkId', 'recruitId', 'recruitMutation'],
};
const indexFields = new Set(['cardIndex', 'target', 'potionIndex']);
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

export function supportsMomentState(state) {
  return Boolean(state && !state.duel && !state.practiceBot && phases.has(state.phase));
}

function captureContext(context) {
  const safe = {};
  if (!isRecord(context)) throw new Error('Invalid playtest context.');
  if (['solo', 'shared', 'room'].includes(context.mode)) safe.mode = context.mode;
  if (['browser', 'godot', 'classic', 'standalone'].includes(context.client)) safe.client = context.client;
  if (['mouse', 'touch', 'keyboard', 'pen', 'pointer', 'drag'].includes(context.input)) safe.input = context.input;
  if ([0, 1].includes(context.seat)) safe.seat = context.seat;
  if (typeof context.build === 'string' && /^[a-z0-9][a-z0-9._-]{0,63}$/i.test(context.build)) {
    safe.build = context.build;
  }
  const { width, height } = context.viewport ?? {};
  if ([width, height].every((value) => Number.isSafeInteger(value) && value > 0 && value <= 32768)) {
    safe.viewport = { width, height };
  }
  return safe;
}

function captureAction(action, state) {
  if (!isRecord(action) || typeof action.type !== 'string' || !Object.hasOwn(actionFields, action.type) ||
      !Number.isSafeInteger(action.player) || !state.players[action.player]) {
    throw new Error('Invalid recorded game action.');
  }
  const safe = { type: action.type, player: action.player };
  for (const name of actionFields[action.type]) {
    const value = action[name];
    if (value === undefined) continue;
    const valid = indexFields.has(name) ? Number.isSafeInteger(value) && value >= 0 :
      typeof value === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(value);
    if (value !== null && !valid) throw new Error('Invalid recorded game action.');
    safe[name] = value;
  }
  return safe;
}

function validState(state) {
  // Terminal states cannot be saved for continuation. Validate the game data
  // against the last playable phase with its required living seat.
  let playable = state;
  if (state.phase === 'victory') {
    if (state.encounter !== (state.daily ? DAILY_LEVELS : TRAIL.length) - 1) return false;
    playable = { ...state, phase: 'reward' };
  } else if (state.phase === 'defeat') {
    if (!state.players?.every((player) => player?.hp === 0)) return false;
    playable = { ...state, phase: 'combat',
      players: state.players.map((player, i) => i === state.activePlayer ? { ...player, hp: 1 } : player),
      ...(state.simultaneous ? { endedTurns: state.players.map(() => false) } : {}),
    };
  }
  return validateSavedRun({ version: 1, state: playable });
}

function captureState(source) {
  if (!supportsMomentState(source)) throw new Error('Choose a campaign moment to replay.');
  // Only the campaign engine crosses the file boundary. The room envelope,
  // local collection, login state, and daily submission history stay outside it.
  const state = Object.fromEntries(runFields.filter((key) => source[key] !== undefined)
    .map((key) => [key, source[key]]));
  if (!validState(state) || state.players.some((p) => p.energy > 10000 || p.reserveEnergy > 10000)) {
    throw new Error('Invalid recorded campaign state.');
  }
  return state;
}

function checkSize(text) {
  if (text.length > momentLimit || new TextEncoder().encode(text).length > momentLimit) {
    throw new Error('The playtest moment exceeds 1 MiB.');
  }
}

export function createMoment({ before, action = null, after = null, context = {}, note = '' }) {
  if (typeof note !== 'string' || note.length > momentNoteLimit) throw new Error('The playtest note is too long.');
  if ((action === null) !== (after === null)) throw new Error('The action and recorded result must be supplied together.');
  const initial = captureState(before);
  const report = {
    format, version: 1, before: initial, action: action === null ? null : captureAction(action, initial),
    after: after === null ? null : captureState(after), context: captureContext(context), note,
  };
  const json = JSON.stringify(report);
  checkSize(json);
  return JSON.parse(json);
}

export function parseMoment(text) {
  if (typeof text !== 'string') throw new Error('Choose a Crittercards playtest moment file.');
  checkSize(text);
  let report;
  try { report = JSON.parse(text); } catch { throw new Error('The playtest moment is not valid JSON.'); }
  if (report?.format !== format || report.version !== 1 ||
      !['before', 'action', 'after', 'context', 'note'].every((key) => Object.hasOwn(report, key))) {
    throw new Error('Unsupported Crittercards playtest moment.');
  }
  return createMoment(report);
}

// File editors, serializers, and engine releases may reorder object properties.
function sortedJson(value) {
  return JSON.stringify(value, (_, item) => isRecord(item) ?
    Object.fromEntries(Object.keys(item).sort().map((key) => [key, item[key]])) : item);
}

export function stepMoment(report) {
  if (report.action === null) return structuredClone(report.before);
  const next = applyAction(report.before, report.action);
  if (sortedJson(next) !== sortedJson(report.after)) {
    throw new Error('The replay differs from the recorded result. Check the game build and the recorded action.');
  }
  return next;
}
