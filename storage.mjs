import { BOSS_PERKS, CAMPS, CARDS, COUSINS, CRITTERS, CRITTER_UNLOCKS, DAILY_LEVELS, HARD_PERKS, LEVEL_PERKS, MERCHANTS, TRAIL, MUTATIONS, parseRecruitKey, POTIONS, POTION_LIMIT, MYSTERY_CARDS, SKIP_FIGHT_ROUTE, campaignActEncounters, trailPosition } from './data.mjs';

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isCount = (value) => Number.isSafeInteger(value) && value >= 0;
const isList = (value, isItem) => Array.isArray(value) && value.every(isItem);
const isCard = (id) => typeof id === 'string' && Object.hasOwn(CARDS, id);
const isCritter = (id) => typeof id === 'string' && Object.hasOwn(CRITTERS, id);
const isMutation = (id) => typeof id === 'string' && Object.hasOwn(MUTATIONS, id);
const isRecruit = (id) => typeof id === 'string' && Object.hasOwn(CRITTER_UNLOCKS, id) && CRITTER_UNLOCKS[id].kind !== 'starter';
const isHardPerk = (id) => typeof id === 'string' && Object.hasOwn(HARD_PERKS, id);
const isBossPerk = (id) => typeof id === 'string' && Object.hasOwn(BOSS_PERKS, id);
const isLevelPerk = (id) => typeof id === 'string' && Object.hasOwn(LEVEL_PERKS, id);
const isPotion = (id) => typeof id === 'string' && Object.hasOwn(POTIONS, id);
const isCampChoice = (value) => value === null || ['heal', 'upgrade', 'remove'].includes(value);
const savePhases = new Set(['route', 'combat', 'camp', 'shop', 'reward']);
const nonTargetedIntents = new Set(['guard', 'shadowWard', 'mendRivals', 'rally', 'eclipse', 'teamAttack']);
const targetedIntents = new Set(['attack', 'frailAttack', 'crownCurse']);

export const saveKey = 'crittercards.save.v1';
export const godotSoloSaveKey = 'crittercards.godot-solo.v1';
export const backupLimit = 1024 * 1024;

const backupSchema = {
  collection: (value) => isList(value, isCritter),
  mutations: (value) => isRecord(value) && isList(value.variants, (key) => Boolean(parseRecruitKey(key)?.mutation)) &&
    isRecord(value.equipped) && Object.entries(value.equipped).every(([id, skin]) => isCritter(id) && (skin === 'standard' || isMutation(skin))) &&
    (value.credits === undefined || isCount(value.credits)) &&
    (value.creditedFinds === undefined || isList(value.creditedFinds, (key) => typeof key === 'string')),
  progress: (value) => isRecord(value) && ['wins', 'clears', 'encounter'].every((key) => isCount(value[key])) &&
    isRecord(value.runs) && Object.values(value.runs).every(isCount),
  cards: (value) => isList(value, isCard),
  soloProgress: (value) => isRecord(value) && isCount(value.bestLevel) && isCount(value.bestTrials),
  dailyBest: (value) => isRecord(value) && isCount(value.levels) &&
    typeof value.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.date),
  favorites: (value) => isRecord(value) && isList(value.fighters, isCritter) &&
    isRecord(value.skins) && Object.entries(value.skins).every(([id, skin]) => isCritter(id) && isMutation(skin)),
  save: validateSavedRun,
  autosave: (value) => value?.players?.length === 1 && validateSavedRun({ version: 1, state: value }),
};

export function parseSaveBackup(source) {
  if (typeof source !== 'string' || source.length > backupLimit) throw new Error('This backup is too large.');
  let backup;
  try { backup = JSON.parse(source); } catch { throw new Error('This file is not a Crittercards backup.'); }
  if (backup?.format !== 'crittercards-save' || backup.version !== 1 || !isRecord(backup.data) ||
      !Object.entries(backupSchema).every(([key, valid]) => backup.data[key] === null || valid(backup.data[key]))) {
    throw new Error('This Crittercards backup is incomplete or invalid.');
  }
  const data = Object.fromEntries(Object.keys(backupSchema).map((key) => [key, backup.data[key]]));
  if (data.dailyBest && data.dailyBest.levels > DAILY_LEVELS) data.dailyBest.levels = DAILY_LEVELS;
  return data;
}

export function restoreSaveBackup(storage, keys, data) {
  const previous = Object.entries(keys).map(([field, key]) => [field, key, storage.getItem(key)]);
  try {
    for (const [field, key] of previous) {
      if (!writeStorage(storage, key, data[field])) throw new Error('Could not import the backup into browser storage.');
    }
  } catch (error) {
    for (const [, key, raw] of previous) {
      try {
        if (raw === null) storage.removeItem(key);
        else storage.setItem(key, raw);
      } catch {}
    }
    throw error;
  }
}

export function readStorage(storage, key, fallback) {
  try { return JSON.parse(storage.getItem(key)) ?? fallback; } catch { return fallback; }
}

export function writeStorage(storage, key, value) {
  try {
    if (value === null) storage.removeItem(key);
    else storage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function savedRunStatus(storage) {
  try {
    const raw = storage.getItem(saveKey);
    if (raw === null) return {};
    const saved = JSON.parse(raw);
    return validateSavedRun(saved) ? { saved } : { corrupt: true };
  } catch {
    return { corrupt: true };
  }
}

export function discardManualSave(storage, confirmDiscard) {
  try {
    const original = storage.getItem(saveKey);
    if (!validateSavedRun(JSON.parse(original))) return 'unavailable';
    if (!confirmDiscard()) return 'cancelled';
    if (storage.getItem(saveKey) !== original) return 'changed';
    storage.removeItem(saveKey);
    return 'discarded';
  } catch {
    return 'failed';
  }
}

export function godotSoloSaveStatus(storage) {
  try {
    const raw = storage.getItem(godotSoloSaveKey);
    if (raw === null) return {};
    const saved = { version: 1, state: JSON.parse(raw) };
    if (['victory', 'defeat'].includes(saved.state?.phase)) return {};
    return saved.state?.players?.length === 1 && validateSavedRun(saved) ? { saved } : { corrupt: true };
  } catch {
    return { corrupt: true };
  }
}

function validVitals(unit) {
  return isRecord(unit) && isCount(unit.hp) && isCount(unit.maxHp) && unit.maxHp > 0 &&
    unit.hp <= unit.maxHp && isCount(unit.block) &&
    ['strength', 'frail', 'poison', 'vulnerable'].every((key) => unit[key] === undefined || isCount(unit[key]));
}

function validPlayer(player, seat) {
  return validVitals(player) && player.id === seat && isCritter(player.critterId) &&
    (player.companionId == null || (Object.hasOwn(COUSINS, player.critterId) &&
      isCritter(player.companionId) && Boolean(CRITTERS[player.companionId].animal))) &&
    (player.bossPerks === undefined || (isList(player.bossPerks, isBossPerk) &&
      player.bossPerks.length <= 2 && new Set(player.bossPerks).size === player.bossPerks.length)) &&
    (player.hardPerk == null || isHardPerk(player.hardPerk)) &&
    ['energy', 'reserveEnergy', 'level', 'attackBonus'].every((key) => isCount(player[key])) &&
    ['deck', 'hand', 'drawPile', 'discardPile'].every((key) => isList(player[key], isCard)) &&
    player.deck.length > 0 && isList(player.perks, isLevelPerk) &&
    (player.potions === undefined || (isList(player.potions, isPotion) && player.potions.length <= POTION_LIMIT));
}

function validIntent(intent, seats) {
  if (intent === null) return true;
  if (!isRecord(intent)) return false;
  if (['spentSurge', 'brokenGuard'].includes(intent.type)) return true;
  if (!isCount(intent.amount)) return false;
  if (targetedIntents.has(intent.type)) return isCount(intent.target) && intent.target < seats;
  if (intent.type === 'openingSurge') {
    return isCount(intent.attacksRemaining) && (intent.focusedAttacks === undefined || isCount(intent.focusedAttacks));
  }
  return nonTargetedIntents.has(intent.type);
}

function validEnemy(enemy, seats) {
  return validVitals(enemy) && typeof enemy.name === 'string' &&
    isCritter(enemy.animal) && Boolean(CRITTERS[enemy.animal].animal) &&
    isCount(enemy.gold) && (enemy.mutation === undefined || isMutation(enemy.mutation)) && validIntent(enemy.intent, seats);
}

function validRewardPick(pick) {
  return pick === null || isCard(pick) || (isRecord(pick) && (pick.cardId === null || isCard(pick.cardId)) &&
    (pick.perkId === null || isLevelPerk(pick.perkId)) && (pick.hardPerkId == null || isHardPerk(pick.hardPerkId)) &&
    (pick.bossPerkId == null || isBossPerk(pick.bossPerkId)) && (pick.recruitId === undefined ?
      pick.recruitMutation === undefined :
      typeof pick.recruitId === 'string' && Object.hasOwn(CRITTER_UNLOCKS, pick.recruitId) &&
      (pick.recruitMutation === undefined || isMutation(pick.recruitMutation))));
}

export function validateSavedRun(saved) {
  if (!isRecord(saved) || saved.version !== 1 || !isRecord(saved.state)) return false;
  const { state } = saved;
  const { phase, encounter, players, enemies, path } = state;
  if (state.practiceBot || state.duel) {
    return state.practiceBot === true && state.duel === true && encounter === 0 && isCount(state.seed) &&
      (phase === 'duelFlip' ? state.round === 1 && isCount(state.startsAt) :
        phase === 'combat' && [0, 1].includes(state.activePlayer)) && typeof state.runId === 'string' &&
      [0, 1].includes(state.firstSeat) && isCount(state.round) && state.round > 0 &&
      Array.isArray(players) && players.length === 2 && players.every(validPlayer) &&
      players.every((player) => player.hp > 0 && (player.practiceOpening === undefined ||
        (isCount(player.practiceOpening?.block) && isCount(player.practiceOpening?.energy)))) &&
      isList(state.log, (line) => typeof line === 'string');
  }
  if (!savePhases.has(phase) || !isCount(encounter) || encounter >= TRAIL.length ||
      !Array.isArray(players) || ![1, 2].includes(players.length) || !players.every(validPlayer) ||
      !players.some(({ hp }) => hp > 0) ||
      (saved.recruitSeat != null && (!isCount(saved.recruitSeat) || saved.recruitSeat >= players.length)) ||
      (state.recruited !== undefined && (!isList(state.recruited, (ids) =>
        isList(ids, isRecruit) && ids.length === new Set(ids).size) || state.recruited.length !== players.length)) ||
      (state.recruitedMutations !== undefined && (!isList(state.recruitedMutations, (keys) =>
        isList(keys, (key) => Boolean(parseRecruitKey(key)?.mutation)) && keys.length === new Set(keys).size) ||
        state.recruitedMutations.length !== players.length)) ||
      (state.mutationFinds !== undefined && !isList(state.mutationFinds, (find) =>
        isRecord(find) && isCount(find.encounter) && find.encounter < TRAIL.length && Boolean(parseRecruitKey(find.key)?.mutation))) ||
      (state.mutationSeed !== undefined && (!isCount(state.mutationSeed) || state.mutationSeed > 0xffffffff)) ||
      !isCount(state.gold) || !isCount(state.seed) || (state.runId !== undefined && typeof state.runId !== 'string') ||
      !isList(state.log, (line) => typeof line === 'string') ||
      !isList(state.visitedShops, (level) => isCount(level) && Object.hasOwn(MERCHANTS, level)) ||
      !isList(state.soldCards, isCard) || (state.eliteReward !== undefined && typeof state.eliteReward !== 'boolean') ||
      (state.soldPotions !== undefined && !isList(state.soldPotions, isPotion)) ||
      (state.potionSeed !== undefined && (!isCount(state.potionSeed) || state.potionSeed > 0xffffffff)) ||
      (state.potionFinds !== undefined && !isList(state.potionFinds, (find) => isRecord(find) &&
        isPotion(find.id) && isCount(find.seat) && find.seat < players.length)) ||
      (state.visitedCamps !== undefined && !isList(state.visitedCamps, (level) => CAMPS.includes(level)))) {
    return false;
  }
  if (state.regularLevelUp !== undefined && (state.regularLevelUp !== true || !state.shortCampaign ||
      phase !== 'reward' || state.eliteReward !== false || state.mysteryReward)) return false;
  if (state.distinctRivalLevels !== undefined && (!state.shortCampaign ||
      !isList(state.distinctRivalLevels, (level) => isCount(level) && level < TRAIL.length))) return false;
  const inEncounter = phase === 'combat' || phase === 'reward';
  const mystery = state.mysteryReward;
  if (mystery !== undefined && (phase !== 'reward' || !isRecord(mystery) ||
      (mystery.kind === 'card' ? !MYSTERY_CARDS.includes(mystery.id) :
        mystery.kind === 'potion' ? !isPotion(mystery.id) :
          mystery.kind !== 'mutation' || !parseRecruitKey(mystery.id)?.mutation))) return false;
  const onTrail = (level) => campaignActEncounters(trailPosition(level).actIndex, state.shortCampaign).includes(level);
  if ((state.shortCampaign !== undefined && (state.shortCampaign !== true || state.daily || (phase === 'route' && !onTrail(encounter)))) ||
      !Array.isArray(path) || path.length !== encounter + Number(inEncounter) ||
      !path.every((id, level) => id === null ? !onTrail(level) && level < encounter : id === SKIP_FIGHT_ROUTE ? level < encounter && !trailPosition(level).bossLevel &&
        (state.visitedShops.includes(level) || state.visitedCamps?.includes(level)) :
        TRAIL[level].some((route) => route.id === id)) ||
      !isList(enemies, (enemy) => validEnemy(enemy, players.length)) ||
      (inEncounter && (path[encounter] === 'mystery') !== Boolean(mystery)) ||
      (inEncounter && !mystery ? enemies.length === 0 : enemies.length !== 0) ||
      (mystery && (state.eliteReward !== false || state.hardReward)) ||
      (phase === 'shop' && !Object.hasOwn(MERCHANTS, encounter)) ||
      (phase === 'camp' && (!CAMPS.includes(encounter) || !isList(state.campChoices, isCampChoice) ||
        state.campChoices.length !== players.length))) return false;
  if (inEncounter && (!isCount(state.activePlayer) || state.activePlayer >= players.length ||
      !isCount(state.round) || state.round === 0)) return false;
  if (state.simultaneous !== undefined && (state.simultaneous !== true || players.length !== 2)) return false;
  if (phase === 'combat' && (!enemies.some(({ hp }) => hp > 0) || players[state.activePlayer].hp === 0)) return false;
  if (phase === 'combat' && state.simultaneous &&
      (!Array.isArray(state.endedTurns) || state.endedTurns.length !== players.length ||
        !state.endedTurns.every((ended) => typeof ended === 'boolean') || state.endedTurns[state.activePlayer])) return false;
  if (phase === 'reward' && ((encounter === TRAIL.length - 1 && !mystery && state.eliteReward !== true) || enemies.some(({ hp }) => hp > 0) ||
      !isList(state.rewardOptions, (offers) => isList(offers, isCard) && (mystery ?
        (mystery.kind === 'card' ? offers.length === 1 && offers[0] === mystery.id : offers.length === 0) :
        offers.length > 0)) ||
      !isList(state.rewardPicks, validRewardPick) ||
      state.rewardOptions.length !== players.length || state.rewardPicks.length !== players.length)) return false;
  return true;
}

export function savedRewardChoices(saved) {
  const forSeats = (values, isChoice) => [0, 1].map((seat) => isChoice(values?.[seat]) ? values[seat] : null);
  return {
    perks: forSeats(saved.perks, isLevelPerk),
    hardPerks: forSeats(saved.hardPerks, isHardPerk),
    bossPerks: forSeats(saved.bossPerks, isBossPerk),
    drafts: forSeats(saved.drafts, (card) => card === 'skip' || isCard(card)),
    recruitSelections: forSeats(saved.recruitSelections, (key) => Boolean(parseRecruitKey(key))),
  };
}

export function advanceManualDecisionSave(storage, previous, next, origin) {
  if (!['shop', 'camp', 'reward'].includes(previous.phase)) return true;
  const { saved } = savedRunStatus(storage);
  // Change only the checkpoint this decision was made from. Another tab or
  // another run may have saved a different state in the meantime.
  if (!saved || (saved.origin ?? 'local') !== origin ||
      JSON.stringify(saved.state) !== JSON.stringify(previous)) return true;
  if (next.phase === 'victory') return writeStorage(storage, saveKey, null);
  if (previous.phase !== 'reward') return writeStorage(storage, saveKey, { ...saved, state: next });
  const choices = savedRewardChoices(saved);
  for (const values of Object.values(choices)) {
    for (const seat of [0, 1]) {
      if (next.phase !== 'reward' || next.rewardPicks[seat]) values[seat] = null;
    }
  }
  return writeStorage(storage, saveKey, {
    ...saved, state: next, perks: choices.perks, hardPerks: choices.hardPerks, drafts: choices.drafts,
    ...(saved.bossPerks ? { bossPerks: choices.bossPerks } : {}),
    ...(saved.recruitSelections ? { recruitSelections: choices.recruitSelections } : {}),
  });
}
