import assert from 'node:assert/strict';
import test from 'node:test';
import { MUTATIONS, MUTATION_SLOTS, mutationForSlot, parseRecruitKey } from '../data.mjs';
import { applyAction, createRun, recruitOptions } from '../game.mjs';
import { savedRewardChoices, validateSavedRun } from '../storage.mjs';

const act = (state, action) => applyAction(state, { player: 0, ...action });
const route = (state) => act(state, { type: 'route', routeId: 'steady' });
const snapshot = (state) => JSON.parse(JSON.stringify(state));
const seeds = Object.fromEntries(Object.keys(MUTATIONS).map((mutation) => {
  for (let seed = 0; seed < 20000; seed++) {
    const battle = route(createRun(['hudson'], seed));
    if (battle.enemies[0].mutation === mutation) return [mutation, seed];
  }
  throw Error('No seed for ' + mutation);
}));

test('each equally likely slot yields at most one mutation at the requested rates', () => {
  const rates = {};
  for (let slot = 0; slot < MUTATION_SLOTS; slot++) {
    const mutation = mutationForSlot(slot) ?? 'standard';
    rates[mutation] = (rates[mutation] ?? 0) + 1;
  }
  assert.deepEqual(rates, { gold: 100, diamond: 60, rainbow: 30, shiny: 15, glitched: 6, standard: 2789 });
});

test('mutation rolls persist through serialized runs and leave combat RNG and stats alone', () => {
  const runs = [];
  for (const [mutation, seed] of Object.entries(seeds)) {
    const run = createRun(['hudson'], seed);
    const battle = route(run);
    assert.equal(battle.enemies[0].mutation, mutation);
    assert.deepEqual(route(snapshot(run)), battle);
    assert.ok(validateSavedRun({ version: 1, state: snapshot(battle) }));
    assert.equal(battle.enemies[0].hp, runs[0]?.enemies[0].hp ?? battle.enemies[0].hp);
    assert.deepEqual(battle.enemies[0].intent, runs[0]?.enemies[0].intent ?? battle.enemies[0].intent);
    // A saved mutation stream advances separately from deck and reward shuffles.
    const changed = { ...run, mutationSeed: battle.mutationSeed };
    const nextRoll = route(changed);
    assert.equal(nextRoll.seed, battle.seed);
    assert.deepEqual(nextRoll.players[0].hand, battle.players[0].hand);
    assert.notEqual(nextRoll.mutationSeed, battle.mutationSeed);
    runs.push(battle);
  }
});

function winWithoutRewritingMutation(battle) {
  battle.players[0].hand = ['jab', 'jab'];
  for (const enemy of battle.enemies) { enemy.hp = 1; enemy.block = 0; }
  for (const target of [0, 1]) battle = act(battle, { type: 'play', cardIndex: 0, target });
  return battle;
}

test('a known animal can earn its own variant but the wrong species or rarity cannot be claimed', () => {
  const battle = route(createRun(['hudson', 'quinn'], seeds.rainbow));
  battle.recruited = [['badger'], []];
  const reward = winWithoutRewritingMutation(battle);
  assert.ok(recruitOptions(reward, 0).includes('badger:rainbow'));
  assert.throws(() => act(reward, { type: 'draft', recruitId: 'badger', recruitMutation: 'diamond' }), /defeated animal/);
  assert.throws(() => act(reward, { type: 'draft', recruitId: 'fox', recruitMutation: 'rainbow' }), /defeated animal/);
  const partial = act(reward, { type: 'draft', recruitId: 'badger', recruitMutation: 'rainbow' });
  assert.ok(validateSavedRun({ version: 1, state: snapshot(partial) }));
  const next = act(partial, { type: 'draft', player: 1 });
  assert.deepEqual(next.recruited, [['badger'], []]);
  assert.deepEqual(next.recruitedMutations, [['badger:rainbow'], []]);
  assert.equal(next.phase, 'route');
  assert.ok(validateSavedRun({ version: 1, state: snapshot(next) }));
  assert.deepEqual(savedRewardChoices({ recruitSelections: ['badger:rainbow', 'bat:purple'] }).recruitSelections, ['badger:rainbow', null]);
  assert.deepEqual(parseRecruitKey('fox:gold'), { id: 'fox', mutation: 'gold' });
});

test('both co-op seats can recruit a variant again without duplicating the skin', () => {
  const battle = route(createRun(['hudson', 'quinn'], seeds.rainbow));
  const key = 'badger:rainbow';
  battle.recruited = [['badger'], ['badger']];
  battle.recruitedMutations = [[key], [key]];
  const reward = winWithoutRewritingMutation(battle);
  const claim = { type: 'draft', recruitId: 'badger', recruitMutation: 'rainbow' };
  assert.ok(recruitOptions(reward, 0).includes(key));
  const partial = act(reward, claim);
  assert.ok(recruitOptions(partial, 1).includes(key));
  assert.ok(validateSavedRun({ version: 1, state: snapshot(partial) }));
  const next = act(partial, { ...claim, player: 1 });
  assert.deepEqual(next.recruitedMutations, [[key], [key]]);
  assert.deepEqual(next.recruited, [['badger'], ['badger']]);
  assert.ok(next.rewardPicks.every(({ recruitMutation }) => recruitMutation === 'rainbow'));
  assert.ok(validateSavedRun({ version: 1, state: snapshot(next) }));
});

test('Glitched portrait artwork covers exactly the existing animal roster', async () => {
  const { readdir } = await import('node:fs/promises');
  const { mutationAnimals } = await import('../data.mjs');
  const assets = await readdir(new URL('../assets/glitched/', import.meta.url));
  assert.deepEqual(assets.filter((name) => name.endsWith('.webp')).sort(),
    mutationAnimals.map((id) => id + '.webp').sort());
});

test('Eclipse the dragon unlocks only with all 150 roster mutations', async () => {
  const { CRITTERS, MUTATIONS, MUTATION_REWARD_ANIMAL, hasCompleteMutationCollection,
    mutationAnimals, parseRecruitKey, recruitKey } = await import('../data.mjs');
  const required = mutationAnimals.flatMap((id) => Object.keys(MUTATIONS).map((kind) => recruitKey(id, kind)));
  assert.equal(required.length, 150);
  assert.equal(CRITTERS[MUTATION_REWARD_ANIMAL].animal, 'dragon');
  assert.equal(mutationAnimals.includes(MUTATION_REWARD_ANIMAL), false);

  const invalid = recruitKey(MUTATION_REWARD_ANIMAL, 'glitched');
  const owned = new Set([invalid, ...required.slice(1)]);
  assert.equal(parseRecruitKey(invalid), null);
  assert.equal(hasCompleteMutationCollection(owned), false);
  owned.add(required[0]);
  assert.equal(hasCompleteMutationCollection(owned), true);
});
