import {
  COUSINS, CRITTERS, CRITTER_UNLOCKS, CARDS, matchup, FRAIL_BLOCK_LOSS, POTIONS, POTION_LIMIT, potionPrice, BUILD_PATHS, isEliteRoute, CAMP_HEAL_PERCENT,
  MUTATIONS, MUTATION_SLOTS, mutationForSlot, recruitKey, MYSTERY_CARDS,
  COMPANION_ABILITIES, LEVEL_PERKS, levelPerkChoices, HARD_PERKS, hardPerkOptions, trailPosition, DAILY_LEVELS, BOSS_PERKS, bossPerkOptions,
  FLOODGATE_RECOIL_PERCENT, TRAIL, MERCHANTS, CAMPS, getEncounter, hasMysteryRoute, campaignActEncounters, routesForCampaignLevel, SKIP_FIGHT_ROUTE,
  CAMPAIGN_DRAFT_CARDS, rivalHealth, briarHealer, BASE_CARDS, BASIC_CARDS, ENERGY_CARDS, STARTER_DECK, STARTING_DECK_SIZE, MIN_STARTING_ONE_COST, MAX_STARTING_COPIES,
  MIN_RUN_DECK_SIZE, CARD_UNLOCKS, MARK_DAMAGE, describeCard, deckLibrary, startingLibraryFor,
} from './data.mjs';

export {
  COUSINS, CRITTERS, CARDS, CRITTER_UNLOCKS, TYPES,
  matchup, FRAIL_BLOCK_LOSS, COMPANION_ABILITIES, getCompanionDescription, LEVEL_PERKS,
  HARD_PERKS, hardPerkOptions, ENCOUNTERS, LEVELS_PER_ACT, ACTS,
  trailPosition, FLOODGATE_RECOIL_PERCENT, TRAIL, MERCHANTS, CAMPS,
  getEncounter, rivalHealth, briarHealer, BASE_CARDS, STARTER_DECK, STARTING_DECK_SIZE, MIN_STARTING_ONE_COST,
  MAX_STARTING_COPIES, MIN_RUN_DECK_SIZE, CARD_UNLOCKS, startingLibraryFor,
} from './data.mjs';

const BOND_DAMAGE = 4;
const potionIds = Object.keys(POTIONS);
const signatureCards = new Set(Object.values(CRITTERS).map(({ signature }) => signature));
const campaignDraftSet = new Set(CAMPAIGN_DRAFT_CARDS);
const campaignDraftByCost = [0, 1, 2, 3, 'X'].map((cost) =>
  CAMPAIGN_DRAFT_CARDS.filter((id) => CARDS[id].cost === cost));
const wildcardDraftPool = Object.keys(CARDS).filter((id) =>
  !id.endsWith('+') && !signatureCards.has(id) && !campaignDraftSet.has(id));
const HAND_SIZE = 5;
const TURN_ENERGY = 3;
const OPENING_SURGE_ATTACKS = 2;
const ENEMY_DAMAGE_BONUS = 2;
const SHADOW_WARD_HEAL = 8;

function typedDamage(amount, attackerType, defenderType) {
  return Math.floor(amount * matchup(attackerType, defenderType));
}

export function validateStartingDeck(cards, { allowLegacy = false } = {}) {
  const legacy = allowLegacy && cards?.length === STARTER_DECK.length;
  if (!Array.isArray(cards) || (!legacy && cards.length !== STARTING_DECK_SIZE) ||
      [...cards].some((id) => !deckLibrary.has(id))) {
    throw new Error(`Choose ${STARTING_DECK_SIZE} cards from the deck library.`);
  }
  if (cards.some((id) => cards.filter((card) => card === id).length > MAX_STARTING_COPIES)) {
    throw new Error('A starting deck can have up to two copies of each card.');
  }
  if (!cards.some((id) => CARDS[id].damage)) throw new Error('Include at least one attack card.');
  if (!legacy && cards.filter((id) => CARDS[id].cost === 1).length < MIN_STARTING_ONE_COST) {
    throw new Error(`Include at least ${MIN_STARTING_ONE_COST} cards that cost 1 energy.`);
  }
}

export function getCardDescription(state, playerIndex, cardId, options) {
  const player = state.players[playerIndex];
  return describeCard(duelEffects(state, CARDS[cardId]), player.attackBonus + (state.phase === 'combat' ? player.strength : 0),
    { ...options, solo: state.duel || state.players.length === 1 });
}

export function canAffordCard(card, energy) {
  return card.cost === 'X' ? energy > 0 : card.cost <= energy;
}

export function canRemoveRunCard(deck, index) {
  return Number.isInteger(index) && index >= 0 && index < deck.length &&
    deck.length > MIN_RUN_DECK_SIZE && deck.some((id, other) => index !== other && CARDS[id].damage);
}

export const CARD_REMOVAL_PRICE = 30;

function removeRunCard(state, playerIndex, cardIndex) {
  const player = state.players[playerIndex];
  if (!canRemoveRunCard(player.deck, cardIndex)) throw new Error(`Keep at least ${MIN_RUN_DECK_SIZE} cards and one attack in your deck.`);
  if (state.gold < CARD_REMOVAL_PRICE) throw new Error('The pack needs 30 gold to remove a card.');
  state.gold -= CARD_REMOVAL_PRICE;
  const [id] = player.deck.splice(cardIndex, 1);
  log(state, `${critterName(player)} removes ${CARDS[id].name} for ${CARD_REMOVAL_PRICE} gold.`);
}

function critterName(player) {
  return CRITTERS[player.critterId].name;
}

function log(state, message) {
  state.log.unshift(message);
  state.log.length = Math.min(state.log.length, 12);
}

function nextRandom(state) {
  state.seed = (Math.imul(1664525, state.seed) + 1013904223) >>> 0;
  return state.seed / 2 ** 32;
}

function shuffle(state, values) {
  const shuffled = [...values];
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(nextRandom(state) * (index + 1));
    [shuffled[index], shuffled[swap]] = [shuffled[swap], shuffled[index]];
  }
  return shuffled;
}

function drawHand(state, player) {
  const handSize = HAND_SIZE + player.perks.filter((perk) => perk === 'keen').length;
  const scheduled = player.drawPile.findIndex((id) => {
    const card = CARDS[id];
    return card.drawRound === state.round ||
      (state.round === 1 && card.openingDrawDenominator && nextRandom(state) < 1 / card.openingDrawDenominator);
  });
  if (scheduled !== -1) player.hand.push(player.drawPile.splice(scheduled, 1)[0]);
  while (player.hand.length < handSize) {
    if (!drawCard(state, player)) break;
  }
}

function drawCard(state, player) {
  if (player.drawPile.length === 0 && player.discardPile.length > 0) {
    player.drawPile = shuffle(state, player.discardPile);
    player.discardPile = [];
  }
  const next = player.drawPile.findLastIndex((id) => (CARDS[id].drawRound ?? 1) <= state.round);
  if (next === -1) return false;
  player.hand.push(player.drawPile.splice(next, 1)[0]);
  return true;
}

const defensiveIntents = new Set(['guard', 'shadowWard', 'mendRivals', 'rally']);

export function getEnemyIntent(state, encounter, enemyIndex, round) {
  const moves = encounter.enemies[enemyIndex].moves;
  const [move, amount] = moves[(round - 1) % moves.length];
  const type = move === 'openingSurge' && round > 1 ? 'teamAttack' : move;
  const defensive = defensiveIntents.has(type);
  const base = amount + (defensive ? 0 : state.enemies?.[enemyIndex]?.strength ?? 0);
  const scaled = state.players.length === 1 && !defensive ? Math.ceil(base * 0.7) : base;
  const intent = { type, amount: scaled + (defensive ? 0 : ENEMY_DAMAGE_BONUS) };
  if (type === 'openingSurge') intent.attacksRemaining = OPENING_SURGE_ATTACKS;
  if (type === 'attack' || type === 'frailAttack' || type === 'crownCurse') {
    const preferred = (round - 1 + enemyIndex) % state.players.length;
    intent.target = state.players[preferred].hp > 0 ? preferred : 1 - preferred;
  }
  return intent;
}

export function canTakeTurn(state, seat) {
  return state?.phase === 'combat' && state.players[seat]?.hp > 0 &&
    (state.simultaneous ? !state.endedTurns[seat] : state.activePlayer === seat);
}

function applyReservedEnergy(player) {
  player.energy += player.reserveEnergy;
  player.reserveEnergy = 0;
}

function startTurn(state, index) {
  state.activePlayer = index;
  applyReservedEnergy(state.players[index]);
}

function beginRound(state) {
  state.lastAttacker = null;
  state.lastTarget = null;
  state.bondTriggered = false;
  for (const player of state.players) {
    player.companionUsed = false;
    player.block = player.hp > 0 ? 2 * player.perks.filter((perk) => perk === 'shell').length : 0;
    if (state.round === 1 && player.hp > 0 && player.hardPerk === 'trailWard') {
      player.block += HARD_PERKS.trailWard.block;
    }
    player.energy = player.hp > 0 ? TURN_ENERGY + (state.round === 1 ? player.perks.filter((perk) => perk === 'spirit').length : 0) : 0;
    if (player.hp > 0) drawHand(state, player);
  }
  const first = state.players.findIndex(({ hp }) => hp > 0);
  if (state.simultaneous) {
    state.activePlayer = first;
    state.endedTurns = state.players.map(({ hp }) => hp <= 0);
    for (const player of state.players) {
      if (player.hp > 0) applyReservedEnergy(player);
    }
  } else {
    startTurn(state, first);
  }
  const encounter = getEncounter(state);
  state.enemies.forEach((enemy, index) => {
    enemy.intent = enemy.hp > 0 ? getEnemyIntent(state, encounter, index, state.round) : null;
  });
}

function mixedRunSeed(state, salt) {
  const runSeed = Number(state.runId);
  let seed = (Number.isFinite(runSeed) ? runSeed : state.seed) ^ salt;
  // Mix nearby run seeds so that runs started close together get different openings.
  seed = Math.imul(seed ^ (seed >>> 16), 0x7feb352d);
  seed = Math.imul(seed ^ (seed >>> 15), 0x846ca68b);
  return (seed ^ (seed >>> 16)) >>> 0;
}

function rollMutation(state) {
  const random = { seed: state.mutationSeed ?? mixedRunSeed(state, 0x91e10da5) };
  // Give every slot the same number of 32-bit values while keeping this stream separate from combat.
  const valuesPerSlot = Math.floor(2 ** 32 / MUTATION_SLOTS);
  let slot;
  do {
    nextRandom(random);
    slot = Math.floor(random.seed / valuesPerSlot);
  } while (slot >= MUTATION_SLOTS);
  state.mutationSeed = random.seed;
  return mutationForSlot(slot);
}

function spawnRival(state, encounter, enemy) {
  const mutation = rollMutation(state);
  const hp = rivalHealth(enemy, encounter, state.players.length);
  return {
    id: enemy.animal,
    name: enemy.name,
    boss: enemy.boss ?? false,
    animal: enemy.animal,
    hp,
    maxHp: hp,
    gold: encounter.goldPerEnemy,
    block: enemy.openingBlock ?? 0,
    ...(enemy.briarHealer === undefined ? {} : { briarHealer: enemy.briarHealer }),
    ...(mutation ? { mutation } : {}),
    marked: false,
    vulnerable: 0,
    frail: 0,
    intent: null,
  };
}

function beginEncounter(state, startingRound = 1) {
  const encounter = getEncounter(state);
  state.phase = 'combat';
  state.round = startingRound;
  state.rewardOptions = state.players.map(() => []);
  state.rewardPicks = state.players.map(() => null);
  delete state.regularLevelUp;
  state.hardReward = false;
  state.potionFinds = [];
  state.bondWardUsed = false;
  state.combatEffects = [];
  state.enemies = encounter.enemies.map((enemy) => spawnRival(state, encounter, enemy));
  for (const player of state.players) {
    player.strength = 0;
    player.vulnerable = 0;
    player.frail = 0;
    const { signature, signatureCopies } = CRITTERS[player.critterId];
    if (signatureCopies === 1) {
      // Older saves may have two copies. Keep the upgraded card when available.
      const upgraded = `${signature}+`;
      const upgradeIndex = player.deck.indexOf(upgraded);
      const keep = upgradeIndex === -1 ? player.deck.indexOf(signature) : upgradeIndex;
      player.deck = player.deck.filter((id, index) => index === keep || (id !== signature && id !== upgraded));
    }
    player.drawPile = shuffle(state, player.deck);
    player.discardPile = [];
    player.hand = [];
    player.reserveEnergy = 0;
    player.ambushUsed = false;
    delete player.secondWindUsed;
    delete player.emberGuardUsed;
  }
  log(state, `${encounter.trainer} challenges the pack.`);
  beginRound(state);
}

export function jumpDevBattle(previous, level, round, { scene = 'combat', enemy } = {}) {
  if (!Number.isInteger(level) || level < 1 || level > TRAIL.length ||
      !Number.isInteger(round) || round < 1 || round > 2147483647) {
    throw new Error(`Choose a level from 1 to ${TRAIL.length} and a positive round.`);
  }
  const state = structuredClone(previous ?? createRun(['fox']));
  const encounter = level - 1;
  state.encounter = encounter;
  const stages = campaignActEncounters(trailPosition(encounter).actIndex, state.shortCampaign);
  if (!stages.includes(encounter)) throw new Error('Choose a level on the current campaign trail.');
  state.path = Array.from({ length: encounter }, (_, index) =>
    state.path[index] ?? (campaignActEncounters(trailPosition(index).actIndex, state.shortCampaign).includes(index) ? 'steady' : null));
  delete state.mysteryReward;
  delete state.regularLevelUp;
  delete state.practiceEnemy;
  delete state.duel;
  delete state.practiceBot;
  if (state.players.every(({ hp }) => hp <= 0)) {
    for (const player of state.players) player.hp = player.maxHp;
  }
  if (['route', 'merchant', 'camp', 'mystery'].includes(scene)) {
    state.phase = 'route';
    state.enemies = [];
    if (scene === 'route') return state;
    if (scene === 'merchant') state.visitedShops = state.visitedShops.filter((index) => index !== encounter);
    if (scene === 'camp') state.visitedCamps = (state.visitedCamps ?? []).filter((index) => index !== encounter);
    chooseRoute(state, { player: 0, routeId: scene });
    return state;
  }
  state.path.push('steady');
  if (enemy) state.practiceEnemy = { ...enemy, encounter };
  beginEncounter(state, round);
  if (scene === 'reward') {
    for (const rival of state.enemies) Object.assign(rival, { hp: 0, intent: null });
    finishEncounter(state);
  }
  return state;
}

export function createRun(critterIds, seed = Date.now(), startingDecks, companions, { simultaneous = false, shortCampaign = false } = {}) {
  if (!Array.isArray(critterIds) || ![1, 2].includes(critterIds.length) ||
      [...critterIds].some((id) => typeof id !== 'string' || !Object.hasOwn(CRITTERS, id))) {
    throw new Error('Choose a critter for each player.');
  }
  if (startingDecks === undefined) startingDecks = critterIds.map(startingLibraryFor);
  if (companions === undefined) companions = critterIds.map(() => null);
  if (!Array.isArray(startingDecks) || startingDecks.length !== critterIds.length) throw new Error('Build a deck for each player.');
  if (!Array.isArray(companions) || companions.length !== critterIds.length || [...companions].some((id, index) =>
    id !== null && (!Object.hasOwn(COUSINS, critterIds[index]) || !Object.hasOwn(CRITTERS, id) || !CRITTERS[id].animal))) {
    throw new Error('Choose an animal companion for a cousin.');
  }
  startingDecks.forEach((cards, seat) => {
    const starter = startingLibraryFor(critterIds[seat]);
    const matchesStarter = Array.isArray(cards) && cards.length === starter.length &&
      starter.every((id, index) => cards[index] === id);
    if (!matchesStarter) validateStartingDeck(cards, { allowLegacy: true });
  });
  const players = critterIds.map((critterId, id) => {
    const critter = CRITTERS[critterId];
    return {
      id,
      critterId,
      companionId: companions[id],
      hp: critter.maxHp,
      maxHp: critter.maxHp,
      block: 0,
      energy: 0,
      reserveEnergy: 0,
      level: 1,
      attackBonus: 0,
      perks: [],
      potions: [],
      hand: [],
      deck: [...startingDecks[id], ...Array(critter.signatureCopies ?? 2).fill(critter.signature)],
      drawPile: [],
      discardPile: [],
    };
  });
  return {
    runId: String(seed), seed: seed >>> 0, phase: 'route', encounter: 0, players,
    ...(shortCampaign ? { shortCampaign: true } : {}),
    ...(simultaneous && players.length === 2 ? { simultaneous: true } : {}),
    enemies: [], path: [], gold: 0, visitedShops: [], visitedCamps: [], campChoices: [], soldCards: [], log: [],
  };
}

export function createDailyRun(date) {
  const seed = Number(date.replaceAll('-', ''));
  const fighters = ['fox', 'hare', 'badger', 'owl'];
  const state = createRun([fighters[seed % fighters.length]], seed);
  state.daily = date;
  return state;
}

const dailyActionTypes = new Set(['route', 'play', 'companionStrike', 'usePotion', 'endTurn', 'draft']);

export function replayDailyResult(date, actions) {
  if (!Array.isArray(actions) || actions.length > 3000) throw new Error('Invalid daily replay length.');
  let state = createDailyRun(date);
  for (const action of actions) {
    if (!action || !dailyActionTypes.has(action.type) || state.phase === 'defeat') {
      throw new Error('Invalid daily replay action.');
    }
    state = applyAction(state, { ...action, player: 0 });
    if (state.phase === 'victory') return DAILY_LEVELS;
  }
  if (state.phase === 'defeat') return state.encounter;
  throw new Error('Finish the daily challenge before posting a score.');
}

export function duelOpponent(state, seat) {
  const { critterId, hp, maxHp, block, vulnerable, frail, poison, marked } = state.players[1 - seat];
  return { animal: critterId, name: CRITTERS[critterId].name, hp, maxHp, block, vulnerable, frail, poison, marked, intent: null };
}

export function createDuel(critterIds, seed, decks, companions, now = Date.now(), { firstSeat = seed & 1, balanced = false } = {}) {
  const state = createRun(critterIds, seed, decks, companions);
  if (state.players.length !== 2) throw new Error('A duel needs two players.');
  Object.assign(state, {
    duel: true, phase: 'duelFlip', round: 1, firstSeat, balanced,
    startsAt: now + 5000, combatEffects: [],
    duelStats: critterIds.map(() => ({ damage: 0, blocked: 0, cards: {} })),
  });
  for (const player of state.players) {
    if (balanced) player.hp = player.maxHp = 40;
    Object.assign(player, { strength: 0, vulnerable: 0, frail: 0, drawPile: shuffle(state, player.deck) });
  }
  return state;
}

export function advanceDuelFlip(state, now) {
  if (state?.phase !== 'duelFlip' || now < state.startsAt) return state;
  const next = structuredClone(state);
  next.phase = 'combat';
  next.players[1 - next.firstSeat].block = 10;
  beginDuelTurn(next, next.firstSeat);
  return next;
}

function beginDuelTurn(state, seat) {
  const player = state.players[seat];
  if (player.poison > 0) {
    const damage = Math.min(player.hp, player.poison);
    player.hp -= damage;
    player.poison -= 1;
    if (state.duelStats) state.duelStats[1 - seat].damage += damage;
    log(state, `${critterName(player)} loses ${damage} HP to Poison.`);
    if (player.hp === 0) {
      finishDuel(state, 1 - seat);
      return;
    }
  }
  Object.assign(player, { block: 0, energy: TURN_ENERGY, companionUsed: false });
  if (player.practiceOpening) {
    const { block, energy } = player.practiceOpening;
    Object.assign(player, { block, energy });
    delete player.practiceOpening;
  }
  drawHand(state, player);
  startTurn(state, seat);
}

function finishDuel(state, winner) {
  state.phase = 'duelResult';
  state.winner = winner;
}

function applyDuelAction(state, action) {
  if (action.type === 'surrender' && ['duelFlip', 'combat'].includes(state.phase)) {
    const next = structuredClone(state);
    finishDuel(next, 1 - action.player);
    next.duelEnd = 'surrender';
    return next;
  }
  if (state.phase === 'duelFlip') throw new Error('Combat starts after the coin flip.');
  if (!canTakeTurn(state, action.player)) throw new Error('Wait for your turn in the duel.');
  const next = structuredClone(state);
  const player = next.players[action.player];
  if (action.type === 'endTurn') {
    player.discardPile.push(...player.hand);
    player.hand = [];
    player.energy = 0;
    const other = 1 - action.player;
    if (other === next.firstSeat) next.round += 1;
    beginDuelTurn(next, other);
    return next;
  }
  const opponent = duelOpponent(next, action.player);
  next.enemies = [opponent];
  const card = player.hand[action.cardIndex];
  const actingStats = next.duelStats?.[action.player];
  const recordDamage = actingStats ? (_target, blocked, hpLoss) => {
    actingStats.damage += hpLoss;
    next.duelStats[1 - action.player].blocked += blocked;
  } : undefined;
  if (action.type === 'play') {
    playCard(next, action, { hit: recordDamage });
    if (actingStats) actingStats.cards[card] = (actingStats.cards[card] ?? 0) + 1;
  }
  else if (action.type === 'companionStrike') playCompanionMove(next, action, { hit: recordDamage });
  else throw new Error('Choose a duel action.');

  const defender = next.players[1 - action.player];
  Object.assign(defender, {
    hp: opponent.hp, block: opponent.block, vulnerable: opponent.vulnerable,
    frail: opponent.frail, poison: opponent.poison, marked: opponent.marked,
  });
  next.enemies = [];
  if (defender.hp === 0) finishDuel(next, action.player);
  return next;
}

function hit(target, amount, pierce = false) {
  const vulnerable = target.vulnerable > 0;
  if (vulnerable) {
    amount = Math.floor(amount * 1.5);
    target.vulnerable -= 1;
  }
  const blocked = pierce ? 0 : Math.min(amount, target.block);
  target.block -= blocked;
  const dealt = Math.min(target.hp, amount - blocked);
  target.hp -= dealt;
  return { amount, blocked, dealt, vulnerable };
}

function damageDetails(impact, multiplier, { warded = false, bond = false } = {}) {
  const { amount, blocked, dealt, vulnerable } = impact;
  const details = [];
  if (multiplier !== 1) details.push(multiplier > 1 ? 'super effective ×1.5' : 'resisted ×0.75');
  if (warded) details.push('Briar Ward halves damage');
  if (vulnerable) details.push('Vulnerable ×1.5');
  if (bond) details.push(`Bond Strike +${BOND_DAMAGE}`);
  const overkill = amount - blocked - dealt;
  if (overkill) details.push(`${overkill} overkill`);
  const block = blocked ? ` · ${blocked} blocked` : '';
  const modifiers = details.length ? ` (${details.join(', ')})` : '';
  return block + modifiers;
}

function gainBlock(unit, amount) {
  if (!amount) return 0;
  if (unit.frail > 0) {
    amount = Math.max(0, amount - FRAIL_BLOCK_LOSS);
    unit.frail -= 1;
  }
  unit.block += amount;
  return amount;
}

function healableHp(target) {
  return target.hp > 0 ? Math.max(0, target.maxHp - target.hp) : 0;
}

function heal(target, amount) {
  const recovered = Math.min(amount, healableHp(target));
  target.hp += recovered;
  return recovered;
}

export function previewRivalHealing(state, enemy, intent = enemy.intent) {
  if (intent?.type === 'shadowWard') {
    const target = state.enemies.indexOf(enemy);
    const amount = target < 0 ? 0 : Math.min(SHADOW_WARD_HEAL, healableHp(enemy));
    return { target, amount, limit: SHADOW_WARD_HEAL };
  }
  if (intent?.type !== 'mendRivals') return null;
  let target = -1;
  let missingHp = 0;
  for (const [index, rival] of state.enemies.entries()) {
    const missing = healableHp(rival);
    if (rival !== enemy && missing > missingHp) {
      target = index;
      missingHp = missing;
    }
  }
  const limit = intent.amount;
  return { target, amount: Math.min(limit, missingHp), limit };
}

const REGULAR_WINS_PER_LEVEL = 3;

function priorRegularWins(state) {
  return state.path.slice(0, state.encounter).filter((id, level) =>
    TRAIL[level].some((route) => route.id === id && route.difficulty === 'Standard')).length;
}

export function regularWinsUntilLevelUp(state) {
  return state.shortCampaign ? REGULAR_WINS_PER_LEVEL - priorRegularWins(state) % REGULAR_WINS_PER_LEVEL : null;
}

function finishEncounter(state) {
  const encounter = getEncounter(state);
  state.eliteReward = isEliteRoute(encounter);
  if (encounter.difficulty === 'Standard' && regularWinsUntilLevelUp(state) === 1) state.regularLevelUp = true;
  const recovery = state.eliteReward ? 3 : 2;
  for (const player of state.players) {
    heal(player, recovery * player.perks.filter((perk) => perk === 'renewal').length);
  }
  state.phase = 'reward';
  state.hardReward = encounter.hardReward === true;
  const available = state.path.flatMap((id, level) =>
    routesForCampaignLevel(level, state.distinctRivalLevels?.includes(level)).find((route) => route.id === id)?.enemies.flatMap((enemy) => CARD_UNLOCKS[enemy.animal] ?? []) ?? []);
  const pool = [...new Set([...available, ...BASIC_CARDS, 'spark', 'ward', 'thorns', 'moonmend', 'avalanche', 'sanctuary'])];
  const { trialReward } = encounter;
  const { actIndex, level, bossLevel } = trailPosition(state.encounter);
  const useFlexibleSlot = actIndex === 0 && level >= 6 && level % 2 === 0 && !bossLevel;
  state.rewardOptions = state.players.map(() =>
    [0, 2, 3].map((cost) => shuffle(state, pool.filter((id) => CARDS[id].cost === cost))[0]));
  // Keep extra draft rolls out of the main draw and shuffle sequence.
  const bonusRandom = { seed: state.seed };
  const flexRandom = { seed: state.seed };
  const wildcardRandom = { seed: state.seed };
  const campaignRandom = { seed: mixedRunSeed(state, 0x8aea5da7) };
  const bonusPool = pool.filter((id) => [1, 'X'].includes(CARDS[id].cost) && id !== trialReward);
  for (const [seat, offers] of state.rewardOptions.entries()) {
    const bonus = bonusPool[Math.floor(nextRandom(bonusRandom) * bonusPool.length)];
    if (useFlexibleSlot) {
      const deck = new Set(state.players[seat].deck.map((id) => id.replace(/\+$/, '')));
      const middleActPool = level % 4 === 0 ? bonusPool : [...new Set([...bonusPool, ...ENERGY_CARDS])];
      const options = middleActPool.filter((id) => CARDS[id].cost === (CARDS[bonus].cost === 'X' ? 1 : 'X'));
      const newOptions = options.filter((id) => !deck.has(id));
      const flexPool = newOptions.length ? newOptions : options;
      if (flexPool.length) offers[2] = flexPool[Math.floor(nextRandom(flexRandom) * flexPool.length)];
    }
    const paths = BUILD_PATHS[state.players[seat].critterId];
    const useWildcard = !useFlexibleSlot && !paths;
    if (!useWildcard) offers.push(bonus);
    if (level % 4 === 0) {
      offers.push(ENERGY_CARDS[Math.floor(nextRandom(bonusRandom) * ENERGY_CARDS.length)]);
    }
    if (paths && (level <= 2 || level % 3 === 0)) {
      const deck = state.players[seat].deck;
      const copies = (cardId) => deck.filter((id) => id === cardId || id === cardId + '+').length;
      for (const [setup, payoff] of paths) {
        const setupCopies = copies(setup);
        const payoffCopies = copies(payoff);
        offers.push(level === 1 ? setup : level === 2 ? payoff : setupCopies <= payoffCopies ? setup : payoff);
      }
    }
    if (useWildcard) {
      const options = wildcardDraftPool.filter((id) => !offers.includes(id) && id !== trialReward);
      offers.splice(3, 0, options[Math.floor(nextRandom(wildcardRandom) * options.length)]);
    }
    if (state.shortCampaign) {
      const options = campaignDraftByCost[(state.encounter + seat) % campaignDraftByCost.length];
      offers.push(options[Math.floor(nextRandom(campaignRandom) * options.length)]);
    }
    if (trialReward) {
      const duplicate = offers.indexOf(trialReward);
      if (duplicate >= 0) {
        const replacement = pool.find((id) => !offers.includes(id) && CARDS[id].cost === CARDS[trialReward].cost);
        if (replacement) offers[duplicate] = replacement;
        else offers.splice(duplicate, 1);
      }
      offers.push(trialReward);
    }
  }
  log(state, state.eliteReward ? 'Elite defeated. Choose a level perk and take or skip a card.' : state.regularLevelUp ? 'Three regular wins. Choose a level perk and take or skip a card.' : 'The pack prevails. Take or skip a card.');
}

function recordEffect(state, kind, move, actor, targets, support = []) {
  const effects = state.combatEffects ??= [];
  effects.push({ id: (effects.at(-1)?.id ?? 0) + 1, kind, move, actor, targets, support });
  if (effects.length > 24) effects.shift();
}

function supportSnapshot(state) {
  return state.players.map(({ hp, block, energy, reserveEnergy, strength }) => ({ hp, block, energy, reserveEnergy, strength }));
}

function supportChanges(state, before) {
  return state.players.flatMap((player, seat) => {
    const previous = before[seat];
    const effects = [];
    if (player.hp > previous.hp) effects.push('heal');
    if (player.block > previous.block) effects.push('block');
    if (player.energy > previous.energy || player.reserveEnergy > previous.reserveEnergy) effects.push('energy');
    if (player.strength > previous.strength) effects.push('strength');
    return effects.map((effect) => ({ seat, effect }));
  });
}

function playCard(state, action, report) {
  const player = state.players[action.player];
  if (!Number.isInteger(action.cardIndex) || action.cardIndex < 0 || action.cardIndex >= player.hand.length) {
    throw new Error('Choose a card from your hand.');
  }
  const card = CARDS[player.hand[action.cardIndex]];
  if (!canAffordCard(card, player.energy)) throw new Error('You need more energy to play this card.');
  const enemy = card.target === 'enemy' && Number.isInteger(action.target) ? state.enemies[action.target] : null;
  if (card.target === 'enemy' && (!enemy || enemy.hp === 0)) {
    throw new Error('Choose a living enemy.');
  }

  const variable = card.cost === 'X';
  const cost = variable ? player.energy : card.cost;
  player.energy -= cost;
  player.hand.splice(action.cardIndex, 1);
  if (!card.exhaust) player.discardPile.push(card.id);
  log(state, `${critterName(player)} plays ${card.name}${variable ? ` with ${cost} energy` : ''}.`);

  let target = action.target;
  let lastHitTarget;
  const targets = [];
  const before = supportSnapshot(state);
  const repeats = variable ? cost : 1;
  for (let repeat = 0; repeat < repeats; repeat += 1) {
    if (card.target === 'enemy' && state.enemies[target].hp === 0) {
      target = state.enemies.findIndex((rival) => rival.hp > 0);
      if (target < 0) break;
    }
    resolveCardEffect(state, player, card, target, player.critterId, report?.hit);
    if (card.target === 'enemy') targets.push(target);
    if (card.damage) lastHitTarget = target;
  }
  if (player.block > before[player.id].block && !player.emberGuardUsed && player.bossPerks?.includes('emberGuard')) {
    player.emberGuardUsed = true;
    player.reserveEnergy += 1;
    log(state, `${critterName(player)} banks 1 energy with Ember Guard.`);
  }
  recordEffect(state, 'card', card.id, action.player, targets, supportChanges(state, before));
  if (lastHitTarget !== undefined) finishAttackAction(state, { player: action.player, target: lastHitTarget }, report);
}

function defeatEnemy(state, enemy, seat = state.activePlayer, poisonOwner = seat) {
  enemy.intent = null;
  const poison = Math.floor((enemy.poison ?? 0) / 2);
  const player = state.players[poisonOwner];
  if (poison && player?.bossPerks?.includes('venomBloom')) {
    const survivor = state.enemies.find(({ hp }) => hp > 0);
    if (survivor) {
      survivor.poison = (survivor.poison ?? 0) + poison;
      survivor.poisonOwner = poisonOwner;
      log(state, `Venom Bloom spreads ${poison} Poison to ${survivor.name}.`);
    }
  }
  if (enemy.poison) enemy.poison = 0;
  state.gold += enemy.gold;
  log(state, `${enemy.name} falls. The pack earns ${enemy.gold} gold.`);
  dropPotion(state, enemy, seat);
}

function dropPotion(state, enemy, seat) {
  // Use a separate seeded stream so drops never change draws or reward rolls.
  const random = { seed: state.potionSeed ?? ((state.seed ^ 0x9e3779b9) >>> 0) };
  const roll = nextRandom(random);
  state.potionSeed = random.seed;
  if (roll >= 0.1) return;
  const player = state.players[seat];
  const potions = player.potions ??= [];
  const id = potionIds[Math.floor(roll * 10 * potionIds.length)];
  const item = POTIONS[id];
  if (potions.length >= POTION_LIMIT) {
    log(state, `${enemy.name} drops ${item.name}, but ${critterName(player)}’s pouch is full.`);
    return;
  }
  potions.push(id);
  (state.potionFinds ??= []).push({ id, seat: player.id });
  log(state, `${critterName(player)} finds ${item.name}.`);
}

function duelEffects(state, card) {
  if (!state.balanced) return card;
  const capped = { ...card };
  for (const [effect, limit] of Object.entries({
    damage: card.cost === undefined ? 5 : card.cost === 1 ? 8 : 12,
    block: 7, allyBlock: 4, heal: 3, guardedHeal: 3, allyHeal: 3, strength: 2,
  })) {
    if (card[effect] > limit) capped[effect] = limit;
  }
  return capped;
}

function resolveCardEffect(state, player, card, target, attackerId, reportDamage) {
  card = duelEffects(state, card);
  const ally = (state.duel ? player : state.players[1 - player.id]) ?? player;
  const enemy = state.enemies[target];
  const guardedHeal = player.block > 0 ? card.guardedHeal ?? 0 : 0;
  let energy = (card.energy ?? 0) + (player.energy === 0 ? card.emptyEnergy ?? 0 : 0) +
    (player.block > 0 ? card.guardedEnergy ?? 0 : 0) + (player.hp <= player.maxHp / 2 ? card.hurtEnergy ?? 0 : 0);
  if (card.damage) {
    const bond = ally !== player && !state.bondTriggered && state.lastAttacker === ally.id && state.lastTarget === target;
    const woundedBonus = enemy.hp <= enemy.maxHp / 2 ? card.woundedBonus ?? 0 : 0;
    const ambush = player.hardPerk === 'ambush' && !player.ambushUsed ? HARD_PERKS.ambush.damage : 0;
    const spentBlock = Math.min(player.block, card.spendBlock ?? 0);
    player.block -= spentBlock;
    const spentReserve = Math.min(player.reserveEnergy, card.spendReserve ?? 0);
    player.reserveEnergy -= spentReserve;
    const poisonBonus = Math.min((enemy.poison ?? 0) * 2, card.poisonDamageCap ?? 0);
    const vulnerableBonus = enemy.vulnerable ? card.vulnerableBonus ?? 0 : 0;
    if (enemy.vulnerable && card.vulnerableBlock) gainBlock(player, card.vulnerableBlock);
    const damage = card.damage + player.attackBonus + player.strength + woundedBonus + ambush + spentBlock * 2 +
      poisonBonus + vulnerableBonus + spentReserve * 5 + (enemy.marked ? MARK_DAMAGE + (card.markedBonus ?? 0) : 0) + (bond ? BOND_DAMAGE : 0);
    if (ambush) {
      player.ambushUsed = true;
      log(state, `${critterName(player)} springs a Briar Ambush.`);
    }
    const stolen = Math.min(enemy.block, card.stealBlock ?? 0);
    if (stolen) {
      enemy.block -= stolen;
      const received = gainBlock(player, stolen);
      const frail = received < stolen ? `, keeping ${received} due to Frail` : '';
      log(state, `${critterName(player)} steals ${stolen} Block from ${enemy.name} before hitting${frail}.`);
    } else if (card.stealBlock && card.cost !== 'X') {
      log(state, `${enemy.name} has no current Block to steal.`);
    }
    enemy.marked = false;
    const multiplier = matchup(CRITTERS[attackerId].type, CRITTERS[enemy.animal].type);
    const typed = typedDamage(damage, CRITTERS[attackerId].type, CRITTERS[enemy.animal].type);
    const warded = briarHealer(state, enemy);
    const impact = hit(enemy, warded ? Math.floor(typed / 2) : typed, card.pierce);
    reportDamage?.(target, impact.blocked, impact.dealt);
    state.lastAttacker = player.id;
    state.lastTarget = target;
    state.bondTriggered ||= bond;
    log(state, `${enemy.name} takes ${impact.dealt} damage${damageDetails(impact, multiplier, { warded, bond })}.`);
    if (bond && !state.bondWardUsed) {
      state.bondWardUsed = true;
      const ward = HARD_PERKS.bondWard.block * state.players.filter((member) => member.hardPerk === 'bondWard').length;
      if (ward) {
        for (const member of state.players) {
          const gained = gainBlock(member, ward);
          log(state, `Bond Ward grants ${critterName(member)} ${gained} Block.`);
        }
      }
    }
    if (enemy.hp === 0) {
      energy += card.energyOnDefeat ?? 0;
      if (!state.duel) defeatEnemy(state, enemy, player.id);
    }
  }
  if (card.strength) player.strength += card.strength;
  if (card.frailStrength && enemy.frail) player.strength += card.frailStrength;
  if (enemy?.hp > 0) {
    const applied = [];
    for (const [effect, label] of [['poison', 'Poison'], ['vulnerable', 'Vulnerable'], ['frail', 'Frail']]) {
      if (!card[effect]) continue;
      enemy[effect] = (enemy[effect] ?? 0) + card[effect];
      if (effect === 'poison' && !state.duel) enemy.poisonOwner = player.id;
      applied.push(`${card[effect]} ${label}`);
    }
    if (card.mark) {
      enemy.marked = true;
      applied.push('Marked');
    }
    if (applied.length) log(state, `${enemy.name} gains ${applied.join(', ')}.`);
  }
  for (const [unit, amount] of [[player, card.block], [ally, card.allyBlock]]) {
    if (!amount || unit.hp <= 0) continue;
    const gained = gainBlock(unit, amount);
    log(state, `${critterName(unit)} gains ${gained} Block.`);
  }
  if (energy) {
    player.energy += energy;
    log(state, `${critterName(player)} gains ${energy} energy.`);
  }
  if (card.nextEnergy) player.reserveEnergy += card.nextEnergy;
  if (card.allyEnergy && ally.hp > 0) {
    if (state.simultaneous && canTakeTurn(state, ally.id)) ally.energy += card.allyEnergy;
    else ally.reserveEnergy += card.allyEnergy;
  }
  if (card.selfFrail) player.frail = (player.frail ?? 0) + card.selfFrail;
  const selfHeal = (card.heal ?? 0) + guardedHeal;
  if (selfHeal) heal(player, selfHeal);
  if (card.allyHeal) heal(ally, card.allyHeal);
}

function enemyAttack(state, enemy, player, amount, reportHit) {
  if (player.hp === 0) return;
  const attacker = CRITTERS[enemy.animal].type;
  const defender = CRITTERS[player.critterId].type;
  const multiplier = matchup(attacker, defender);
  const impact = hit(player, typedDamage(amount, attacker, defender));
  reportHit?.(player.id, impact.amount, impact.blocked, impact.dealt);
  log(state, `${enemy.name} deals ${impact.dealt} damage to ${critterName(player)}${damageDetails(impact, multiplier)}.`);
  if (player.hp === 0) log(state, `${critterName(player)} is down.`);
}

function openingSurge(state, enemy, reportHit) {
  const targets = state.players.filter(({ hp }) => hp > 0).map(({ id }) => id);
  recordEffect(state, 'rival', 'openingSurge', state.enemies.indexOf(enemy), targets);
  let fullyBlocked = false;
  for (const player of state.players) {
    const { hp, block } = player;
    enemyAttack(state, enemy, player, enemy.intent.amount, reportHit);
    fullyBlocked ||= player.hp === hp && player.block < block;
  }
  enemy.intent = { type: 'spentSurge' };
  log(state, `${enemy.name} unleashes Opening Surge.`);
  if (!fullyBlocked) return false;
  for (const rival of state.enemies) {
    if (rival.hp === 0) continue;
    rival.block = 0;
    rival.vulnerable += 1;
    if (rival.intent?.type === 'guard') rival.intent = { type: 'brokenGuard' };
  }
  log(state, 'The blocked surge strips rival Block and leaves the rivals Vulnerable.');
  return true;
}

function checkPackDefeat(state) {
  if (state.players.some(({ hp }) => hp > 0)) return false;
  state.phase = 'defeat';
  log(state, 'The woods claim the pack.');
  return true;
}

function resolveSurgeRecoil(state, seat, reportRecoil) {
  for (const [index, rival] of state.enemies.entries()) {
    if (rival.hp === 0) continue;
    const damage = Math.min(rival.hp, Math.ceil(rival.maxHp * FLOODGATE_RECOIL_PERCENT / 100));
    rival.hp -= damage;
    reportRecoil?.(index, damage);
    log(state, `Surge recoil costs ${rival.name} ${damage} HP.`);
    if (rival.hp === 0) defeatEnemy(state, rival, seat);
  }
}

function finishAttackAction(state, { player: playerIndex, target }, report) {
  if (state.duel) return;
  if (state.enemies.every(({ hp }) => hp === 0)) {
    finishEncounter(state);
    return;
  }
  const surger = state.enemies.find(({ intent }) => intent?.type === 'openingSurge');
  if (!surger) return;
  if (state.enemies[target] === surger) {
    surger.intent.focusedAttacks = (surger.intent.focusedAttacks ?? 0) + 1;
  }
  surger.intent.attacksRemaining -= 1;
  if (surger.intent.attacksRemaining > 0) return;
  const pressedSurger = surger.intent.focusedAttacks === OPENING_SURGE_ATTACKS;
  const blocked = openingSurge(state, surger, report?.surgeHit);
  if (checkPackDefeat(state)) return;
  if (!blocked && pressedSurger) resolveSurgeRecoil(state, playerIndex, report?.recoil);
  if (state.enemies.every(({ hp }) => hp === 0)) finishEncounter(state);
  else if (state.players[playerIndex].hp === 0) finishTurn(state, playerIndex);
  else if (state.simultaneous && !canTakeTurn(state, state.activePlayer)) state.activePlayer = playerIndex;
}

function finishTurn(state, playerIndex) {
  const player = state.players[playerIndex];
  player.discardPile.push(...player.hand);
  player.hand = [];
  player.energy = 0;
  if (player.hp > 0 && player.poison > 0) {
    const damage = Math.min(player.hp, player.poison);
    player.hp -= damage;
    player.poison -= 1;
    log(state, `${critterName(player)} loses ${damage} HP to Poison.`);
    if (checkPackDefeat(state)) return;
  }

  if (state.simultaneous) {
    state.endedTurns[playerIndex] = true;
    const remaining = state.players.findIndex(({ id }) => canTakeTurn(state, id));
    if (remaining !== -1) {
      state.activePlayer = remaining;
      return;
    }
  } else if (playerIndex === 0 && state.players[1]?.hp > 0) {
    startTurn(state, 1);
    return;
  }

  resolveRivals(state);
  if (state.phase !== 'combat') return;
  if (state.enemies.every((enemy) => enemy.hp === 0)) {
    finishEncounter(state);
    return;
  }
  state.round += 1;
  beginRound(state);
}

function resolveRivals(state, reportHit) {
  for (const [index, enemy] of state.enemies.entries()) {
    if (enemy.hp === 0) continue;
    if (enemy.poison > 0) {
      recordEffect(state, 'rival', 'poison', index, []);
      const damage = Math.min(enemy.hp, enemy.poison);
      enemy.hp -= damage;
      enemy.poison -= 1;
      log(state, `${enemy.name} loses ${damage} HP to Poison.`);
      if (enemy.hp === 0) {
        defeatEnemy(state, enemy, state.activePlayer, enemy.poisonOwner);
        continue;
      }
    }
    enemy.block = 0;
    const { type, amount, target } = enemy.intent;
    if (type === 'spentSurge' || type === 'brokenGuard') continue;
    const recovery = previewRivalHealing(state, enemy);
    const team = state.players.filter(({ hp }) => hp > 0).map(({ id }) => id);
    if (type !== 'openingSurge') {
      const targets = type === 'eclipse' || type === 'teamAttack' ? team : team.includes(target) ? [target] : team.slice(0, 1);
      const self = defensiveIntents.has(type);
      const mend = type === 'mendRivals' && recovery.amount > 0 ? [recovery.target] : [];
      recordEffect(state, 'rival', type, index, self ? mend : targets);
    }
    if (type === 'guard') {
      const gained = gainBlock(enemy, amount);
      log(state, `${enemy.name} raises ${gained} Block.`);
    } else if (type === 'mendRivals') {
      if (recovery.amount > 0) {
        const rival = state.enemies[recovery.target];
        const recovered = heal(rival, recovery.amount);
        log(state, `${enemy.name} mends ${rival.name} for ${recovered} HP.`);
      }
    } else if (type === 'rally') {
      enemy.strength = (enemy.strength ?? 0) + amount;
      log(state, `${enemy.name} rallies and gains ${amount} Strength.`);
    } else if (type === 'shadowWard') {
      const gained = gainBlock(enemy, amount);
      const recovered = heal(enemy, recovery.amount);
      log(state, `${enemy.name} uses Shadow Ward, gaining ${gained} Block and healing ${recovered} HP.`);
    } else if (type === 'eclipse') {
      state.players.forEach((teammate) => {
        enemyAttack(state, enemy, teammate, amount, reportHit);
        if (teammate.hp > 0) teammate.vulnerable += 1;
      });
      log(state, `${enemy.name} casts Eclipse, making surviving familiars Vulnerable.`);
    } else if (type === 'teamAttack') {
      state.players.forEach((teammate) => enemyAttack(state, enemy, teammate, amount, reportHit));
    } else if (type === 'openingSurge') {
      openingSurge(state, enemy, reportHit);
    } else {
      const victim = state.players[target]?.hp > 0 ? target : state.players.findIndex((unit) => unit.hp > 0);
      const defender = state.players[victim];
      enemyAttack(state, enemy, defender, amount, reportHit);
      if ((type === 'frailAttack' || type === 'crownCurse') && defender.hp > 0) {
        defender.frail += 1;
        if (type === 'crownCurse') defender.vulnerable += 1;
        log(state, `${critterName(defender)} becomes Frail${type === 'crownCurse' ? ' and Vulnerable' : ''}.`);
      }
    }

    if (checkPackDefeat(state)) return;
  }
}

export function previewRoundDamage(state) {
  const forecast = state.players.map(() => ({ incoming: 0, blocked: 0, hpLoss: 0 }));
  if (state.phase === 'combat') {
    resolveRivals(structuredClone(state), (seat, incoming, blocked, hpLoss) => {
      forecast[seat].incoming += incoming;
      forecast[seat].blocked += blocked;
      forecast[seat].hpLoss += hpLoss;
    });
  }
  return forecast;
}

// Reward screens saved before Elite progression keep their already-earned level-up.
export function grantsLevelUp(state) {
  return state.regularLevelUp === true || state.eliteReward !== false;
}

export const LEVEL_UP_XP = 100;

export function levelXp(state, seat) {
  if (state.phase === 'reward' && grantsLevelUp(state) && !state.rewardPicks[seat]) return LEVEL_UP_XP;
  if (state.phase !== 'combat' || !isEliteRoute(getEncounter(state))) {
    if (!state.shortCampaign) return 0;
    let wins = priorRegularWins(state);
    if (state.phase === 'reward' && getEncounter(state)?.difficulty === 'Standard') wins += 1;
    return Math.floor(LEVEL_UP_XP * (wins % REGULAR_WINS_PER_LEVEL) / REGULAR_WINS_PER_LEVEL);
  }
  const defeated = state.enemies.filter(({ hp }) => hp === 0).length;
  return Math.floor(LEVEL_UP_XP * defeated / state.enemies.length);
}

export function recruitOptions(state, seat) {
  if (state.phase !== 'reward' || !state.players[seat] || state.rewardPicks[seat]) return [];
  const offers = new Set();
  for (const enemy of state.enemies) {
    if (enemy.hp > 0 || !Object.hasOwn(CRITTER_UNLOCKS, enemy.animal)) continue;
    offers.add(recruitKey(enemy.animal, enemy.mutation));
  }
  return [...offers];
}

function draftCard(state, { player: playerIndex, cardId = null, perkId = 'fang', hardPerkId = null, bossPerkId = null, recruitId = null, recruitMutation = null }) {
  const levelUp = grantsLevelUp(state);
  if (state.rewardPicks[playerIndex]) throw new Error('You have already claimed your reward.');
  if (recruitMutation !== null && (recruitId === null || typeof recruitMutation !== 'string' || !Object.hasOwn(MUTATIONS, recruitMutation))) {
    throw new Error('Choose a defeated animal offered for recruitment.');
  }
  if (recruitId !== null && (typeof recruitId !== 'string' || !Object.hasOwn(CRITTER_UNLOCKS, recruitId) ||
      !recruitOptions(state, playerIndex).includes(recruitKey(recruitId, recruitMutation)))) {
    throw new Error('Choose a defeated animal offered for recruitment.');
  }
  if (cardId !== null && !state.rewardOptions[playerIndex].includes(cardId)) throw new Error('Choose a card offered to you.');
  if (levelUp && (typeof perkId !== 'string' || !Object.hasOwn(LEVEL_PERKS, perkId))) throw new Error('Choose a level perk.');
  if (state.hardReward) {
    if (!hardPerkOptions(state.players.length).some((perk) => perk.id === hardPerkId)) throw new Error('Choose a Hard route perk.');
  } else if (hardPerkId !== null) throw new Error('No Hard route perk is available.');

  const player = state.players[playerIndex];
  if (bossPerkId !== null && !bossPerkOptions(state, player).some(({ id }) => id === bossPerkId)) {
    throw new Error('Choose an available act boss perk.');
  }
  if (levelUp && levelPerkChoices(player).find((perk) => perk.id === perkId).maxed) throw new Error('This perk is maxed out for this run.');
  state.rewardPicks[playerIndex] = { cardId, perkId: levelUp ? perkId : null, hardPerkId };
  if (bossPerkId !== null) {
    state.rewardPicks[playerIndex].bossPerkId = bossPerkId;
    (player.bossPerks ??= []).push(bossPerkId);
    log(state, `${critterName(player)} gains ${BOSS_PERKS[bossPerkId].name} for the rest of the run.`);
  }
  if (recruitId !== null) {
    state.rewardPicks[playerIndex].recruitId = recruitId;
    if (CRITTER_UNLOCKS[recruitId].kind !== 'starter') {
      const recruits = (state.recruited ??= state.players.map(() => []))[playerIndex];
      if (!recruits.includes(recruitId)) recruits.push(recruitId);
    }
    if (recruitMutation !== null) {
      state.rewardPicks[playerIndex].recruitMutation = recruitMutation;
      const skins = (state.recruitedMutations ??= state.players.map(() => []))[playerIndex];
      const key = recruitKey(recruitId, recruitMutation);
      if (!skins.includes(key)) skins.push(key);
      (state.mutationFinds ??= []).push({ encounter: state.encounter, key });
    }
    const recruitName = recruitMutation ? MUTATIONS[recruitMutation].name + ' ' + CRITTERS[recruitId].name : CRITTERS[recruitId].name;
    log(state, `${critterName(player)} recruits ${recruitName}.`);
  }
  if (cardId !== null) player.deck.push(cardId);
  if (hardPerkId !== null) player.hardPerk = hardPerkId;
  if (levelUp) {
    player.perks.push(perkId);
    player.level += 1;
    player.maxHp += 3;
  }
  if (player.hp === 0) player.hp = Math.ceil(player.maxHp / 2);
  if (levelUp) {
    if (perkId === 'fang') player.attackBonus += 1;
    if (perkId === 'bark') {
      player.maxHp += 4;
      heal(player, 4);
    }
    if (perkId === 'renewal') heal(player, 3);
  }
  const draftResult = cardId === null ? 'skips the card' : `learns ${CARDS[cardId].name}`;
  log(state, `${critterName(player)} ${draftResult}${levelUp ? ` and reaches level ${player.level}` : ''}.`);
  if (hardPerkId !== null) log(state, `${critterName(player)} gains ${HARD_PERKS[hardPerkId].name} for the rest of the run.`);

  if (state.rewardPicks.every(Boolean)) {
    delete state.regularLevelUp;
    if (state.mysteryReward) {
      delete state.mysteryReward;
      if (trailPosition(state.encounter).bossLevel) {
        state.path[state.encounter] = 'steady';
        beginEncounter(state);
        return;
      }
    }
    if (state.encounter === (state.daily ? DAILY_LEVELS : TRAIL.length) - 1) {
      state.phase = 'victory';
      log(state, state.daily ? 'Daily challenge cleared.' : 'The pack has broken the Hollow Crown.');
      return;
    }
    if (trailPosition(state.encounter).bossLevel) {
      for (const member of state.players) member.hp = member.maxHp;
      log(state, 'The pack recovers to full health before entering the next act.');
    }
    advanceCampaignLevel(state);
    state.enemies = [];
    state.phase = 'route';
  }
}

function advanceCampaignLevel(state) {
  const stages = campaignActEncounters(trailPosition(state.encounter).actIndex, state.shortCampaign);
  const next = stages.find((encounter) => encounter > state.encounter) ?? state.encounter + 1;
  while (state.path.length < next) state.path.push(null);
  state.encounter = next;
}

function moveToCampaignTrail(state) {
  if (state.shortCampaign && state.phase === 'route' &&
      !campaignActEncounters(trailPosition(state.encounter).actIndex, true).includes(state.encounter)) {
    advanceCampaignLevel(state);
  }
}

export function migrateCampaignRun(state) {
  if (!state || state.shortCampaign || state.daily || state.duel || ['victory', 'defeat'].includes(state.phase)) return state;
  const next = structuredClone(state);
  next.shortCampaign = true;
  moveToCampaignTrail(next);
  return next;
}

function revealMystery(state) {
  const random = { seed: mixedRunSeed(state, Math.imul(state.encounter + 1, 0x85ebca6b)) };
  if (nextRandom(random) < 0.5) {
    state.path[state.encounter] = 'mystery-ambush';
    log(state, 'The mystery route is an ambush.');
    beginEncounter(state);
    return;
  }

  state.path[state.encounter] = 'mystery';
  state.phase = 'reward';
  state.round = 1;
  state.activePlayer = 0;
  state.eliteReward = false;
  delete state.regularLevelUp;
  state.hardReward = false;
  state.potionFinds = [];
  state.rewardPicks = state.players.map(() => null);
  state.rewardOptions = state.players.map(() => []);
  const pick = (items) => items[Math.floor(nextRandom(random) * items.length)];
  const find = nextRandom(random);
  // One percent of favorable outcomes, or about one in 200 mystery routes.
  if (find < 0.01) {
    const animal = pick(TRAIL[state.encounter][0].enemies).animal;
    const mutationSlots = Object.values(MUTATIONS).reduce((sum, { odds }) => sum + MUTATION_SLOTS / odds, 0);
    const mutation = mutationForSlot(Math.floor(nextRandom(random) * mutationSlots));
    const id = recruitKey(animal, mutation);
    const recruited = (state.recruited ??= state.players.map(() => []))[0];
    if (CRITTER_UNLOCKS[animal].kind !== 'starter' && !recruited.includes(animal)) recruited.push(animal);
    const skins = (state.recruitedMutations ??= state.players.map(() => []))[0];
    if (!skins.includes(id)) skins.push(id);
    (state.mutationFinds ??= []).push({ encounter: state.encounter, key: id });
    state.mysteryReward = { kind: 'mutation', id };
    log(state, `A ${MUTATIONS[mutation].name} ${CRITTERS[animal].name} joins the pack.`);
  } else if (find < 0.5 && state.players.some(({ potions }) => (potions?.length ?? 0) < POTION_LIMIT)) {
    const id = pick(potionIds);
    for (const player of state.players) {
      const potions = player.potions ??= [];
      if (potions.length >= POTION_LIMIT) continue;
      potions.push(id);
      state.potionFinds.push({ id, seat: player.id });
    }
    state.mysteryReward = { kind: 'potion', id };
    log(state, `The pack finds ${POTIONS[id].name}.`);
  } else {
    const id = pick(MYSTERY_CARDS);
    state.mysteryReward = { kind: 'card', id };
    state.rewardOptions = state.players.map(() => [id]);
    log(state, `The pack discovers ${CARDS[id].name}.`);
  }
}

export function canSkipFight(state) {
  return (state.phase === 'route' || state.phase === 'shop') && !trailPosition(state.encounter).bossLevel &&
    (state.visitedShops.includes(state.encounter) || (state.visitedCamps ?? []).includes(state.encounter));
}

function chooseRoute(state, { player, routeId }) {
  if (state.daily && routeId !== 'steady') throw new Error('The daily challenge uses the same fixed trail for everyone.');
  if (state.daily && state.encounter >= DAILY_LEVELS) throw new Error('The daily challenge is complete.');
  if (routeId === SKIP_FIGHT_ROUTE) {
    if (player !== 0) throw new Error('Player 1 chooses the route.');
    if (!canSkipFight(state)) throw new Error('Visit a merchant or finish resting at camp before continuing without a fight.');
    state.path[state.encounter] = routeId;
    advanceCampaignLevel(state);
    state.phase = 'route';
    log(state, 'The pack moves on without fighting.');
    return;
  }
  if (state.phase !== 'route') throw new Error('Choose a route from the trail map.');
  if (player !== 0) throw new Error('Player 1 chooses the route.');
  if (routeId === 'merchant') {
    if (!MERCHANTS[state.encounter] || state.visitedShops.includes(state.encounter)) {
      throw new Error('The merchant is unavailable.');
    }
    state.visitedShops.push(state.encounter);
    state.soldCards = [];
    state.soldPotions = [];
    state.phase = 'shop';
    return;
  }
  if (routeId === 'camp') {
    state.visitedCamps ??= [];
    if (!CAMPS.includes(state.encounter) || state.visitedCamps.includes(state.encounter)) throw new Error('The camp is unavailable.');
    state.visitedCamps.push(state.encounter);
    state.campChoices = state.players.map(() => null);
    state.phase = 'camp';
    return;
  }
  if (routeId === 'mystery') {
    if (!hasMysteryRoute(state.encounter)) throw new Error('Mystery routes are unavailable on campfire levels.');
    return revealMystery(state);
  }
  if (routeId === 'mystery-ambush' || !TRAIL[state.encounter].some((route) => route.id === routeId)) throw new Error('Choose an available route.');
  state.path[state.encounter] = routeId;
  if (state.shortCampaign && routeId === 'perilous' &&
      routesForCampaignLevel(state.encounter, true) !== TRAIL[state.encounter]) {
    const levels = state.distinctRivalLevels ??= [];
    if (!levels.includes(state.encounter)) levels.push(state.encounter);
  }
  beginEncounter(state);
}

function useCamp(state, action) {
  if (state.phase !== 'camp') throw new Error('Visit a camp first.');
  if (state.campChoices[action.player]) throw new Error('You already rested at this camp.');
  const player = state.players[action.player];
  if (action.choice === 'heal') {
    const amount = Math.ceil(player.maxHp * CAMP_HEAL_PERCENT / 100);
    const previous = player.hp;
    player.hp = Math.min(player.maxHp, player.hp + amount);
    log(state, `${critterName(player)} rests and restores ${player.hp - previous} HP.`);
  } else if (action.choice === 'upgrade') {
    const index = action.cardIndex;
    if (!Number.isInteger(index) || index < 0 || index >= player.deck.length) throw new Error('Choose a card to upgrade.');
    const id = player.deck[index];
    if (id.endsWith('+') || !CARDS[`${id}+`]) throw new Error('Choose a card that has not been upgraded.');
    player.deck[index] = `${id}+`;
    log(state, `${critterName(player)} upgrades ${CARDS[id].name}.`);
  } else if (action.choice === 'remove') {
    removeRunCard(state, action.player, action.cardIndex);
  } else throw new Error('Choose to heal, upgrade, or remove a card.');
  state.campChoices[action.player] = action.choice;
  if (state.campChoices.every(Boolean)) {
    state.phase = 'route';
    moveToCampaignTrail(state);
  }
}

function buyCard(state, { player, cardId }) {
  if (state.phase !== 'shop') throw new Error('Visit a merchant to buy cards.');
  const item = MERCHANTS[state.encounter].stock.find((offer) => offer.id === cardId);
  if (!item || state.soldCards.includes(cardId)) throw new Error('That card is unavailable.');
  if (state.gold < item.price) throw new Error('The pack needs more gold.');
  state.gold -= item.price;
  state.soldCards.push(cardId);
  const buyer = state.players[player];
  buyer.deck.push(cardId);
  log(state, `${critterName(buyer)} buys ${CARDS[cardId].name} for ${item.price} gold.`);
}

function buyPotion(state, { player, potionId }) {
  if (state.phase !== 'shop') throw new Error('Visit a merchant to buy potions.');
  const sold = state.soldPotions ??= [];
  if (typeof potionId !== 'string' || !Object.hasOwn(POTIONS, potionId) || sold.includes(potionId)) throw new Error('That potion is unavailable.');
  const buyer = state.players[player];
  const potions = buyer.potions ??= [];
  if (potions.length >= POTION_LIMIT) throw new Error('Your potion pouch is full.');
  const price = potionPrice(state.encounter, potionId);
  if (state.gold < price) throw new Error('The pack needs more gold.');
  state.gold -= price;
  potions.push(potionId);
  sold.push(potionId);
  log(state, `${critterName(buyer)} buys ${POTIONS[potionId].name} for ${price} gold.`);
}

function usePotion(state, { player: seat, potionIndex }) {
  const player = state.players[seat];
  const id = Number.isInteger(potionIndex) ? player.potions?.[potionIndex] : null;
  if (!Object.hasOwn(POTIONS, id)) throw new Error('Choose a potion from your pouch.');
  const potion = POTIONS[id];
  if (potion.heal && player.hp === player.maxHp) throw new Error('You are already at full HP.');
  player.potions.splice(potionIndex, 1);
  if (potion.heal) heal(player, potion.heal);
  if (potion.block) gainBlock(player, potion.block);
  if (potion.strength) player.strength += potion.strength;
  log(state, `${critterName(player)} drinks ${potion.name}.`);
}

export function freeMoveAnimal(state, player) {
  return player.companionId ?? ((state.duel || state.players.length === 1) && CRITTERS[player.critterId].animal ? player.critterId : null);
}

function playCompanionMove(state, action, report) {
  const player = state.players[action.player];
  const animal = freeMoveAnimal(state, player);
  if (!animal || player.companionUsed) throw new Error('This free move cannot strike again this turn.');
  if (!Number.isInteger(action.target) || !state.enemies[action.target] || state.enemies[action.target].hp <= 0) throw new Error('Choose a living rival.');
  player.companionUsed = true;
  const ability = COMPANION_ABILITIES[animal];
  const alongside = player.companionId ? ` alongside ${critterName(player)}` : '';
  log(state, `${CRITTERS[animal].name} uses ${ability.name}${alongside}.`);
  const before = supportSnapshot(state);
  resolveCardEffect(state, player, ability, action.target, animal, report?.hit);
  if (state.enemies[action.target].hp === 0 && !player.secondWindUsed && player.bossPerks?.includes('secondWind')) {
    player.secondWindUsed = true;
    if (drawCard(state, player)) log(state, `${critterName(player)} draws a card with Second Wind.`);
  }
  recordEffect(state, 'companion', animal, action.player, [action.target], supportChanges(state, before));
  finishAttackAction(state, action, report);
}

export function previewMoveOutcome(state, action) {
  if (!canTakeTurn(state, action.player)) return null;
  const duelTarget = state.duel ? duelOpponent(state, action.player) : null;
  const enemies = duelTarget ? [duelTarget] : state.enemies;
  if (!enemies[action.target]?.hp) return null;
  const snapshot = structuredClone(state);
  if (duelTarget) snapshot.enemies = enemies;
  const hits = enemies.map(() => ({ blocked: 0, hpLoss: 0 }));
  const recoil = enemies.map(() => 0);
  const surge = state.players.map(() => null);
  const report = {
    hit(index, blocked, hpLoss) {
      hits[index].blocked += blocked;
      hits[index].hpLoss += hpLoss;
    },
    recoil(index, hpLoss) { recoil[index] += hpLoss; },
    surgeHit(seat, _incoming, blocked, hpLoss) { surge[seat] = { blocked, hpLoss }; },
  };
  if (action.type === 'play') playCard(snapshot, action, report);
  else if (action.type === 'companionStrike') playCompanionMove(snapshot, action, report);
  return { hits, recoil, surge };
}

export function previewMoveDamage(state, action) {
  const outcome = previewMoveOutcome(state, action);
  return outcome ? outcome.hits.map(({ blocked, hpLoss }, index) => ({ blocked, hpLoss: hpLoss + outcome.recoil[index] })) : null;
}

export function botAction(state, seat) {
  const player = state.players[seat];
  if (state.phase === 'reward' && !state.rewardPicks[seat]) {
    const cardId = state.rewardOptions[seat].find((id) => CARDS[id].damage && CARDS[id].cost === 1);
    return {
      type: 'draft', player: seat, cardId: cardId ?? null,
      perkId: levelPerkChoices(player).find((perk) => !perk.maxed)?.id,
      hardPerkId: state.hardReward ? hardPerkOptions(state.players.length)[0].id : null,
    };
  }
  if (state.phase === 'camp' && !state.campChoices[seat]) {
    return { type: 'camp', player: seat, choice: 'heal' };
  }
  if (!canTakeTurn(state, seat)) return null;

  const enemies = state.duel ? [duelOpponent(state, seat)] : state.enemies;
  const target = enemies.reduce((best, enemy, index) =>
    enemy.hp > 0 && (best === -1 || enemy.hp < enemies[best].hp) ? index : best, -1);
  if (target === -1) return { type: 'endTurn', player: seat };
  if (!player.companionUsed && freeMoveAnimal(state, player)) {
    return { type: 'companionStrike', player: seat, target };
  }

  let best = null;
  let highest = 0;
  const threatened = player.block < (state.duel ? 6 : 4);
  for (const [index, id] of player.hand.entries()) {
    const card = CARDS[id];
    if (!canAffordCard(card, player.energy)) continue;
    const score = (card.damage ?? 0) + (card.poison ?? 0) * 2 + (card.block ?? 0) * (threatened ? 1.4 : 0.3) +
      Math.min(player.maxHp - player.hp, card.heal ?? 0) * 2 + (card.energy ?? 0) * 2;
    if (score > highest) {
      highest = score;
      best = { type: 'play', player: seat, cardIndex: index, ...(card.target === 'enemy' ? { target } : {}) };
    }
  }
  return best ?? { type: 'endTurn', player: seat };
}

export function applyAction(state, action) {
  if (!action || !Number.isInteger(action.player) || !state.players[action.player]) throw new Error('Choose a valid player.');
  if (state.duel) return applyDuelAction(state, action);
  if (action.type === 'camp') {
    const next = structuredClone(state);
    useCamp(next, action);
    return next;
  }
  if (action.type === 'route' || action.type === 'buy' || action.type === 'buyPotion' || action.type === 'removeCard' || action.type === 'leaveShop') {
    const next = structuredClone(state);
    if (action.type === 'route') chooseRoute(next, action);
    else if (action.type === 'buy') buyCard(next, action);
    else if (action.type === 'buyPotion') buyPotion(next, action);
    else if (action.type === 'removeCard') {
      if (state.phase !== 'shop') throw new Error('Visit a merchant to remove cards.');
      removeRunCard(next, action.player, action.cardIndex);
    }
    else {
      if (state.phase !== 'shop' || action.player !== 0) throw new Error('Player 1 leads the pack back to the trail.');
      next.phase = 'route';
      moveToCampaignTrail(next);
    }
    return next;
  }
  if (action.type === 'draft') {
    if (state.phase !== 'reward') throw new Error('Rewards are available after winning an encounter.');
    const next = structuredClone(state);
    draftCard(next, action);
    return next;
  }
  if (action.type !== 'play' && action.type !== 'endTurn' && action.type !== 'companionStrike' && action.type !== 'usePotion') throw new Error('Unknown game action.');
  if (state.phase !== 'combat') throw new Error('This action requires an active battle.');
  if (!canTakeTurn(state, action.player)) {
    throw new Error(state.simultaneous ? 'Your turn is over for this round.' : 'Wait for your critter’s turn.');
  }
  const next = structuredClone(state);
  if (action.type === 'play') playCard(next, action);
  else if (action.type === 'usePotion') usePotion(next, action);
  else if (action.type === 'companionStrike') playCompanionMove(next, action);
  else finishTurn(next, action.player);
  return next;
}
