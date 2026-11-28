import assert from 'node:assert/strict';
import test from 'node:test';
import { applyAction, canTakeTurn, createDuel, duelOpponent } from '../game.mjs';
import { combat } from '../views.mjs';

function readyDuel(state) {
  for (const player of [0, 1]) state = applyAction(state, { type: 'duelReady', player });
  return state;
}

test('both fighters see one coin flip and must confirm it before combat', () => {
  const flipped = createDuel(['fox', 'hare'], 3);
  assert.equal(flipped.phase, 'duelFlip');
  assert.equal(flipped.firstSeat, 1);
  assert.deepEqual(flipped.flipReady, [false, false]);
  assert.throws(() => applyAction(flipped, { type: 'endTurn', player: 1 }), /confirm the coin flip/);
  const waiting = applyAction(flipped, { type: 'duelReady', player: 0 });
  assert.equal(waiting.phase, 'duelFlip');
  assert.deepEqual(waiting.flipReady, [true, false]);
  assert.equal(applyAction(waiting, { type: 'duelReady', player: 0 }).phase, 'duelFlip');
  const combat = applyAction(waiting, { type: 'duelReady', player: 1 });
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

  state.players[0].hp = 1;
  state = applyAction(state, { type: 'companionStrike', player: 1, target: 0 });
  assert.equal(state.phase, 'duelResult');
  assert.equal(state.winner, 1);
  assert.equal(state.gold, 0);
  assert.throws(() => applyAction(state, { type: 'endTurn', player: 1 }), /your turn/);
});

test('the second fighter gets 10 Block before any move in every duel round', () => {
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
    assert.equal(state.players[second].block, 10);
  }
});
