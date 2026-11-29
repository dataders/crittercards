import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { promisify } from 'node:util';
import { applyAction, createDailyRun, createRun } from '../game.mjs';
import { jumpDevScene } from '../dev-box.mjs';
import { createMoment, momentLimit, parseMoment, stepMoment } from '../moments.mjs';

const runCli = promisify(execFile);
const route = { type: 'route', routeId: 'steady', player: 0 };

test('a flagged moment captures an isolated decision without room or browser metadata', () => {
  const before = createRun(['fox', 'hare'], 99);
  const after = applyAction(before, route);
  const viewport = { width: 390, height: 844 };
  const context = { client: 'godot', input: 'touch', mode: 'room', seat: 0, viewport, build: 'c281291' };
  const report = createMoment({
    before: { ...before, recoveryCode: 'private-recovery' }, after,
    action: { ...route, token: 'private-token' },
    context: { ...context, url: 'https://example.test/?room=private-room', code: 'private-room' },
    note: 'I expected to fight the other rival.',
  });
  assert.deepEqual(report.context, context);
  assert.deepEqual(report.action, route);
  assert.doesNotMatch(JSON.stringify(report), /private-/);
  before.gold = 5;
  viewport.width = 810;
  after.players[0].hp -= 2;
  const saved = parseMoment(JSON.stringify(report));
  assert.deepEqual(stepMoment(saved), report.after);
  assert.equal(saved.context.viewport.width, 390);
  assert.equal(saved.before.gold, 0);
  assert.notEqual(saved.after.players[0].hp, after.players[0].hp);
  saved.after.gold += 1;
  assert.throws(() => stepMoment(saved), /differs from the recorded result/);
});

test('a newly opened scene replays as an independent snapshot', () => {
  const report = createMoment({ before: createRun(['fox'], 4) });
  const next = stepMoment(report);
  next.gold += 5;
  assert.equal(report.before.gold, 0);
  assert.equal(report.action, null);
  assert.equal(report.after, null);
});

test('moments reject invalid, oversized, or incomplete imports', () => {
  const before = createRun(['fox'], 4);
  const report = createMoment({ before });
  assert.throws(() => parseMoment('x'.repeat(momentLimit + 1)), /exceeds/);
  assert.throws(() => parseMoment('x'), /JSON/);
  assert.throws(() => createMoment({ before, action: route }), /together/);
  assert.throws(() => createMoment({ before, action: 0, after: before }), /action/);
  assert.throws(() => parseMoment(JSON.stringify({ ...report, version: 9 })), /Unsupported/);
  assert.throws(() => parseMoment(JSON.stringify({ ...report, before: { ...before, players: [] } })), /state/);
  assert.throws(() => createMoment({ before: { ...before, duel: true } }), /campaign/);
});

test('replay covers the current co-op campaign from the first route through victory', async () => {
  const { setup, actions } = JSON.parse(await readFile(new URL('./fixtures/coop-short-campaign.json', import.meta.url)));
  let before = createRun(setup.critters, setup.seed, setup.decks, setup.companions, setup);
  // Exercise each transition once, using real gold, rewards and simultaneous turns.
  const checked = new Set();
  for (const action of actions) {
    const after = applyAction(before, action);
    const transition = [before.phase, action.type, after.phase].join('/');
    if (!checked.has(transition)) {
      const report = parseMoment(JSON.stringify(createMoment({ before, action, after })));
      assert.deepEqual(stepMoment(report), after, transition);
      checked.add(transition);
    }
    before = after;
  }
  assert.equal(before.phase, 'victory');
  assert.deepEqual(stepMoment(createMoment({ before })), before);
});

test('replays a boss perk draft and the last action before defeat', () => {
  const reward = jumpDevScene(createRun(['fox'], 42), { scene: 'reward', level: 20 });
  const draft = { type: 'draft', player: 0, cardId: null, perkId: 'fang', bossPerkId: 'secondWind' };
  const next = applyAction(reward, draft);
  const result = stepMoment(createMoment({ before: reward, action: draft, after: next }));
  assert.deepEqual(result.players[0].bossPerks, ['secondWind']);

  const battle = applyAction(createRun(['fox'], 42), route);
  battle.players[0].hp = 1;
  const end = { type: 'endTurn', player: 0 };
  const defeat = applyAction(battle, end);
  assert.equal(defeat.phase, 'defeat');
  assert.deepEqual(stepMoment(createMoment({ before: battle, action: end, after: defeat })), defeat);
  assert.deepEqual(stepMoment(createMoment({ before: defeat })), defeat);
});

test('daily score submission history stays outside a moment', () => {
  const before = { ...createDailyRun('2026-11-29'), dailyActions: [] };
  const after = applyAction(before, route);
  after.dailyActions.push(route);
  const report = createMoment({ before, action: route, after });
  assert.equal(report.before.dailyActions, undefined);
  assert.deepEqual(stepMoment(report), report.after);
});

test('the CLI prints the starting state, verifies the outcome, and fails on divergence', async (t) => {
  const script = fileURLToPath(new URL('../scripts/replay-moment.mjs', import.meta.url));
  const dir = await mkdtemp(join(tmpdir(), 'crittercards-moment-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'flag.json');
  const before = createRun(['fox'], 42);
  const report = createMoment({ before, action: route, after: applyAction(before, route) });
  await writeFile(file, JSON.stringify(report));
  const run = (...args) => runCli(process.execPath, [script, file, ...args]);
  assert.deepEqual(JSON.parse((await run('--before')).stdout), report.before);
  assert.deepEqual(JSON.parse((await run()).stdout), report.after);
  report.after.gold += 1;
  await writeFile(file, JSON.stringify(report));
  await assert.rejects(run(), { code: 1, stderr: /differs from the recorded result/ });
});
