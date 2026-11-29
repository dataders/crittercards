import assert from 'node:assert/strict';
import test from 'node:test';
import { applyAction, createRun } from '../game.mjs';

const enter = (run, routeId) => applyAction(run, { type: 'route', player: 0, routeId });
const play = (run) => applyAction(run, { type: 'play', player: 0, cardIndex: 0 });

test('boss perks spread poison, draw on a free move knockout, and bank energy once', () => {
  const run = createRun(['fox'], 40);
  run.players[0].bossPerks = ['venomBloom', 'secondWind'];
  let battle = enter(run, 'steady');
  const player = battle.players[0];
  Object.assign(battle.enemies[0], { hp: 1, block: 0, poison: 5 });
  battle = applyAction(battle, { type: 'companionStrike', player: 0, target: 0 });
  assert.equal(battle.enemies[1].poison, 2);
  assert.equal(battle.players[0].hand.length, player.hand.length + 1);
  assert.equal(battle.players[0].secondWindUsed, true);

  run.players[0].bossPerks = ['emberGuard'];
  battle = enter(run, 'steady');
  battle.players[0].hand = ['brace', 'brace'];
  battle = play(play(battle));
  assert.equal(battle.players[0].reserveEnergy, 1);
  battle = applyAction(battle, { type: 'endTurn', player: 0 });
  assert.equal(battle.players[0].energy, 4);
});

