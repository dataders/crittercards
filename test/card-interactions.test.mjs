import assert from 'node:assert/strict';
import test from 'node:test';
import { applyAction, createRun } from '../game.mjs';

test('Expose makes Claw Strike deal 9 damage and consume Vulnerable', () => {
  const run = createRun(['hudson'], 7);
  const battle = applyAction(run, { type: 'route', player: 0, routeId: 'steady' });
  const target = 0;

  const exposeIndex = battle.players[0].hand.indexOf('expose');
  assert.ok(exposeIndex >= 0, 'seed 7 should deal Expose');
  const exposed = applyAction(battle, { type: 'play', player: 0, cardIndex: exposeIndex, target });
  assert.equal(exposed.enemies[target].vulnerable, 1);
  assert.equal(exposed.enemies[target].hp, battle.enemies[target].hp);

  const strikeIndex = exposed.players[0].hand.indexOf('strike');
  assert.ok(strikeIndex >= 0, 'seed 7 should deal Claw Strike');
  const struck = applyAction(exposed, { type: 'play', player: 0, cardIndex: strikeIndex, target });
  // Claw Strike's 6 base damage gets the 50% Vulnerable bonus.
  assert.equal(struck.enemies[target].hp, exposed.enemies[target].hp - 9);
  assert.equal(struck.enemies[target].vulnerable, 0);
});
