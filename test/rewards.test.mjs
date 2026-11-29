import assert from 'node:assert/strict';
import test from 'node:test';
import { applyAction, CARDS, CRITTERS, createRun, getCardDescription, grantsLevelUp, levelXp, LEVEL_UP_XP } from '../game.mjs';

import { ACTS, CAMPAIGN_DRAFT_CARDS, campaignActEncounters, deckLibrary, routesForCampaignLevel, SKIP_FIGHT_ROUTE, trailPosition } from '../data.mjs';
import { regularLevelProgress } from '../views.mjs';
import { validateSavedRun } from '../storage.mjs';

const route = (state, routeId = 'steady') => applyAction(state, { type: 'route', player: 0, routeId });
const draft = (state, choices = {}) => applyAction(state, { type: 'draft', player: 0, perkId: 'fang', ...choices });
const play = (state, player, target = 0) => applyAction(state, { type: 'play', player, cardIndex: 0, target });
const end = (state, player) => applyAction(state, { type: 'endTurn', player });

function win(critterIds, encounter, routeId, seed = 40) {
  const run = createRun(critterIds, seed);
  run.encounter = encounter;
  run.path = Array(encounter).fill('steady');
  const battle = route(run, routeId);
  battle.players[0].hand = ['jab', 'jab'];
  for (const enemy of battle.enemies) { enemy.hp = 1; enemy.block = 0; }
  return play(play(battle, 0), 0, 1);
}

test('standard rewards allow a take or skip without leveling up', () => {
  const won = win(['fox', 'tita'], 0, 'steady');
  won.players[0].hp = 10;
  won.players[1].hp = 12;
  const skipped = draft(won);
  assert.equal(skipped.phase, 'reward');
  assert.deepEqual(skipped.rewardPicks[0], { cardId: null, perkId: null, hardPerkId: null });
  assert.deepEqual(skipped.players[0].deck, won.players[0].deck);
  assert.equal(skipped.players[0].level, 1);
  assert.equal(skipped.players[0].attackBonus, 0);
  assert.equal(skipped.players[0].maxHp, won.players[0].maxHp);
  assert.equal(skipped.players[0].hp, 10);
  assert.throws(() => draft(skipped), /already claimed/);
  assert.throws(() => draft(skipped, { player: 1, hardPerkId: 'trailWard' }), /No Hard route perk/);
  const cardId = skipped.rewardOptions[1][0];
  const next = draft(skipped, { player: 1, cardId });
  assert.equal(next.phase, 'route');
  assert.deepEqual(next.players[1].deck, [...won.players[1].deck, cardId]);
  assert.deepEqual(route(next).players.map(({ hp }) => hp), [10, 12]);
});

test('level XP tracks defeated Elite rivals and resets for each player after claiming', () => {
  const run = createRun(['fox', 'hare'], 40);
  run.encounter = 2;
  run.path = ['steady', 'steady'];
  const weakened = (routeId) => {
    const battle = route(run, routeId);
    battle.players[0].hand = ['jab', 'jab'];
    for (const enemy of battle.enemies) Object.assign(enemy, { hp: 1, block: 0 });
    return battle;
  };

  const standard = play(weakened('steady'), 0);
  assert.equal(levelXp(standard, 0), 0);
  assert.equal(levelXp(play(standard, 0, 1), 0), 0);

  const elite = weakened('perilous');
  assert.equal(levelXp(elite, 0), 0);
  const partial = play(elite, 0);
  assert.equal(levelXp(partial, 0), LEVEL_UP_XP / 2);
  assert.equal(levelXp(partial, 1), LEVEL_UP_XP / 2);
  const won = play(partial, 0, 1);
  assert.equal(levelXp(won, 0), LEVEL_UP_XP);
  const claimed = draft(won, { hardPerkId: 'trailWard' });
  assert.equal(claimed.players[0].level, 2);
  assert.equal(levelXp(claimed, 0), 0);
  assert.equal(levelXp(claimed, 1), LEVEL_UP_XP);
  const next = draft(claimed, { player: 1, hardPerkId: 'trailWard' });
  assert.equal(next.phase, 'route');
  assert.equal(levelXp(next, 1), 0);
});

test('Hard fights and both boss variants level up even when the card is skipped', () => {
  for (const [encounter, routeId] of [[5, 'perilous'], [19, 'steady'], [39, 'perilous'], [59, 'steady']]) {
    const won = win(['fox'], encounter, routeId);
    assert.equal(won.eliteReward, true);
    const next = draft(won);
    assert.equal(next.players[0].level, 2);
    assert.equal(next.players[0].maxHp, won.players[0].maxHp + 3);
    assert.equal(next.players[0].attackBonus, 1);
    assert.deepEqual(next.players[0].deck, won.players[0].deck);
    assert.equal(next.phase, encounter === 59 ? 'victory' : 'route');
  }
  const alternate = draft(win(['fox'], 3, 'perilous'));
  assert.equal(alternate.players[0].level, 1);
});

test('claiming the level 2 reward leads to the tuned Shadow Grove encounter', () => {
  const reward = win(['fox'], 1, 'steady');
  const next = draft(reward, { cardId: reward.rewardOptions[0][0] });
  assert.equal(next.phase, 'route');
  assert.equal(next.encounter, 2);

  const standard = route(next);
  assert.deepEqual(standard.enemies.map(({ hp, intent }) => [hp, intent.type]), [
    [23, 'attack'], [18, 'attack'],
  ]);
  const hard = route(next, 'perilous');
  assert.deepEqual(hard.enemies.map(({ name, hp, intent }) => [name, hp, intent.type, intent.amount]), [
    ['Echo of the Wilds', 30, 'frailAttack', 12],
    ['Cairn of the Wilds', 25, 'attack', 9],
  ]);
});

test('level 3 Hard offers a bonus and solo perks reset at the start of each fight', () => {
  assert.equal(win(['tita'], 2, 'steady').hardReward, false);
  assert.equal(win(['tita'], 5, 'perilous').hardReward, false);
  const won = win(['tita'], 2, 'perilous');
  assert.equal(won.hardReward, true);
  assert.throws(() => draft(won), /Choose a Hard route perk/);
  assert.throws(() => draft(won, { hardPerkId: 'bondWard' }), /Choose a Hard route perk/);

  let ward = route(draft(won, { hardPerkId: 'trailWard' }));
  assert.equal(ward.players[0].block, 8);
  ward = end(ward, 0);
  assert.equal(ward.players[0].block, 0);

  let ambush = route(draft(won, { hardPerkId: 'ambush' }));
  ambush.players[0].hand = ['jab', 'jab'];
  const hp = ambush.enemies[0].hp;
  ambush = play(ambush, 0);
  assert.equal(ambush.enemies[0].hp, hp - 8);
  ambush = play(ambush, 0);
  assert.equal(ambush.enemies[0].hp, hp - 11);
});

test('both co-op perk choices count and Bond Ward triggers once per fight', () => {
  const won = win(['fox', 'tita'], 2, 'perilous');
  const oneReady = draft(won, { hardPerkId: 'bondWard' });
  assert.equal(oneReady.phase, 'reward');
  const next = draft(oneReady, { player: 1, hardPerkId: 'bondWard' });
  assert.equal(next.phase, 'route');
  let battle = route(next);
  battle.players[0].hand = ['jab'];
  battle.players[1].hand = ['jab'];
  battle = play(battle, 0);
  assert.deepEqual(battle.players.map(({ block }) => block), [0, 0]);
  battle = play(end(battle, 0), 1);
  assert.deepEqual(battle.players.map(({ block }) => block), [10, 10]);
  battle = end(battle, 1);
  battle.players[0].hand = ['jab'];
  battle.players[1].hand = ['jab'];
  battle = play(end(play(battle, 0), 0), 1);
  assert.equal(battle.bondTriggered, true);
  assert.deepEqual(battle.players.map(({ block }) => block), [0, 0]);
});

test('standard familiar drafts retain the first three slots and offer a legacy wildcard in the fourth', () => {
  const signatures = new Set(Object.values(CRITTERS).map(({ signature }) => signature));
  const expected = Object.keys(CARDS).filter((id) => !id.endsWith('+') && !signatures.has(id) && !CAMPAIGN_DRAFT_CARDS.includes(id));
  const bonusOffers = new Set();
  for (let seed = 0; seed < 512; seed += 1) {
    const won = win(['fox'], 0, 'steady', seed);
    const [offers] = won.rewardOptions;
    assert.deepEqual(offers.slice(0, 3).map((id) => CARDS[id].cost), [0, 2, 3]);
    assert.equal(offers.length, 4);
    assert.equal(new Set(offers).size, offers.length);
    assert.ok(draft(won, { cardId: offers[3] }).players[0].deck.includes(offers[3]));
    bonusOffers.add(offers[3]);
  }
  assert.deepEqual(bonusOffers, new Set(expected));
});

test('middle Act I drafts rotate the heavy slot and prefer a card missing from the deck', () => {
  const winWithDeck = (level, extraCards = []) => {
    const run = createRun(['fox'], 40);
    run.encounter = level - 1;
    run.path = Array(run.encounter).fill('steady');
    const battle = route(run);
    battle.players[0].deck.push(...extraCards);
    battle.players[0].hand = ['strike', 'strike'];
    for (const enemy of battle.enemies) {
      enemy.hp = 1;
      enemy.block = 0;
    }
    return play(play(battle, 0), 0, 1);
  };
  for (const level of [6, 8, 10, 12, 14, 16, 18]) {
    const reward = winWithDeck(level);
    const [offers] = reward.rewardOptions;
    assert.equal(offers.length, level % 4 === 0 ? 5 : 4);
    assert.deepEqual(new Set(offers.slice(2, 4).map((id) => CARDS[id].cost)), new Set([1, 'X']));
    assert.equal(new Set(offers).size, offers.length);
    assert.ok(draft(reward, { cardId: offers[2] }).players[0].deck.includes(offers[2]));
  }
  const [original] = winWithDeck(6).rewardOptions;
  const [withUpgrade] = winWithDeck(6, [original[2] + '+']).rewardOptions;
  assert.notEqual(withUpgrade[2], original[2]);
  for (const level of [5, 7, 19, 20, 26]) {
    assert.equal(CARDS[winWithDeck(level).rewardOptions[0][2]].cost, 3);
  }
});

test('each Act I trial features one selectable prize matching its route preview', () => {
  for (const [level, prize, pairedIntent] of [
    [5, 'thornbreak', 'attack'], [9, 'thorns', 'attack'],
    [13, 'sharpen', 'rally'], [17, 'starwell', 'frailAttack'],
  ]) {
    for (let seed = 0; seed < 16; seed++) {
      const run = createRun(['fox'], seed);
      run.encounter = level - 1;
      run.path = Array(run.encounter).fill('steady');
      const battle = route(run, 'trial');
      assert.deepEqual(new Set(battle.enemies.map(({ intent }) => intent.type)), new Set(['mendRivals', pairedIntent]));
      battle.players[0].hand = ['strike', 'strike'];
      for (const enemy of battle.enemies) {
        enemy.hp = 1;
        enemy.block = 0;
      }
      const reward = play(play(battle, 0), 0, 1);
      const [offers] = reward.rewardOptions;
      assert.equal(offers.length, 5);
      assert.equal(offers.at(-1), prize);
      assert.equal(new Set(offers).size, offers.length);
      const drafted = draft(reward, { cardId: prize });
      assert.equal(drafted.players[0].deck.at(-1), prize);
      assert.equal(drafted.players[0].level, 1);
    }
  }
});

test('Elites cap repeated Fang, Keen Senses and Renewal while allowing another perk', () => {
  const reward = win(['fox'], 5, 'perilous');
  reward.players[0].perks = ['fang', 'fang', 'fang', 'keen', 'keen', 'renewal', 'renewal'];
  reward.players[0].attackBonus = 3;
  const capped = draft(reward, { perkId: 'fang' });
  assert.equal(capped.players[0].attackBonus, 4);
  reward.players[0].perks.push('fang', 'fang');
  for (const perkId of ['fang', 'keen', 'renewal']) {
    assert.throws(() => draft(reward, { perkId }), /maxed out/);
  }
  const next = draft(reward, { perkId: 'bark' });
  assert.equal(next.phase, 'route');
  assert.equal(next.players[0].maxHp, reward.players[0].maxHp + 7);
  assert.equal(next.players[0].perks.filter((id) => id === 'fang').length, 5);
});

test('Renewal heals two HP per copy after ordinary wins and three after Elites', () => {
  for (const [routeId, recovered] of [['steady', 4], ['perilous', 6]]) {
    const run = createRun(['fox'], 40);
    run.encounter = 5;
    run.path = Array(5).fill('steady');
    run.players[0].hp = 10;
    run.players[0].perks = ['renewal', 'renewal'];
    const battle = route(run, routeId);
    battle.players[0].hand = ['jab', 'jab'];
    for (const enemy of battle.enemies) { enemy.hp = 1; enemy.block = 0; }
    const reward = play(play(battle, 0), 0, 1);
    assert.equal(reward.players[0].hp, 10 + recovered);
  }
});

test('short campaigns offer one new card per battle, rotating through all five costs', () => {
  const costs = [0, 1, 2, 3, 'X'];
  assert.equal(CAMPAIGN_DRAFT_CARDS.length, 40);
  assert.ok(CAMPAIGN_DRAFT_CARDS.every((id) => deckLibrary.has(id)));
  for (const cost of costs) assert.equal(CAMPAIGN_DRAFT_CARDS.filter((id) => CARDS[id].cost === cost).length, 8);

  const battle = (encounter, options) => {
    const run = createRun(['fox', 'hare'], 40, undefined, undefined, options);
    Object.assign(run, { encounter, path: Array(encounter).fill('steady') });
    const state = route(run);
    state.players[0].hand = ['jab', 'jab'];
    for (const enemy of state.enemies) Object.assign(enemy, { hp: 1, block: 0 });
    return play(play(state, 0), 0, 1);
  };
  for (const [encounter, cost] of costs.entries()) {
    const state = battle(encounter, { shortCampaign: true });
    const legacy = battle(encounter);
    assert.equal(state.seed, legacy.seed);
    for (const [seat, offers] of state.rewardOptions.entries()) {
      const [card, ...extra] = offers.filter((id) => CAMPAIGN_DRAFT_CARDS.includes(id));
      assert.deepEqual(extra, []);
      assert.equal(CARDS[card].cost, seat === 0 ? cost : costs[(encounter + 1) % costs.length]);
      assert.deepEqual(offers.filter((id) => !CAMPAIGN_DRAFT_CARDS.includes(id)), legacy.rewardOptions[seat]);
    }
    const reward = state.rewardOptions[0].find((id) => CAMPAIGN_DRAFT_CARDS.includes(id));
    assert.ok(draft(state, { cardId: reward }).players[0].deck.includes(reward));
  }
});

test('all 40 new cards and their camp upgrades play at the displayed cost', () => {
  for (const id of CAMPAIGN_DRAFT_CARDS.flatMap((base) => [base, base + '+'])) {
    const state = route(createRun(['fox', 'hare'], 73));
    state.players[0].hand = [id];
    const card = CARDS[id];
    assert.ok(card.description, id);
    const next = play(state, 0);
    assert.equal(next.players[0].energy, card.cost === 'X' ? 0 : 3 - card.cost, id);
    assert.equal(next.players[0].hand.includes(id), false, id);
    assert.equal(next.players[0].discardPile.includes(id), !card.exhaust, id);
  }
});

test('every third regular win grants a perk to both players, independent of other stops', () => {
  const run = createRun(['fox', 'hare'], 40, undefined, undefined, { shortCampaign: true });
  Object.assign(run, {
    encounter: 7,
    path: ['steady', 'mystery', 'perilous', SKIP_FIGHT_ROUTE, 'trial', 'mystery-ambush', 'steady'],
    visitedShops: [3],
  });
  assert.equal(levelXp(run, 0), 66);
  assert.match(regularLevelProgress(run), /^1 regular win to your next level-up/);
  let battle = route(run);
  battle.players[0].hand = ['jab', 'jab'];
  for (const enemy of battle.enemies) Object.assign(enemy, { hp: 1, block: 0 });
  const reward = play(play(battle, 0), 0, 1);
  assert.equal(reward.eliteReward, false);
  assert.equal(grantsLevelUp(reward), true);
  assert.equal(levelXp(reward, 0), 100);
  const partial = draft(reward, { perkId: 'shell' });
  const restored = JSON.parse(JSON.stringify({ version: 1, state: partial }));
  assert.ok(validateSavedRun(restored));
  assert.equal(levelXp(restored.state, 0), 0);
  assert.equal(levelXp(restored.state, 1), 100);
  const next = draft(restored.state, { player: 1, perkId: 'shell' });
  assert.deepEqual(next.players.map(({ level, perks }) => [level, perks]), [[2, ['shell']], [2, ['shell']]]);
  assert.equal(levelXp(next, 0), 0);
  assert.match(regularLevelProgress(next), /^3 regular wins to your next level-up/);
});

test('the two main campaign routes have different lineups and the chosen roster survives a save', () => {
  for (const encounter of ACTS.flatMap((_, act) => campaignActEncounters(act, true))) {
    const [standard, alternate] = routesForCampaignLevel(encounter, true);
    const first = standard.enemies.map(({ animal }) => animal);
    const second = alternate.enemies.map(({ animal }) => animal);
    assert.equal(second.filter((animal) => first.includes(animal)).length,
      Number(trailPosition(encounter).bossLevel), `encounter ${encounter}`);
  }
  const run = createRun(['fox'], 40, undefined, undefined, { shortCampaign: true });
  const alternate = route(run, 'perilous');
  assert.deepEqual(alternate.enemies.map(({ animal }) => animal), ['mole', 'weasel']);
  assert.ok(validateSavedRun(JSON.parse(JSON.stringify({ version: 1, state: alternate }))));
});

test('Block descriptions show the solo total and name the co-op recipient', () => {
  const solo = route(createRun(['fox'], 42));
  solo.players[0].hand = ['tombguard'];
  assert.equal(getCardDescription(solo, 0, 'tombguard', { compact: true }), 'Gain 14 Block.');
  assert.equal(play(solo, 0).players[0].block, 14);

  const coop = route(createRun(['fox', 'hare'], 42));
  coop.players[0].hand = ['tombguard'];
  assert.equal(getCardDescription(coop, 0, 'tombguard', { compact: true }), 'Gain 8 Block. Give your ally 6 Block.');
  assert.deepEqual(play(coop, 0).players.map(({ block }) => block), [8, 6]);
  assert.match(getCardDescription(solo, 0, 'circle'), /repeat for each energy spent.*Gain 7 Block/);
});
