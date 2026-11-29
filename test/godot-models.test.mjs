import assert from 'node:assert/strict';
import test from 'node:test';
import { CARDS, createDailyRun, createRun, applyAction, jumpDevBattle, previewMoveDamage } from '../game.mjs';
import { buildCombatUI, buildRunUI, damageForecast } from '../godot-models.mjs';

function run(ids = ['fox']) {
  return createRun(ids, 42, undefined, undefined, { shortCampaign: true, simultaneous: ids.length > 1 });
}

test('native route choices label alternatives, preserve regular-win progress, and enforce host authority', () => {
  const state = run(['fox', 'hare']);
  const host = buildRunUI(state);
  const guest = buildRunUI(state, { seat: 1 });
  assert.match(host.subtitle, /Choose one option.*3 regular wins/);
  assert.match(guest.subtitle, /Player 1 chooses/);
  assert.deepEqual(guest.hud.players.map(({ hp, level }) => [hp, level]), state.players.map(({ hp, level }) => [hp, level]));
  const hostChoices = host.groups.flatMap(({ options }) => options);
  const guestChoices = guest.groups.flatMap(({ options }) => options);
  assert.ok(hostChoices.length >= 2 && hostChoices.every((option) => !option.disabled));
  assert.ok(guestChoices.filter(({ id }) => id !== 'act-map').every((option) => option.disabled));
  assert.ok(guestChoices.some(({ id, disabled }) => id === 'act-map' && !disabled));
  assert.equal(buildRunUI(state, { status: 'Checking connection' }).key, host.key);
});

test('native route previews show each rival and the chosen familiar and companion matchups', () => {
  const state = createRun(['tita'], 42, undefined, ['fox'], { shortCampaign: true });
  const options = buildRunUI(state).groups[0].options;
  assert.equal(options.length, 4);
  const tollGate = options.find(({ id }) => id === 'route:steady').route;
  assert.equal(tollGate.kind, 'Normal');
  assert.equal(tollGate.gold, 16);
  assert.equal(tollGate.reward, 'Card draft');
  const battle = applyAction(state, { type: 'route', player: 0, routeId: 'steady' });
  assert.deepEqual(tollGate.rivals.map(({ animal, hp, block }) => [animal, hp, block]),
    battle.enemies.map(({ animal, hp, block }) => [animal, hp, block]));
  const ironhide = tollGate.rivals[0];
  assert.equal(ironhide.name, 'Ironhide');
  assert.equal(ironhide.animal, 'badger');
  assert.equal(ironhide.element, 'Stone');
  assert.deepEqual(ironhide.matchups.map(({ label, multiplier }) => [label, multiplier]), [
    ['Tito +50%', 1.5], ['Ember -25%', 0.75],
  ]);
  const mystery = options.find(({ id }) => id === 'route:mystery');
  assert.deepEqual(mystery.route.rivals, []);
  assert.match(mystery.description, /Rivals are hidden/);
});

test('native combat and inspection expose the same face and authoritative forecast for a targeted move', () => {
  const state = applyAction(run(), { type: 'route', player: 0, routeId: 'steady' });
  const player = state.players[0];
  const index = player.hand.findIndex((id) => CARDS[id].damage && CARDS[id].target === 'enemy');
  assert.ok(index >= 0);
  const option = buildCombatUI(state, { selection: index });
  const { id, name, text, cost, art } = option.hand[index];
  const inspected = option.inspections.hand.find((card) => card.id === id);
  assert.deepEqual([name, text, cost, art], [inspected.name, inspected.text, inspected.cost, inspected.art]);
  const action = { type: 'play', player: 0, cardIndex: index, target: 0 };
  const expected = previewMoveDamage(state, action)[0];
  assert.equal(option.rivals[0].forecast, damageForecast(state, 0, action, 0));
  assert.match(option.rivals[0].forecast, new RegExp(`${expected.hpLoss} HP loss`));
  assert.equal(option.rivals[0].block, state.enemies[0].block);
  assert.ok(option.rivals[0].intentDetail);
});

test('native combat explains Briar Ward and removes it when the healer falls', () => {
  const route = jumpDevBattle(createRun(['tita'], 23, undefined, ['fox'], { shortCampaign: true }), 5, 1, { scene: 'route' });
  const battle = applyAction(route, { type: 'route', player: 0, routeId: 'trial' });
  const secretStar = battle.players[0].hand.indexOf('secretStar');
  assert.ok(secretStar >= 0);
  const target = battle.enemies.findIndex(({ briarHealer }) => briarHealer !== undefined);
  const healer = battle.enemies[battle.enemies[target].briarHealer];
  const warded = buildCombatUI(battle, { selection: secretStar }).rivals[target];
  assert.equal(warded.forecast, 'Hit: 10 HP loss');
  const status = warded.statuses.find(({ key }) => key === 'ward');
  assert.equal(status?.label, 'Briar Ward');
  assert.ok(status.detail.includes(healer.name));
  assert.match(status.detail, /Poison bypasses/);

  // Construct a fallen healer on this same draw to isolate the ward's effect.
  Object.assign(healer, { hp: 0, intent: null });
  const unwarded = buildCombatUI(battle, { selection: secretStar }).rivals[target];
  assert.equal(unwarded.statuses.some(({ key }) => key === 'ward'), false);
  assert.equal(unwarded.forecast, 'Hit: 20 HP loss');
});

test('native shop includes Charlotte, priced cards and an explanation of potions', () => {
  const state = jumpDevBattle(run(), 4, 1, { scene: 'merchant' });
  const model = buildRunUI(state);
  assert.equal(model.screen, 'shop');
  assert.equal(model.portrait, 'charlotte');
  assert.ok(model.groups.some(({ options }) => options.some(({ id }) => id === 'shop-talk')));
  const cards = model.groups.find(({ title }) => title === 'Cards').options;
  assert.ok(cards.length && cards.every(({ label, card }) => /gold/.test(label) && card.id && card.art));
  const potions = model.groups.find(({ title }) => title === 'Potions');
  assert.match(potions.description, /pouch/);
  assert.ok(potions.options.every(({ label, description }) => /gold/.test(label) && description));
});

test('a shared-screen merchant can switch buyers without changing online authority', () => {
  const state = jumpDevBattle(run(['fox', 'hare']), 4, 1, { scene: 'merchant' });
  state.gold = 100;
  state.players[0].potions = ['guardBrew', 'vigor', 'remedy'];
  const model = (seat, sharedScreen) => buildRunUI(state, { seat, sharedScreen }).groups.flatMap(({ options }) => options);
  const host = model(0, true);
  const partner = model(1, true);
  assert.equal(host.find(({ id }) => id === 'shop-seat:1')?.label, 'Shop for Pip · Player 2');
  assert.equal(partner.find(({ id }) => id === 'shop-seat:0')?.label, 'Shop for Ember · Player 1');
  assert.equal(host.find(({ id }) => id === 'buy-potion:remedy:0')?.disabled, true);
  assert.equal(partner.find(({ id }) => id === 'buy-potion:remedy:1')?.disabled, false);
  assert.equal(partner.some(({ id }) => id.startsWith('buy:') && id.endsWith(':0')), false);
  assert.equal(partner.find(({ id }) => id === 'leave-shop')?.disabled, false);
  const onlineGuest = model(1, false);
  assert.equal(onlineGuest.some(({ id }) => id.startsWith('shop-seat:')), false);
  assert.equal(onlineGuest.find(({ id }) => id === 'leave-shop')?.disabled, true);
});

test('native reward uses separate seat choices and private recovery requires an explicit open', () => {
  const state = jumpDevBattle(run(['fox', 'hare']), 3, 1, { scene: 'reward' });
  const model = buildRunUI(state, { recoveryCode: 'local-fixture-only' });
  const offers = model.fields.find(({ id }) => id === 'cardId');
  assert.ok(offers.options.some(({ id }) => id === 'skip'));
  assert.ok(offers.options.some(({ card }) => card?.id && card.art));
  assert.equal(model.fields.some(({ id }) => id === 'privateCode'), false);
  assert.equal(model.hud.recovery_available, true);
  const opened = buildRunUI(state, { recoveryCode: 'local-fixture-only', recoveryOpen: true });
  assert.equal(opened.fields.find(({ id }) => id === 'privateCode').readonly, true);
  assert.deepEqual(opened.log, [...state.log].reverse());
  state.rewardPicks[0] = true;
  assert.equal(buildRunUI(state, { seat: 0 }).subtitle, 'Waiting for your partner.');
  assert.ok(buildRunUI(state, { seat: 1 }).groups.some(({ options }) => options.some(({ id }) => id === 'draft')));
});

test('a selected Floodgate attack separates the hit, immediate Surge, and recoil', () => {
  for (const [critter, card, expected, hpAfter] of [
    ['hare', 'moonkick', 'Hit: 4 HP loss · 6 blocked · Surge: Pip loses 1 HP · Recoil: 23 HP here, 20 HP to other rivals', 31],
    ['boar', 'barrowcharge', 'Hit: 5 HP loss · 8 blocked · Surge: Flint blocks 9', 39],
  ]) {
    const route = jumpDevBattle(createRun([critter], 11, undefined, undefined, { shortCampaign: true }), 25, 1, { scene: 'route' });
    const opening = applyAction(route, { type: 'route', player: 0, routeId: 'trial' });
    const target = opening.enemies.findIndex(({ intent }) => intent?.type === 'openingSurge');
    const cardIndex = opening.players[0].hand.indexOf(card);
    assert.ok(cardIndex >= 0);
    const action = { type: 'play', player: 0, target, cardIndex };
    assert.doesNotMatch(damageForecast(opening, 0, action, target), /Surge|Recoil/);

    const first = applyAction(opening, { type: 'companionStrike', player: 0, target });
    assert.equal(first.enemies[target].intent.attacksRemaining, 1);
    const after = applyAction(first, action);
    assert.equal(after.players[0].hp, hpAfter);
    assert.equal(buildCombatUI(first, { selection: cardIndex }).rivals[target].forecast, expected);
  }
});

test('Daily Challenge uses native route, map, reward, and results models', () => {
  const daily = createDailyRun('2026-11-29');
  const start = buildRunUI(daily);
  assert.match(start.title, /Fight 1 of 5/);
  assert.deepEqual(start.groups[0].options.map(({ id }) => id), ['route:steady']);
  const map = buildRunUI(daily, { showActMap: true });
  assert.match(map.subtitle, /Fight 1 · Current/);
  assert.match(map.subtitle, /Fight 5 · Ahead/);
  assert.doesNotMatch(map.subtitle, /Fight 6/);
  const reward = jumpDevBattle(daily, 5, 1, { scene: 'reward' });
  const cards = buildRunUI(reward).fields.find(({ id }) => id === 'cardId').options.filter(({ card }) => card);
  assert.ok(cards.length > 0);
  for (const option of cards) {
    assert.equal(option.id, option.card.id);
    assert.equal(option.card.name, CARDS[option.id].name);
    assert.ok(option.card.detail);
  }
  const result = buildRunUI(applyAction(reward, { type: 'draft', player: 0 }));
  assert.match(result.subtitle, /5\/5 fights won/);
  assert.ok(result.groups[0].options.some(({ id }) => id === 'daily-board'));
});

test('a lethal forecast with resistance and Vulnerable leaves the target available', () => {
  const battle = applyAction(run(), { player: 0, type: 'route', routeId: 'steady' });
  battle.players[0].hand = ['strike'];
  const rival = battle.enemies[0];
  Object.assign(rival, { hp: 1, block: 1, vulnerable: 1 });
  const model = buildCombatUI(battle, { selection: 0 });
  assert.match(model.rivals[0].forecast, /1 HP loss/);
  assert.equal(model.rivals[0].hp, 1);
  const hit = applyAction(battle, { type: 'play', player: 0, cardIndex: 0, target: 0 });
  assert.equal(hit.enemies[0].hp, 0);
});
