import assert from 'node:assert/strict';
import test from 'node:test';
import { advanceDuelFlip, applyAction, canTakeTurn, createDailyRun, createDuel, duelOpponent, jumpDevBattle, replayDailyResult } from '../game.mjs';
import { combat } from '../views.mjs';
import { dailyLevelsCleared } from '../solo-progress.mjs';

function readyDuel(state) {
  return advanceDuelFlip(state, state.startsAt);
}

test('balanced duels normalize HP and cap Eclipse damage while full power retains it', () => {
  for (const balanced of [false, true]) {
    const state = readyDuel(createDuel(['dragon', 'fox'], 2, undefined, undefined, 1000, { balanced }));
    assert.deepEqual(state.players.map(({ hp }) => hp), balanced ? [40, 40] : [70, 33]);
    state.players[0].hand = ['eclipseNightfall'];
    const next = applyAction(state, { type: 'play', player: 0, cardIndex: 0, target: 0 });
    assert.ok(balanced ? next.players[1].hp >= 28 : next.players[1].hp < 10);
  }
});

test('daily runs share a deck, encounter, and opening hand on the same UTC date', () => {
  const day = '2026-11-28';
  const first = createDailyRun(day);
  const second = createDailyRun(day);
  const steady = { type: 'route', player: 0, routeId: 'steady' };
  assert.deepEqual(applyAction(first, steady), applyAction(second, steady));
  assert.throws(() => applyAction(first, { ...steady, routeId: 'mystery' }), /fixed trail/);
  assert.notEqual(createDailyRun('2026-11-29').seed, first.seed);
});

test('daily verification derives the score from a finished, legal replay', () => {
  const date = '2026-11-28';
  const opening = { type: 'route', player: 0, routeId: 'steady' };
  const actions = [opening];
  let state = applyAction(createDailyRun(date), opening);
  for (let turn = 0; turn < 20 && state.phase === 'combat'; turn++) {
    const action = { type: 'endTurn', player: 0 };
    actions.push(action);
    state = applyAction(state, action);
  }
  assert.equal(state.phase, 'defeat');
  assert.equal(replayDailyResult(date, actions), 0);
  assert.throws(() => replayDailyResult(date, actions.slice(0, -1)), /Finish the daily challenge/);
  assert.throws(() => replayDailyResult(date, [{ ...opening, routeId: 'mystery' }]), /fixed trail/);
});

test('combat starts automatically after a five-second coin flip', () => {
  const flipped = createDuel(['fox', 'hare'], 3, undefined, undefined, 1000);
  assert.equal(flipped.phase, 'duelFlip');
  assert.equal(flipped.firstSeat, 1);
  assert.equal(flipped.startsAt, 6000);
  assert.throws(() => applyAction(flipped, { type: 'endTurn', player: 1 }), /after the coin flip/);
  assert.equal(advanceDuelFlip(flipped, 5999), flipped);
  const combat = advanceDuelFlip(flipped, 6000);
  assert.equal(advanceDuelFlip(combat, 7000), combat);
  assert.equal(combat.phase, 'combat');
  assert.equal(combat.activePlayer, flipped.firstSeat);
});

test('duel combat alternates turns and keeps support effects on the caster', () => {
  let state = readyDuel(createDuel(['fox', 'hare'], 2));
  assert.equal(state.phase, 'combat');
  assert.equal(state.players[0].hand.length, 5);
  assert.throws(() => applyAction(state, { type: 'endTurn', player: 1 }), /your turn/);
  const html = combat({ ...state, enemies: [duelOpponent(state, 1)] }, { room: { seat: 1 }, newCards: [] });
  assert.match(html, /Waiting for/);
  assert.match(html, /Opponent/);

  state.players[0].hand = ['cover'];
  state = applyAction(state, { type: 'play', player: 0, cardIndex: 0 });
  assert.ok(state.players[0].block > 0);
  assert.equal(state.players[1].block, 10);
  state = applyAction(state, { type: 'endTurn', player: 0 });
  assert.ok(canTakeTurn(state, 1));
  assert.equal(state.players[1].energy, 3);
  assert.equal(state.players[1].hand.length, 5);
  assert.ok(state.players[0].block > 0);

  state.players[1].hand = ['strike'];
  state.players[0].block = 1;
  state = applyAction(state, { type: 'play', player: 1, cardIndex: 0, target: 0 });
  assert.ok(state.players[0].hp < state.players[0].maxHp);
  assert.equal(state.players[0].block, 0);
  assert.equal(state.players[1].hp, state.players[1].maxHp);
  assert.ok(state.log.some((line) => /takes \d+ damage · 1 blocked/.test(line)));
  assert.equal(state.duelStats[0].blocked, 1);
  assert.equal(state.duelStats[1].damage, state.players[0].maxHp - state.players[0].hp);
  assert.deepEqual(state.duelStats[1].cards, { strike: 1 });

  state.players[0].hp = 1;
  state = applyAction(state, { type: 'companionStrike', player: 1, target: 0 });
  assert.equal(state.phase, 'duelResult');
  assert.equal(state.winner, 1);
  assert.equal(state.gold, 0);
  assert.throws(() => applyAction(state, { type: 'endTurn', player: 1 }), /your turn/);
});

test('the second fighter gets 10 Block before the opening turn only', () => {
  for (const seed of [2, 3]) {
    let state = readyDuel(createDuel(['fox', 'hare'], seed));
    const first = state.activePlayer;
    const second = 1 - first;
    assert.equal(state.players[first].block, 0);
    assert.equal(state.players[second].block, 10);

    state.players[first].hand = ['strike'];
    const hp = state.players[second].hp;
    state = applyAction(state, { type: 'play', player: first, cardIndex: 0, target: 0 });
    assert.ok(state.players[second].block < 10);
    assert.equal(state.players[second].hp, hp);

    state = applyAction(state, { type: 'endTurn', player: first });
    assert.equal(state.round, 1);
    assert.equal(state.players[second].block, 0);
    state = applyAction(state, { type: 'endTurn', player: second });
    assert.equal(state.round, 2);
    assert.equal(state.activePlayer, first);
    assert.equal(state.players[second].block, 0);
  }
});

test('Daily Challenge finishes at the first act boss', () => {
  const level19 = jumpDevBattle(createDailyRun('2026-11-28'), 19, 1, { scene: 'reward' });
  const level20 = applyAction(level19, { type: 'draft', player: 0 });
  assert.equal(level20.encounter, 19);
  assert.equal(level20.phase, 'route');
  const bossReward = jumpDevBattle(level20, 20, 1, { scene: 'reward' });
  const victory = applyAction(bossReward, { type: 'draft', player: 0 });
  assert.equal(victory.phase, 'victory');
  assert.equal(dailyLevelsCleared(victory), 20);
});
