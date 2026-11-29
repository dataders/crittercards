import { ACTS, CAMPS, CRITTERS, MERCHANTS, TRAIL, advanceDuelFlip, createDuel, createRun, jumpDevBattle, trailPosition } from './game.mjs';
import { campaignActEncounters } from './data.mjs';
import { validateSavedRun } from './storage.mjs';

export function devCampaignLevels(shortCampaign = true) {
  return ACTS.flatMap((_, index) => campaignActEncounters(index, shortCampaign));
}

export function jumpDevScene(run, { scene = 'combat', level = 1, round = 1 } = {}) {
  if (!['combat', 'route', 'boss', 'merchant', 'mystery', 'camp', 'reward'].includes(scene)) {
    throw new Error('Choose combat, route, boss, merchant, mystery, camp, or reward.');
  }
  const levels = devCampaignLevels(run.shortCampaign === true);
  const selected = levels[level - 1];
  if (!Number.isInteger(level) || selected === undefined) throw new Error(`Choose a level from 1 to ${levels.length}.`);
  const encounter = scene === 'boss' ? levels.find((id) => id >= selected && trailPosition(id).bossLevel) : selected;
  if (scene === 'merchant' && !Object.hasOwn(MERCHANTS, encounter)) {
    throw new Error(`Merchant levels: ${levels.flatMap((id, index) => MERCHANTS[id] ? [index + 1] : []).join(', ')}.`);
  }
  if (scene === 'camp' && !CAMPS.includes(encounter)) {
    throw new Error(`Camp levels: ${levels.flatMap((id, index) => CAMPS.includes(id) ? [index + 1] : []).join(', ')}.`);
  }
  return jumpDevBattle(run, encounter + 1, round, { scene });
}

export const devPracticeOpponents = new Map();
for (const [level, routes] of TRAIL.entries()) {
  for (const { id: route, enemies } of routes) {
    for (const [index, enemy] of enemies.entries()) {
      if (!devPracticeOpponents.has(enemy.name)) {
        devPracticeOpponents.set(enemy.name, { level, route, index, boss: enemy.boss });
      }
    }
  }
}

export function createDevPractice({ fighter = 'fox', opponent, seed = Date.now(), hp, block = 0, energy = 3 }) {
  if (!Object.hasOwn(CRITTERS, fighter) || !CRITTERS[fighter].animal) throw new Error('Choose an animal fighter.');
  const enemy = devPracticeOpponents.get(opponent);
  if (!enemy && opponent !== 'bot') throw new Error('Choose a named practice opponent or bot.');
  let state;
  if (opponent === 'bot') {
    const duel = createDuel([fighter, fighter === 'fox' ? 'hare' : 'fox'], seed, undefined, undefined, 0);
    state = advanceDuelFlip(duel, duel.startsAt);
    state.practiceBot = true;
  } else {
    state = jumpDevBattle(createRun([fighter], seed), enemy.level + 1, 1, { enemy });
  }
  const player = state.players[0];
  for (const [key, value, min, max] of [['hp', hp ?? player.maxHp, 1, player.maxHp], ['block', block, 0, 999], ['energy', energy, 0, 99]]) {
    if (!Number.isInteger(value) || value < min || value > max) throw new Error(`Choose ${key} from ${min} to ${max}.`);
    player[key] = value;
  }
  if (state.practiceBot && state.activePlayer === 1) {
    player.practiceOpening = { block, energy };
    player.block += 10;
  }
  return state;
}

export function decodeBattleCode(code) {
  if (!code.startsWith('CC1-') || code.length > 200000) throw new Error('Enter a valid Crittercards battle code.');
  try {
    const bytes = Uint8Array.from(atob(code.slice(4)), (character) => character.charCodeAt(0));
    const state = JSON.parse(new TextDecoder().decode(bytes));
    if (state?.phase === 'combat' && validateSavedRun({ version: 1, state })) return state;
  } catch {}
  throw new Error('Enter a valid Crittercards battle code.');
}
