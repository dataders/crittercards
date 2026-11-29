import assert from 'node:assert/strict';
import test from 'node:test';

import { advanceDuelFlip, applyAction, createDuel, createRun, jumpDevBattle, migrateCampaignRun, MERCHANTS, TRAIL } from '../game.mjs';
import { DAILY_LEVELS, SKIP_FIGHT_ROUTE } from '../data.mjs';
import { advanceManualDecisionSave, discardManualSave, godotSoloSaveKey, godotSoloSaveStatus, parseSaveBackup, restoreSaveBackup, saveKey, savedRunStatus, validateSavedRun, writeStorage } from '../storage.mjs';

const saved = (state) => JSON.parse(JSON.stringify({ version: 1, state }));
const apply = (state, action) => applyAction(state, { player: 0, ...action });

test('portable backups preserve saves and skins and reject invalid imports before writing', () => {
  const data = {
    collection: ['fox'], mutations: { variants: ['fox:gold'], equipped: { fox: 'gold' } },
    progress: null, cards: null, soloProgress: null, dailyBest: { levels: DAILY_LEVELS, date: '2026-11-28' },
    favorites: null, save: saved(createRun(['fox'], 42)), autosave: null,
  };
  const backup = { format: 'crittercards-save', version: 1, data };
  assert.deepEqual(parseSaveBackup(JSON.stringify(backup)), data);
  const legacy = { ...backup, data: { ...data, dailyBest: { ...data.dailyBest, levels: 45 } } };
  assert.deepEqual(parseSaveBackup(JSON.stringify(legacy)).dailyBest, { ...data.dailyBest, levels: DAILY_LEVELS });
  assert.throws(() => parseSaveBackup(JSON.stringify({ ...backup, data: { ...data, collection: ['unknown'] } })), /invalid/);
  const records = new Map();
  const storage = {
    getItem: (key) => records.get(key) ?? null,
    setItem: (key, value) => records.set(key, value),
    removeItem: (key) => records.delete(key),
  };
  const keys = Object.fromEntries(Object.keys(data).map((key) => [key, key]));
  restoreSaveBackup(storage, keys, data);
  assert.deepEqual(JSON.parse(records.get('mutations')), data.mutations);
  assert.deepEqual(JSON.parse(records.get('save')), data.save);
  assert.deepEqual(JSON.parse(records.get('dailyBest')), data.dailyBest);
});

test('a bot practice checkpoint resumes during or after the coin flip', () => {
  const duel = createDuel(['fox', 'hare'], 7, undefined, undefined, 1000);
  assert.equal(validateSavedRun(saved(duel)), false);
  const opening = saved({ ...duel, practiceBot: true });
  assert.ok(validateSavedRun(opening));
  assert.equal(validateSavedRun(saved({ ...opening.state, startsAt: undefined })), false);
  const combat = advanceDuelFlip(opening.state, 6000);
  assert.equal(combat.activePlayer, 1);
  assert.equal(combat.players[0].block, 10);
  assert.ok(validateSavedRun(saved(combat)));
});

test('classic checkpoints and Godot autosaves can coexist and are validated separately', () => {
  const classic = saved(apply(createRun(['fox', 'hare'], 19), { type: 'route', routeId: 'steady' }));
  const autosave = apply(createRun(['fox'], 20), { type: 'route', routeId: 'steady' });
  const records = new Map([[saveKey, JSON.stringify(classic)], [godotSoloSaveKey, JSON.stringify(autosave)]]);
  const storage = { getItem: (key) => records.get(key) ?? null };
  assert.deepEqual(savedRunStatus(storage), { saved: classic });
  assert.deepEqual(godotSoloSaveStatus(storage), { saved: saved(autosave) });
  records.set(godotSoloSaveKey, JSON.stringify(classic.state));
  assert.deepEqual(godotSoloSaveStatus(storage), { corrupt: true });
  assert.deepEqual(savedRunStatus(storage), { saved: classic });
});

test('discarding a manual save requires confirmation and preserves autosave data', () => {
  const manual = JSON.stringify(saved(createRun(['fox'], 41)));
  const autosave = JSON.stringify(createRun(['hare'], 52));
  const records = new Map([[saveKey, manual], [godotSoloSaveKey, autosave]]);
  const storage = { getItem: (key) => records.get(key) ?? null, removeItem: (key) => records.delete(key) };

  assert.equal(discardManualSave(storage, () => false), 'cancelled');
  assert.equal(records.get(saveKey), manual);
  const replacement = JSON.stringify(saved(createRun(['fox'], 63)));
  assert.equal(discardManualSave(storage, () => { records.set(saveKey, replacement); return true; }), 'changed');
  assert.equal(records.get(saveKey), replacement);
  assert.equal(discardManualSave(storage, () => true), 'discarded');
  assert.equal(records.has(saveKey), false);
  assert.equal(records.get(godotSoloSaveKey), autosave);
  records.set(saveKey, '{');
  assert.equal(discardManualSave(storage, () => assert.fail('Corrupt save prompted')), 'failed');
  assert.equal(records.get(saveKey), '{');
});

test('saved runs round-trip through all resumable phases and legacy optional fields', () => {
  const initial = createRun(['hudson', 'hare'], 19, undefined, ['fox', null]);
  assert.ok(validateSavedRun(saved(initial)));
  const older = saved(initial);
  delete older.state.visitedCamps;
  delete older.state.campChoices;
  delete older.state.players[0].companionId;
  assert.ok(validateSavedRun(older));

  const battle = apply(initial, { type: 'route', routeId: 'steady' });
  assert.ok(validateSavedRun(saved(battle)));
  battle.players[0].hand = ['jab', 'jab'];
  for (const enemy of battle.enemies) enemy.hp = 1;
  const first = apply(battle, { type: 'play', cardIndex: 0, target: 0 });
  const reward = apply(first, { type: 'play', cardIndex: 0, target: 1 });
  assert.equal(reward.phase, 'reward');
  assert.ok(validateSavedRun(saved(reward)));
  const oneReady = apply(reward, { type: 'draft', perkId: 'fang' });
  assert.ok(validateSavedRun(saved(oneReady)));

  const atCamp = { ...initial, encounter: 2, path: ['steady', 'steady'] };
  const camp = apply(atCamp, { type: 'route', routeId: 'camp' });
  assert.ok(validateSavedRun(saved(camp)));
  const merchantLevel = Number(Object.keys(MERCHANTS)[0]);
  const atShop = { ...initial, encounter: merchantLevel, path: TRAIL.slice(0, merchantLevel).map(([route]) => route.id) };
  const shop = apply(atShop, { type: 'route', routeId: 'merchant' });
  assert.ok(validateSavedRun(saved(shop)));
  const passed = apply(shop, { type: 'route', routeId: SKIP_FIGHT_ROUTE });
  assert.equal(passed.encounter, merchantLevel + 1);
  assert.ok(validateSavedRun(saved(passed)));
  assert.equal(validateSavedRun(saved({ ...passed, visitedShops: [] })), false);
});

test('invalid versions, references, and phase-specific fields are rejected before resume', () => {
  const battle = apply(createRun(['fox'], 19), { type: 'route', routeId: 'steady' });
  const edits = [
    (value) => { value.version = 2; },
    ({ state }) => { state.encounter = 60; },
    ({ state }) => { state.players = []; },
    ({ state }) => { state.players[0].critterId = 'unknown'; },
    ({ state }) => { state.players[0].hand.push('unknown'); },
    ({ state }) => { state.players[0].drawPile = null; },
    ({ state }) => { state.players[0].hardPerk = 'unknown'; },
    ({ state }) => { state.enemies[0] = null; },
    ({ state }) => { state.enemies[0].intent.target = 2; },
    ({ state }) => { state.path = ['unknown']; },
    ({ state }) => { state.activePlayer = 2; },
  ];
  for (const edit of edits) {
    const invalid = saved(battle);
    edit(invalid);
    assert.equal(validateSavedRun(invalid), false, String(edit));
  }
  const entries = new Map([[saveKey, '{']]);
  const storage = { getItem: (key) => entries.get(key) ?? null, removeItem: (key) => entries.delete(key) };
  assert.deepEqual(savedRunStatus(storage), { corrupt: true });
  assert.equal(writeStorage(storage, saveKey, null), true);
  assert.deepEqual(savedRunStatus(storage), {});
});

test('claiming either solo reward advances its matching save and clears pending picks', () => {
  const battle = apply(createRun(['fox'], 19), { type: 'route', routeId: 'steady' });
  battle.players[0].hand = ['jab', 'jab'];
  for (const enemy of battle.enemies) enemy.hp = 1;
  const first = apply(battle, { type: 'play', cardIndex: 0, target: 0 });
  const reward = apply(first, { type: 'play', cardIndex: 0, target: 1 });
  assert.equal(reward.phase, 'reward');
  const items = new Map();
  const storage = { getItem: (key) => items.get(key) ?? null, setItem: (key, value) => items.set(key, value) };

  for (const choice of ['skip', reward.rewardOptions[0][0]]) {
    const checkpoint = { ...saved(reward), origin: 'local', perks: ['keen', null], drafts: [choice, null] };
    const route = apply(reward, { type: 'draft', perkId: 'keen', ...(choice === 'skip' ? {} : { cardId: choice }) });
    assert.equal(route.phase, 'route');
    assert.ok(writeStorage(storage, saveKey, checkpoint));
    assert.ok(advanceManualDecisionSave(storage, reward, route, 'other'));
    assert.deepEqual(savedRunStatus(storage).saved, checkpoint);
    assert.ok(advanceManualDecisionSave(storage, reward, route, 'local'));
    assert.deepEqual(savedRunStatus(storage).saved, {
      ...checkpoint, state: saved(route).state, perks: [null, null], hardPerks: [null, null], drafts: [null, null],
    });
  }
});

test('previously earned legacy rewards and the final Elite reward can be resumed', () => {
  for (const encounter of [0, 59]) {
    const run = createRun(['fox'], 19);
    run.encounter = encounter;
    run.path = Array(encounter).fill('steady');
    const battle = apply(run, { type: 'route', routeId: 'steady' });
    battle.players[0].hand = ['jab', 'jab'];
    for (const enemy of battle.enemies) { enemy.hp = 1; enemy.block = 0; }
    const first = apply(battle, { type: 'play', cardIndex: 0, target: 0 });
    const reward = apply(first, { type: 'play', cardIndex: 0, target: 1 });
    if (encounter === 0) delete reward.eliteReward;
    const checkpoint = saved(reward);
    assert.ok(validateSavedRun(checkpoint));
    const next = apply(checkpoint.state, { type: 'draft', perkId: 'shell' });
    assert.equal(next.players[0].level, 2);

    if (encounter === 59) {
      assert.equal(next.phase, 'victory');
      const items = new Map([[saveKey, JSON.stringify(checkpoint)]]);
      const storage = { getItem: (key) => items.get(key) ?? null, removeItem: (key) => items.delete(key) };
      assert.ok(advanceManualDecisionSave(storage, reward, next, 'local'));
      assert.deepEqual(savedRunStatus(storage), {});
    }
  }
});

test('a simultaneous room save retains which player ended their turn', () => {
  const run = createRun(['fox', 'hare'], 19, undefined, undefined, { simultaneous: true });
  const battle = apply(run, { type: 'route', routeId: 'steady' });
  const guestDone = apply(battle, { type: 'endTurn', player: 1 });
  const checkpoint = saved(guestDone);
  assert.ok(validateSavedRun(checkpoint));
  assert.equal(apply(checkpoint.state, { type: 'endTurn' }).round, 2);
  checkpoint.state.endedTurns = [true, true];
  assert.equal(validateSavedRun(checkpoint), false);
});

test('campaign migration preserves progress and finishes encounters already underway', () => {
  // Level 12 is a merchant stop on the original trail and is omitted on the shorter one.
  const legacy = { ...createRun(['raccoon'], 19), encounter: 11, path: Array(11).fill('steady'), gold: 90 };
  legacy.players[0].deck[0] = 'strike+';
  legacy.players[0].potions = ['guardBrew'];
  legacy.recruited = [['badger']];
  legacy.recruitedMutations = [['badger:gold']];
  const migrated = migrateCampaignRun(legacy);
  assert.equal(migrated.encounter, 19);
  assert.equal(migrated.gold, legacy.gold);
  assert.deepEqual(migrated.players, legacy.players);
  assert.deepEqual(migrated.recruited, legacy.recruited);
  assert.deepEqual(migrated.recruitedMutations, legacy.recruitedMutations);
  assert.deepEqual(migrated.path.slice(0, 11), legacy.path);
  assert.ok(migrated.path.slice(11).every((value) => value === null));
  assert.ok(validateSavedRun(saved(migrated)));
  assert.equal(migrateCampaignRun(migrated), migrated);
  assert.equal(legacy.encounter, 11);
  assert.equal(migrateCampaignRun({ ...legacy, daily: '2026-11-28' }).shortCampaign, undefined);

  const shop = migrateCampaignRun(apply(legacy, { type: 'route', routeId: 'merchant' }));
  assert.ok(validateSavedRun(saved(shop)));
  assert.equal(shop.phase, 'shop');
  assert.equal(apply(shop, { type: 'leaveShop' }).encounter, 19);

  let fight = apply(legacy, { type: 'route', routeId: 'steady' });
  fight = migrateCampaignRun(fight);
  assert.equal(fight.encounter, 11);
  assert.ok(validateSavedRun(saved(fight)));
  for (let target = 0; target < fight.enemies.length; target += 1) {
    Object.assign(fight.enemies[target], { hp: 1, block: 0 });
    fight.players[0].hand = ['jab'];
    fight = apply(fight, { type: 'play', cardIndex: 0, target });
  }
  assert.equal(fight.phase, 'reward');
  assert.ok(validateSavedRun(saved(fight)));
  const next = apply(fight, { type: 'draft' });
  assert.equal(next.encounter, 19);
  assert.equal(next.phase, 'route');
  assert.ok(validateSavedRun(saved(next)));
});

test('confirmed merchant purchases remain sold when either mode reopens a manual save', () => {
  for (const team of [['fox'], ['fox', 'hare']]) {
    const shop = jumpDevBattle(createRun(team, 121, undefined, undefined, { shortCampaign: true }), 4, 1, { scene: 'merchant' });
    shop.gold = 100;
    const { id: cardId, price } = MERCHANTS[shop.encounter].stock[0];
    const player = team.length - 1;
    const buy = { type: 'buy', player, cardId };
    const purchased = applyAction(shop, buy);
    const records = new Map();
    const storage = {
      getItem: (key) => records.get(key) ?? null,
      setItem: (key, value) => records.set(key, value),
    };

    assert.ok(writeStorage(storage, saveKey, saved(shop)));
    assert.ok(advanceManualDecisionSave(storage, shop, purchased, 'local'));
    const reopened = savedRunStatus(storage).saved.state;
    assert.equal(reopened.gold, 100 - price);
    assert.deepEqual(reopened.players[player].deck, [...shop.players[player].deck, cardId]);
    assert.throws(() => applyAction(reopened, buy), /unavailable/);

    // An earlier copy of the shop cannot overwrite later decisions.
    const other = applyAction(shop, { ...buy, cardId: MERCHANTS[shop.encounter].stock[1].id });
    assert.ok(advanceManualDecisionSave(storage, shop, other, 'local'));
    assert.deepEqual(savedRunStatus(storage).saved.state, reopened);
  }
});

test('a shared-screen checkpoint retains each confirmed camp and reward choice', () => {
  const team = createRun(['fox', 'hare'], 121, undefined, undefined, { shortCampaign: true });
  const camp = jumpDevBattle(team, 3, 1, { scene: 'camp' });
  const upgrade = { type: 'camp', player: 0, choice: 'upgrade', cardIndex: 0 };
  const records = new Map();
  const storage = {
    getItem: (key) => records.get(key) ?? null,
    setItem: (key, value) => records.set(key, value),
  };
  assert.ok(writeStorage(storage, saveKey, saved(camp)));
  assert.ok(advanceManualDecisionSave(storage, camp, applyAction(camp, upgrade), 'local'));
  const reopenedCamp = savedRunStatus(storage).saved.state;
  assert.deepEqual(reopenedCamp.campChoices, ['upgrade', null]);
  assert.equal(reopenedCamp.players[0].deck[0], 'strike+');
  assert.throws(() => applyAction(reopenedCamp, upgrade), /already rested/);
  const next = applyAction(reopenedCamp, { type: 'camp', player: 1, choice: 'heal' });
  assert.ok(advanceManualDecisionSave(storage, reopenedCamp, next, 'local'));
  assert.deepEqual(savedRunStatus(storage).saved.state, saved(next).state);

  const reward = jumpDevBattle(team, 1, 1, { scene: 'reward' });
  const [first, second] = reward.rewardOptions.map(([id]) => id);
  assert.ok(writeStorage(storage, saveKey, { ...saved(reward), drafts: [first, second] }));
  const draft = { type: 'draft', player: 0, cardId: first };
  assert.ok(advanceManualDecisionSave(storage, reward, applyAction(reward, draft), 'local'));
  const reopened = savedRunStatus(storage).saved;
  assert.deepEqual(reopened.drafts, [null, second]);
  assert.equal(reopened.state.rewardPicks[0].cardId, first);
  assert.throws(() => applyAction(reopened.state, draft), /already claimed/);
  const route = applyAction(reopened.state, { ...draft, player: 1, cardId: second });
  assert.ok(advanceManualDecisionSave(storage, reopened.state, route, 'local'));
  assert.deepEqual(savedRunStatus(storage).saved.state, saved(route).state);
});
