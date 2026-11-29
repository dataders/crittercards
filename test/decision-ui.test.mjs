import assert from 'node:assert/strict';
import test from 'node:test';
import { applyAction, createRun, previewMoveDamage, previewRoundDamage } from '../game.mjs';
import { draftDeckHint, potionAcquisitions } from '../views.mjs';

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
