import assert from 'node:assert/strict';
import test from 'node:test';
import { applyAction, createRun, getEnemyIntent, TRAIL } from '../game.mjs';
import { intentLabel } from '../views.mjs';

test('Mend forecasts and logs actual recovery capped at the ally’s missing HP', () => {
  const run = createRun(['fox'], 12);
  run.encounter = 11;
  run.path = Array(11).fill('steady');
  const route = TRAIL[11][0];
  const intent = getEnemyIntent(run, route, 1, 1);
  const rule = 'Heals the living ally missing the most HP for up to 14 HP';
  assert.equal(intentLabel(intent, route.enemies[1], run), rule);

  const fight = applyAction(run, { type: 'route', player: 0, routeId: route.id });
  const [patient, healer] = fight.enemies;
  const label = () => intentLabel(healer.intent, healer, fight, true);
  assert.equal(label(), 'Mend · ally at full HP');
  assert.match(intentLabel(healer.intent, healer, fight), /All living allies are currently at full HP/);
  patient.hp -= 3;
  const healerHp = --healer.hp;
  assert.equal(label(), `${patient.name} +3 HP`);
  const after = applyAction(fight, { type: 'endTurn', player: 0 });
  assert.equal(after.enemies[0].hp - patient.hp, 3);
  assert.equal(after.enemies[1].hp, healerHp);
  assert.ok(after.log.includes(`${healer.name} mends ${patient.name} for 3 HP.`));
  patient.hp = 0;
  assert.equal(label(), 'No other rival to mend');
});

test('Mend chooses one eligible ally, breaking equal missing HP by turn order', () => {
  const run = createRun(['fox'], 12);
  run.encounter = 11;
  const fight = applyAction(run, { type: 'route', player: 0, routeId: TRAIL[11][0].id });
  const [patient, healer] = fight.enemies;
  // The constructed extra rival ends the fight on its next attack, before the authored route starts another round.
  patient.hp -= 3;
  const second = { ...patient, name: 'Second rival', intent: { type: 'attack', amount: 300, target: 0 } };
  fight.enemies.push(second);
  assert.equal(intentLabel(healer.intent, healer, fight, true), `${patient.name} +3 HP`);
  second.hp = 1;
  assert.equal(intentLabel(healer.intent, healer, fight, true), 'Second rival +14 HP');
  const after = applyAction(fight, { type: 'endTurn', player: 0 });
  assert.equal(after.enemies[0].hp, patient.hp);
  assert.equal(after.enemies[2].hp, 15);
  assert.deepEqual(after.combatEffects.find(({ move }) => move === 'mendRivals').targets, [2]);
});

test('Shadow Ward reports the amount it can restore without exceeding max HP', () => {
  const run = createRun(['fox'], 12);
  run.encounter = 15;
  const firstRound = applyAction(run, { type: 'route', player: 0, routeId: TRAIL[15][0].id });
  const secondRound = applyAction(firstRound, { type: 'endTurn', player: 0 });
  const warder = secondRound.enemies[0];
  assert.equal(warder.intent.type, 'shadowWard');
  warder.hp -= 2;
  assert.match(intentLabel(warder.intent, warder, secondRound), /heal 2 HP at current health/);
  const after = applyAction(secondRound, { type: 'endTurn', player: 0 });
  assert.equal(after.enemies[0].hp, warder.maxHp);
  assert.match(after.log.find((line) => line.includes('uses Shadow Ward')), /healing 2 HP/);
});
