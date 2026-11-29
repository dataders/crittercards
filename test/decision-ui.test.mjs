import assert from 'node:assert/strict';
import test from 'node:test';
import { advanceDuelFlip, applyAction, createDuel, createRun, getCardDescription, getEncounter, previewMoveDamage, previewRoundDamage } from '../game.mjs';
import { draftDeckHint, intentLabel, potionAcquisitions } from '../views.mjs';

const act = (state, action) => applyAction(state, { player: 0, ...action });
const attack = (enemy, amount) => Object.assign(enemy, { animal: 'badger', intent: { type: 'attack', amount, target: 0 } });

test('round forecast accounts for Vulnerable, shared Block across hits and lethal Poison', () => {
  const battle = act(createRun(['hudson'], 40), { type: 'route', routeId: 'steady' });
  Object.assign(battle.players[0], { block: 5, vulnerable: 1 });
  attack(battle.enemies[0], 8);
  attack(battle.enemies[1], 4);
  const before = structuredClone(battle);
  assert.deepEqual(previewRoundDamage(battle), [{ incoming: 16, blocked: 5, hpLoss: 11 }]);
  assert.deepEqual(battle, before);
  assert.equal(act(battle, { type: 'endTurn' }).players[0].hp, battle.players[0].hp - 11);
  battle.enemies[0].poison = battle.enemies[0].hp;
  assert.deepEqual(previewRoundDamage(battle), [{ incoming: 6, blocked: 5, hpLoss: 1 }]);
});

test('round forecast follows retargeting when a teammate falls', () => {
  const battle = act(createRun(['hudson', 'hudson'], 40), { type: 'route', routeId: 'steady' });
  battle.players[0].hp = 2;
  battle.players[1].block = 3;
  attack(battle.enemies[0], 7);
  attack(battle.enemies[1], 4);
  assert.deepEqual(previewRoundDamage(battle), [
    { incoming: 7, blocked: 0, hpLoss: 2 },
    { incoming: 4, blocked: 3, hpLoss: 1 },
  ]);
});

test('draft hints prefer a build partner in this deck and recognize upgrades', () => {
  assert.match(draftDeckHint('cometTrail', ['moonwoodCache', 'starChart+']), /Star Chart\+/);
  assert.match(draftDeckHint('shatteringNote', ['mark']), /Scent of Dread/);
  assert.match(draftDeckHint('chorusPrelude', ['cuttingChorus']), /Spirit Chorus/);
  assert.equal(draftDeckHint('cometTrail', ['cometTrail+', 'guard']), '');
});

test('move damage uses the selected attacker’s matchup and subtracts the target’s Block', () => {
  const battle = act(createRun(['hudson'], 40, undefined, ['hare']), { type: 'route', routeId: 'steady' });
  battle.players[0].hand = ['strike'];
  Object.assign(battle.enemies[1], { animal: 'raccoon', block: 2 });
  const before = structuredClone(battle);
  const strike = { type: 'play', player: 0, cardIndex: 0, target: 1 };
  const kick = { type: 'companionStrike', player: 0, target: 1 };
  assert.deepEqual(previewMoveDamage(battle, strike)[1], { blocked: 2, hpLoss: 2 });
  assert.deepEqual(previewMoveDamage(battle, kick)[1], { blocked: 2, hpLoss: 4 });
  assert.equal(act(battle, kick).enemies[1].hp, battle.enemies[1].hp - 4);
  assert.deepEqual(battle, before);
});

test('move damage shows where extra Flurry hits go after the first rival falls', () => {
  const battle = act(createRun(['hudson'], 40), { type: 'route', routeId: 'steady' });
  battle.players[0].hand = ['flurry'];
  Object.assign(battle.enemies[0], { hp: 1, block: 0 });
  Object.assign(battle.enemies[1], { animal: 'raccoon', block: 2 });
  const flurry = { type: 'play', player: 0, cardIndex: 0, target: 0 };
  assert.deepEqual(previewMoveDamage(battle, flurry), [
    { blocked: 0, hpLoss: 1 }, { blocked: 2, hpLoss: 4 },
  ]);
  assert.equal(act(battle, flurry).enemies[1].hp, battle.enemies[1].hp - 4);
});

test('Latch strips Block before damage in the level 3 Hard fight and reports the effect of Frail', () => {
  const run = createRun(['raccoon'], 40);
  Object.assign(run, { encounter: 2, path: ['steady', 'steady'] });
  const battle = act(run, { type: 'route', routeId: 'perilous' });
  // Construct a rival with Block and give Latch the signature card to isolate both steals.
  battle.enemies[0].block = 6;
  battle.players[0].hand = ['pilfer'];
  battle.players[0].frail = 1;
  const pilfer = { type: 'play', player: 0, cardIndex: 0, target: 0 };
  const forecast = previewMoveDamage(battle, pilfer)[0];
  const after = applyAction(battle, pilfer);
  assert.equal(forecast.blocked, 1);
  assert.equal(after.enemies[0].hp, battle.enemies[0].hp - forecast.hpLoss);
  assert.equal(after.players[0].block, 2);
  assert.equal(after.players[0].frail, 0);
  assert.ok(after.log.some((line) => /Latch steals 5 Block .*keeping 2 due to Frail/.test(line)));

  after.enemies[0].block = 2;
  const pocketPilfer = act(after, { type: 'companionStrike', target: 0 });
  assert.equal(pocketPilfer.enemies[0].block, 0);
  assert.equal(pocketPilfer.players[0].block, 4);
  assert.ok(pocketPilfer.log.some((line) => /Latch steals 2 Block/.test(line)));
});

test('both players can preview their moves in a simultaneous room until they end their turn', () => {
  const setup = createRun(['hudson', 'quinn'], 40, undefined, ['hare', 'fox'], { simultaneous: true });
  const battle = act(setup, { type: 'route', routeId: 'steady' });
  battle.players[1].hand = ['strike'];
  const guestMove = { type: 'play', player: 1, cardIndex: 0, target: 0 };
  assert.equal(battle.activePlayer, 0);
  assert.equal(previewMoveDamage(battle, guestMove)[0].hpLoss, 4);
  const waiting = act(battle, { type: 'endTurn', player: 1 });
  assert.equal(previewMoveDamage(waiting, guestMove), null);
});

test('potion alerts include duplicate pickups but ignore existing, spent, and restored potions', () => {
  const before = createRun(['raccoon', 'fox'], 40);
  before.players[0].potions = ['guardBrew'];
  before.players[1].potions = ['vigor'];
  const after = structuredClone(before);
  after.players[0].potions.push('guardBrew', 'remedy');
  after.players[1].potions.pop();
  assert.deepEqual(potionAcquisitions(after, before), [
    'Latch got a potion: Barkskin Brew.',
    'Latch got a potion: Moss Remedy.',
  ]);
  assert.deepEqual(potionAcquisitions(after, after), []);
  assert.deepEqual(potionAcquisitions(after, null), []);
});

test('the 7 × 5 attack with 4 Strength forecasts resistance, one Vulnerable hit, and Block', () => {
  const battle = act(createRun(['alba'], 40), { type: 'route', routeId: 'steady' });
  const [player] = battle.players;
  const [rival] = battle.enemies;
  // Reconstruct the reported play with Spirit Chorus+, five energy and four Strength.
  Object.assign(player, { hand: ['cuttingChorus+'], energy: 5, strength: 4 });
  Object.assign(rival, { animal: 'fox', hp: 80, maxHp: 80, block: 5, vulnerable: 1 });
  const move = { type: 'play', player: 0, cardIndex: 0, target: 0 };
  assert.match(getCardDescription(battle, 0, 'cuttingChorus+'), /Deal 11 damage per hit/);
  // Each hit is floor(11 × 0.75) after resistance. The first hit is 12 with Vulnerable.
  assert.deepEqual(previewMoveDamage(battle, move)[0], { blocked: 5, hpLoss: 39 });
  const after = act(battle, move);
  assert.equal(after.enemies[0].hp, 41);
  assert.equal(after.enemies[0].vulnerable, 0);
  assert.equal(after.log.filter((entry) => entry.includes('resisted ×0.75')).length, 5);
  assert.ok(after.log.some((entry) => entry.includes('5 blocked (resisted ×0.75, Vulnerable ×1.5)')));
  const nextRound = act(after, { type: 'endTurn' });
  assert.equal(nextRound.players[0].strength, 4);
});

test('Pilfer cannot steal Block a rival only plans to gain', () => {
  const battle = act(createRun(['raccoon'], 40), { type: 'route', routeId: 'steady' });
  const [player] = battle.players;
  const [rival] = battle.enemies;
  Object.assign(player, { hand: ['pilfer'], frail: 1 });
  Object.assign(rival, { animal: 'badger', block: 0, intent: { type: 'guard', amount: 12 } });
  const move = { type: 'play', player: 0, cardIndex: 0, target: 0 };
  assert.match(getCardDescription(battle, 0, 'pilfer'), /Steal up to 5 current Block before hitting/);
  assert.deepEqual(previewMoveDamage(battle, move)[0], { blocked: 0, hpLoss: 10 });
  const after = act(battle, move);
  assert.equal(after.players[0].block, player.block);
  assert.equal(after.players[0].frail, 1);
  assert.equal(after.enemies[0].hp, rival.hp - 10);
  assert.ok(after.log.some((entry) => entry.includes('no current Block to steal')));
});

test('a move forecast includes the recoil it will trigger when a second attack focuses the surger', () => {
  const run = createRun(['fox'], 23);
  run.encounter = 24;
  const battle = act(run, { type: 'route', routeId: 'trial' });
  const target = battle.enemies.findIndex(({ intent }) => intent.type === 'openingSurge');
  battle.players[0].hand = ['jab', 'jab'];
  const move = { type: 'play', player: 0, cardIndex: 0, target };
  const first = act(battle, move);
  const forecast = previewMoveDamage(first, move);
  const second = act(first, move);
  assert.ok(forecast[1 - target].hpLoss > 0);
  assert.deepEqual(forecast.map(({ hpLoss }) => hpLoss),
    second.enemies.map(({ hp }, index) => first.enemies[index].hp - hp));
});

test('Opening Surge explains that recoil requires a survivor', () => {
  const run = createRun(['fox'], 23, undefined, undefined, { shortCampaign: true });
  run.encounter = 24;
  const battle = act(run, { type: 'route', routeId: 'trial' });
  const target = battle.enemies.findIndex(({ intent }) => intent.type === 'openingSurge');
  // A constructed lethal start keeps the seeded draw and rival stats intact.
  battle.players[0].hp = 1;
  const first = act(battle, { type: 'companionStrike', target });
  const rival = first.enemies[target];
  assert.equal(rival.intent.attacksRemaining, 1);
  const detail = intentLabel(rival.intent, rival, first);
  const cardIndex = first.players[0].hand.indexOf('jab');
  assert.ok(cardIndex >= 0);
  const after = act(first, { type: 'play', cardIndex, target });
  assert.equal(after.phase, 'defeat');
  assert.equal(after.log.some((entry) => entry.includes('Surge recoil costs')), false);
  const condition = /If at least one familiar survives and no hit is fully blocked, recoil deals/;
  assert.match(detail, condition);
  assert.match(getEncounter(battle).subtitle, condition);
});

test('duel forecasts use the real opponent and match the tracked damage', () => {
  const setup = createDuel(['fox', 'hare'], 40, undefined, undefined, 100, { firstSeat: 0 });
  const battle = advanceDuelFlip(setup, 5100);
  battle.players[0].hand = ['strike'];
  const attack = { type: 'play', player: 0, cardIndex: 0, target: 0 };
  assert.deepEqual(previewMoveDamage(battle, attack), [{ blocked: 9, hpLoss: 0 }]);
  const struck = applyAction(battle, attack);
  assert.equal(struck.duelStats[1].blocked, 9);
  const handoff = act(struck, { type: 'endTurn' });
  handoff.players[1].hand = ['strike'];
  const reply = { ...attack, player: 1 };
  assert.deepEqual(previewMoveDamage(handoff, reply), [{ blocked: 0, hpLoss: 4 }]);
  assert.equal(applyAction(handoff, reply).duelStats[1].damage, 4);
});
