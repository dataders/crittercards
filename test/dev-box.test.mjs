import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { createDevPractice, jumpDevScene } from '../dev-box.mjs';
import { applyAction, CRITTERS, createRun, trailPosition } from '../game.mjs';
import { starterCritterIds } from '../data.mjs';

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
