import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { createDevPractice, jumpDevScene } from '../dev-box.mjs';
import { applyAction, CRITTERS, createRun, trailPosition } from '../game.mjs';
import { MERCHANTS, potionPrice, starterCritterIds } from '../data.mjs';

const script = fileURLToPath(new URL('../scripts/dev-box.mjs', import.meta.url));
const runCli = (...args) => JSON.parse(execFileSync(process.execPath, [script, ...args], { encoding: 'utf8' }));

test('headless Dev Box matches the browser setup for seeded jumps', () => {
  const settings = { scene: 'boss', level: 11, round: 2 };
  const state = runCli('scene=boss&level=11&round=2&seed=42');
  assert.deepEqual(state, jumpDevScene(createRun(['fox'], 42, undefined, undefined, { shortCampaign: true }), settings));
  assert.equal(trailPosition(state.encounter).bossLevel, true);
  assert.equal(state.round, 2);
});

test('headless Dev Box accepts encoded opponents', () => {
  const settings = { opponent: 'The Ash Regent', hp: 12, energy: 3, block: 4, seed: 42 };
  const query = new URLSearchParams(settings).toString();
  const state = createDevPractice(settings);
  assert.deepEqual(runCli(query), state);
});

test('headless Dev Box can start before choosing battle, mystery, or merchant', () => {
  const { merchant } = runCli('--list');
  const level = merchant[0];
  const query = `level=${level}&seed=42`;
  const route = runCli(`scene=route&${query}`);
  assert.equal(route.phase, 'route');
  for (const [routeId, scene] of [['steady', 'combat'], ['mystery', 'mystery'], ['merchant', 'merchant']]) {
    const chosen = applyAction(route, { player: 0, type: 'route', routeId });
    const direct = runCli(`scene=${scene}&${query}`);
    assert.deepEqual(chosen, direct);
  }
});

test('headless character selection lists the starter roster before a run', () => {
  const selection = runCli('scene=character');
  assert.equal(selection.phase, 'characterSelection');
  assert.deepEqual(selection.fighters.map(({ id }) => id), starterCritterIds);
  for (const { id, name } of selection.fighters) assert.equal(name, CRITTERS[id].name);
  const { id } = selection.fighters[0];
  const run = runCli(new URLSearchParams({ scene: 'route', fighter: id }).toString());
  assert.equal(run.players[0].critterId, id);
});

test('starting gold funds card and potion purchases from a direct shop jump', async (t) => {
  const query = 'scene=merchant&level=4&seed=42';
  const unfunded = runCli(query);
  assert.equal(unfunded.phase, 'shop');
  assert.equal(unfunded.gold, 0);

  const { id: cardId, price } = MERCHANTS[unfunded.encounter].stock[0];
  const potionId = 'guardBrew';
  const gold = price + potionPrice(unfunded.encounter, potionId);
  const directory = await mkdtemp(join(tmpdir(), 'crittercards-shop-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const actions = join(directory, 'actions.json');
  await writeFile(actions, JSON.stringify([
    { player: 0, type: 'buy', cardId },
    { player: 0, type: 'buyPotion', potionId },
  ]));

  const funded = runCli(`${query}&gold=${gold}`, '--actions', actions);
  assert.equal(funded.gold, 0);
  assert.deepEqual(funded.players[0].deck, [...unfunded.players[0].deck, cardId]);
  assert.deepEqual(funded.players[0].potions, [potionId]);

  const short = spawnSync(process.execPath, [script, `${query}&gold=${gold - 1}`, '--actions', actions], { encoding: 'utf8' });
  assert.equal(short.status, 1);
  assert.match(short.stderr, /Action 2: The pack needs more gold/);
});

test('starting gold rejects negative, fractional, and unsafe integers', () => {
  for (const gold of ['-1', '1.5', '9007199254740992']) {
    const result = spawnSync(process.execPath, [script, `scene=merchant&level=4&gold=${gold}`], { encoding: 'utf8' });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Choose a nonnegative integer for gold/);
  }
});
