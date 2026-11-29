import {
  canAffordCard, canRemoveRunCard, canSkipFight, canTakeTurn, CARD_REMOVAL_PRICE,
  freeMoveAnimal, getCardDescription, grantsLevelUp, levelXp, previewMoveOutcome, previewRoundDamage, regularWinsUntilLevelUp,
} from './game.mjs';
import {
  ACTS, bossPerkOptions, DAILY_LEVELS, campaignActEncounters, briarHealer, CAMPS, CAMP_HEAL_PERCENT, campaignBattleTitle, campaignPosition, CARDS, COMBAT_TERMS,
  COMPANION_ABILITIES, CRITTERS, getCompanionDescription, getEncounter, hardPerkOptions, hasMysteryRoute,
  isEliteRoute, levelPerkChoices, matchup, MERCHANTS, MUTATIONS, parseRecruitKey, potionPrice, POTIONS,
  POTION_LIMIT, rivalHealth, routesForCampaignLevel, SKIP_FIGHT_ROUTE, trailPosition, TRAIL, TYPES,
} from './data.mjs';
import { intentBadgeAmount, intentLabel, routeRecruits } from './views.mjs';

const signatureCards = new Set(Object.values(CRITTERS).map(({ signature }) => signature));
const name = (id) => CRITTERS[id]?.name ?? '';
const rivalName = ({ name, mutation }) => [MUTATIONS[mutation]?.name, name].filter(Boolean).join(' ');

function mutationName(key) {
  const { id, mutation } = parseRecruitKey(key);
  return [MUTATIONS[mutation]?.name, name(id)].filter(Boolean).join(' ');
}

function cardIllustration(rule) {
  if (rule.id === 'secretStar' || rule.nextEnergy || rule.energy) return 'magpie';
  if (rule.heal) return 'hare';
  if (rule.poison || rule.poisonDamageCap) return 'viper';
  if (rule.vulnerable || rule.mark || rule.frail) return 'owl';
  if (rule.damage >= 12) return 'boar';
  if (rule.type === 'attack') return rule.cost === 0 ? 'fox' : 'wolf';
  return rule.type === 'support' ? 'raccoon' : 'badger';
}

function cardDetails(state, seat, id) {
  const rule = CARDS[id];
  const text = getCardDescription(state, seat, id, { compact: true });
  const detail = getCardDescription(state, seat, id);
  return {
    id, name: rule.name, title: rule.name, cost: String(rule.cost),
    text, description: text, type: rule.type, kind: rule.type, art: cardIllustration(rule),
    detail, tooltip: detail, requiresTarget: rule.target === 'enemy',
    rarity: signatureCards.has(id.replace(/\+$/, '')) ? 'Signature' : rule.build ? 'Special' : 'Common',
  };
}

function summarizeCards(state, seat, ids) {
  const counts = new Map();
  for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1);
  return [...counts].sort(([a], [b]) => CARDS[a].name.localeCompare(CARDS[b].name))
    .map(([id, count]) => ({ ...cardDetails(state, seat, id), count }));
}

function statusEffects(unit) {
  const statuses = ['strength', 'vulnerable', 'frail', 'poison', 'marked'].flatMap((key) => {
    if (!unit[key]) return [];
    const { label, text } = COMBAT_TERMS[key];
    const amount = key === 'marked' ? '' : ` ${key === 'strength' ? '+' : ''}${unit[key]}`;
    return [{ key, label: label + amount, detail: text }];
  });
  if (unit.attackBonus) statuses.push({
    key: 'fang', label: `Fang +${unit.attackBonus}`, detail: 'Adds damage to every attack for the rest of this run.',
  });
  return statuses;
}

function runHud(state, seat) {
  if (!state) return null;
  const location = campaignPosition(state.encounter, state.shortCampaign);
  return {
    act: location.act.name, level: location.level, gold: state.gold,
    players: state.players.map((player) => ({
      name: player.id === seat && state.players.length > 1 ? `You · ${name(player.critterId)}` : name(player.critterId),
      hp: player.hp, max_hp: player.maxHp, gold: state.gold, level: player.level, xp: levelXp(state, player.id),
      statuses: statusEffects(state.phase === 'combat' ? player : { attackBonus: player.attackBonus }),
    })),
  };
}

const choice = (id, label, description = '', extra = {}) => ({ id, label, description, ...extra });
const group = (title, options, description = '') => ({ title, options, description });
const field = (id, label, options, extra = {}) => ({ id, label, value: options[0]?.id ?? '', options, ...extra });

function routeRivals(state, route) {
  const attackers = state.players.flatMap(({ critterId, companionId }) =>
    [critterId, companionId].filter(Boolean));
  return route.enemies.map((enemy) => {
    const defender = CRITTERS[enemy.animal].type;
    return {
      name: enemy.name, animal: enemy.animal, element: TYPES[defender].name,
      hp: rivalHealth(enemy, route, state.players.length), block: enemy.openingBlock ?? 0,
      matchups: attackers.map((id) => {
        const attacker = CRITTERS[id];
        const multiplier = matchup(attacker.type, defender);
        const advantage = Math.round((multiplier - 1) * 100);
        const change = advantage > 0 ? `+${advantage}%` : `${advantage}%`;
        const damage = advantage ? `${Math.abs(advantage)}% ${advantage > 0 ? 'more' : 'less'} damage` : 'normal damage';
        return {
          label: `${attacker.name} ${advantage ? change : 'even'}`,
          detail: `${attacker.name} (${TYPES[attacker.type].name}) deals ${damage} to ${enemy.name} (${TYPES[defender].name}).`,
          multiplier,
        };
      }),
    };
  });
}

function routeGroups(state, seat, { owned, progress }) {
  const { bossLevel } = trailPosition(state.encounter);
  const disabled = seat !== 0;
  const routes = routesForCampaignLevel(state.encounter, Boolean(state.shortCampaign))
    .filter(({ id }) => (!state.daily || id === 'steady') && id !== 'mystery-ambush' && (id !== 'mystery' || hasMysteryRoute(state.encounter)))
    .map((route) => {
      if (route.id === 'mystery') {
        const outcome = bossLevel ? 'A reward comes before the required boss fight.' : 'A reward skips this level’s fight.';
        return choice('route:mystery', 'Mystery', `Rivals are hidden. ${outcome}`, {
          disabled, route: { kind: 'Mystery', reward: '50% reward · 50% hard fight', rivals: [] },
        });
      }
      const routeName = route.name.replace(/^(?:Level \d+|Final boss) · /, '');
      const gold = route.goldPerEnemy * route.enemies.length;
      const elite = isEliteRoute(route);
      const reward = route.trialReward ? `Featured card · ${CARDS[route.trialReward].name}` :
        elite ? 'Level up, perk and card draft' : 'Card draft';
      const kind = route.trialReward ? 'Trial' : elite ? 'Elite' : 'Normal';
      const recruits = routeRecruits(state, route, owned, progress).map(({ name, ability, description, requirement }) =>
        `${requirement ? 'Locked' : 'Recruit'} · ${name} · ${ability}. ${description}${requirement ? ' ' + requirement + '.' : ''}`);
      if (bossLevel && state.encounter < TRAIL.length - 1) recruits.push('Choose an act boss perk and recover to full health before the next act.');
      return choice(`route:${route.id}`, routeName, [route.subtitle, ...recruits].filter(Boolean).join('\n'), {
        disabled, route: { kind, gold, reward, rivals: routeRivals(state, route) },
      });
    });
  const stops = [];
  if (!state.daily && CAMPS.includes(state.encounter) && !(state.visitedCamps ?? []).includes(state.encounter)) {
    stops.push(choice('route:camp', 'Campfire', 'Rest, upgrade a card or remove a card. Then return here.', { disabled }));
  }
  if (!state.daily && MERCHANTS[state.encounter] && !state.visitedShops.includes(state.encounter)) {
    stops.push(choice('route:merchant', 'Merchant', 'Buy cards or potions, or remove a card. Then return here.', { disabled }));
  }
  const groups = [group(routes.some(({ id }) => id === 'route:mystery') ? 'Fights and Mystery' : 'Fights', routes)];
  if (stops.length) groups.push(group('Optional stops', stops));
  if (canSkipFight(state)) groups.push(group('Move on', [
    choice(`route:${SKIP_FIGHT_ROUTE}`, 'Continue without fighting', 'Advance to the next level and skip the card reward.', { disabled }),
  ], 'You can still fight on this level to earn another card.'));
  return groups;
}

function stopGroups(state, seat, sharedShop, showShopUpgrades) {
  const player = state.players[seat];
  const atShop = state.phase === 'shop';
  const buyerSuffix = sharedShop ? `:${seat}` : '';
  const remove = player.deck.map((id, index) => choice(`remove:${index}${buyerSuffix}`, 'Remove ' + CARDS[id].name,
    `${CARD_REMOVAL_PRICE} gold`,
    { disabled: state.gold < CARD_REMOVAL_PRICE || !canRemoveRunCard(player.deck, index) }));
  if (!atShop) {
    const heal = Math.min(player.maxHp - player.hp, Math.ceil(player.maxHp * CAMP_HEAL_PERCENT / 100));
    const upgrade = player.deck.flatMap((id, index) => CARDS[id + '+'] ?
      [choice(`upgrade:${index}`, 'Upgrade', 'Upgrade ' + CARDS[id].name, { card: cardDetails(state, seat, id + '+') })] : []);
    return [
      group('', [choice('heal', heal ? `Rest and restore ${heal} HP` : 'Leave camp', '', { tone: 'primary' })]),
      ...(upgrade.length ? [group('Upgrade a card', upgrade)] : []),
      group('Remove a card', remove),
    ];
  }

  const cards = MERCHANTS[state.encounter].stock.map(({ id, price }) => {
    const sold = state.soldCards.includes(id);
    const priceLabel = sold ? 'Sold' : `${price} gold`;
    const preview = showShopUpgrades && CARDS[id + '+'] ? id + '+' : id;
    return choice(`buy:${id}${buyerSuffix}`, sold ? 'Sold' : `Buy ${CARDS[id].name} · ${priceLabel}`, `${CARDS[id].name} · ${priceLabel}`, {
      card: cardDetails(state, seat, preview), disabled: sold || state.gold < price,
    });
  });
  const potions = Object.entries(POTIONS).map(([id, potion]) => {
    const price = potionPrice(state.encounter, id);
    const sold = (state.soldPotions ?? []).includes(id);
    return choice(`buy-potion:${id}${buyerSuffix}`, `${potion.name} · ${sold ? 'Sold' : price + ' gold'}`, potion.description, {
      disabled: sold || state.gold < price || (player.potions?.length ?? 0) >= POTION_LIMIT,
    });
  });
  const canLead = sharedShop || seat === 0;
  const buyer = state.players[1 - seat];
  return [
    group('', [
      ...(sharedShop ? [choice(`shop-seat:${buyer.id}`, `Shop for ${name(buyer.critterId)} · Player ${buyer.id + 1}`)] : []),
      choice('shop-talk', 'Talk to Charlotte'),
      choice('shop-upgrades', showShopUpgrades ? 'Show base cards' : 'Preview upgraded cards'),
      choice('leave-shop', 'Return to the trail', 'Choose a fight for a card reward.', { disabled: !canLead, tone: 'primary' }),
      ...(canSkipFight(state) ? [choice(`route:${SKIP_FIGHT_ROUTE}`, 'Continue without fighting',
        'Advance to the next level and skip the card reward.', { disabled: !canLead })] : []),
    ]),
    group('Cards', cards),
    group('Potions', potions, `Used in battle. Your pouch holds ${player.potions?.length ?? 0}/${POTION_LIMIT}.`),
    group('Remove a card', remove),
  ];
}

function rewardChoices(state, seat, recruits, selections) {
  const player = state.players[seat];
  const offers = state.rewardOptions[seat];
  const event = state.mysteryReward;
  const elite = grantsLevelUp(state);
  const trial = Boolean(getEncounter(state)?.trialReward);
  const featured = trial ? offers.at(-1) : null;
  const fields = [];
  if (elite) fields.push(field('perkId', 'Level perk',
    [choice('', 'Choose a perk'), ...levelPerkChoices(player).filter(({ maxed }) => !maxed).map(({ id, name, description, limit }) => {
      const remaining = limit ? limit - player.perks.filter((perk) => perk === id).length : null;
      return choice(id, name, [description, remaining === null ? '' : `${remaining} picks remaining this run.`].filter(Boolean).join(' '));
    })], { value: selections.perkId ?? '' }));
  if (offers.length) fields.push(field('cardId', 'Choose a card', [choice('skip', 'Skip card'), ...offers.map((id) =>
    choice(id, CARDS[id].name + (id === featured ? ' · Featured' : ''), '', { card: cardDetails(state, seat, id) }))],
    { value: selections.cardId ?? '' }));
  if (state.hardReward) fields.push(field('hardPerkId', 'Hard route perk',
    [choice('', 'Choose a Hard route perk'), ...hardPerkOptions(state.players.length).map(({ id, name, description }) => choice(id, name, description))],
    { value: selections.hardPerkId ?? '' }));
  const bossPerks = bossPerkOptions(state, player);
  if (bossPerks.length) fields.push(field('bossPerkId', 'Act boss perk',
    [choice('', 'Choose an act boss perk'), ...bossPerks.map(({ id, name, description }) => choice(id, name, description))],
    { value: selections.bossPerkId ?? '' }));
  if (recruits.length) fields.push(field('recruit', 'Recruit an animal', [choice('', 'Skip recruitment'), ...recruits.map((key) => {
    const { id, mutation } = parseRecruitKey(key);
    const animal = CRITTERS[id];
    const skin = mutation ? `${MUTATIONS[mutation].name} skin${state.players.length > 1 ? ' · shared in co-op' : ''}.` : '';
    return choice(key, mutationName(key), [`${animal.role} · ${animal.maxHp} HP.`, skin].filter(Boolean).join(' '));
  })], { value: selections.recruit ?? '' }));
  const detail = [
    elite ? `Level ${player.level} to ${player.level + 1} · Gain 3 max HP and choose a perk.` : '',
    featured ? `Trial cleared. ${CARDS[featured].name} is your featured card option.` : '',
    ...(state.potionFinds ?? []).filter((find) => find.seat === seat).map((find) => `Found ${POTIONS[find.id].name}.`),
    event?.kind === 'mutation' ? `${mutationName(event.id)} joined the collection.` : '',
    event && trailPosition(state.encounter).bossLevel ? 'The boss fight starts after everyone confirms.' : '',
  ].filter(Boolean).join(' ');
  return { fields, detail };
}

export function damageForecast(state, seat, action, index) {
  if (!state.enemies[index]?.hp) return '';
  const outcome = previewMoveOutcome(state, { ...action, player: seat, target: index });
  if (!outcome) return '';
  const { hits, recoil, surge } = outcome;
  const { hpLoss, blocked } = hits[index];
  const extra = hits.reduce((sum, result) => sum + result.hpLoss, 0) - hpLoss;
  const damage = hpLoss || blocked || extra
    ? [`Hit: ${hpLoss} HP loss`, blocked && `${blocked} blocked`, extra && `${extra} HP to other rivals`]
    : [];
  const retaliation = surge.flatMap((hit, player) => {
    if (!hit) return [];
    const fighter = name(state.players[player].critterId);
    return [hit.hpLoss ? `${fighter} loses ${hit.hpLoss} HP` : `${fighter} blocks ${hit.blocked}`];
  });
  const otherRecoil = recoil.reduce((sum, hp) => sum + hp, 0) - recoil[index];
  const recoilLosses = [recoil[index] && `${recoil[index]} HP here`, otherRecoil && `${otherRecoil} HP to other rivals`].filter(Boolean);
  return [
    ...damage,
    retaliation.length && `Surge: ${retaliation.join(', ')}`,
    recoilLosses.length && `Recoil: ${recoilLosses.join(', ')}`,
  ].filter(Boolean).join(' · ');
}

export function buildCombatUI(state, { seat = 0, pending = false, selection = null, skin = null, compact = false, reducedMotion = false } = {}) {
  if (state?.phase !== 'combat') return { active: false };
  const player = state.players[seat];
  const partner = state.duel ? null : state.players[1 - seat];
  const enabled = !pending && canTakeTurn(state, seat);
  const card = (id, index) => ({
    ...cardDetails(state, seat, id), index, targeted: CARDS[id].target === 'enemy',
    enabled: enabled && canAffordCard(CARDS[id], player.energy), selected: selection === index,
  });
  const companionAnimal = freeMoveAnimal(state, player);
  const companionMove = companionAnimal ? {
    name: COMPANION_ABILITIES[companionAnimal].name,
    detail: getCompanionDescription(companionAnimal, player.attackBonus + player.strength, { compact: true, solo: state.players.length === 1 }),
    used: Boolean(player.companionUsed), selected: selection === 'companion',
  } : null;
  const selectedCard = Number.isInteger(selection) ? CARDS[player.hand[selection]] : null;
  const attackType = CRITTERS[selection === 'companion' && companionAnimal ? companionAnimal : player.critterId].type;
  const forecastAction = selection === 'companion' && companionMove && !companionMove.used ? { type: 'companionStrike' } :
    selectedCard?.target === 'enemy' && canAffordCard(selectedCard, player.energy) ? { type: 'play', cardIndex: selection } : null;
  return {
    active: true, enabled, targeting: selection !== null, compact, reducedMotion, area: trailPosition(state.encounter).actIndex,
    targetingHint: selection === 'companion' ? 'Choose a rival for ' + (companionMove?.name ?? 'your companion') :
      selectedCard ? `Choose a rival for ${selectedCard.name}` : 'Choose a rival',
    round: state.round, title: state.duel ? '1v1 Duel' : campaignBattleTitle(state, getEncounter(state).name),
    player: { name: name(player.critterId), animal: player.critterId, hp: player.hp, maxHp: player.maxHp,
      block: player.block, skin, statuses: statusEffects(player),
      intent: selection === 'companion' ? companionMove?.name ?? 'Companion move' :
        selectedCard?.name ?? (enabled ? 'Choose a move' : player.hp <= 0 ? 'Fainted' : 'Waiting') },
    partner: partner ? { name: name(partner.critterId), hp: partner.hp, maxHp: partner.maxHp, block: partner.block,
      statuses: statusEffects(partner), intent: partner.hp <= 0 ? 'Fainted' : canTakeTurn(state, partner.id) ? 'Taking a turn' : 'Waiting' } : null,
    incoming: state.duel ? null : previewRoundDamage(state)[seat],
    gold: state.gold, companionAnimal, companionMove, companionName: companionAnimal ? name(companionAnimal) : null,
    energy: player.energy, reserveEnergy: player.reserveEnergy, draw: player.drawPile.length,
    hand: player.hand.map(card), discard: player.discardPile.map(card),
    inspections: { hand: summarizeCards(state, seat, player.hand), draw: summarizeCards(state, seat, player.drawPile),
      discard: summarizeCards(state, seat, player.discardPile), deck: summarizeCards(state, seat, player.deck) },
    companion: Boolean(companionAnimal && !player.companionUsed && enabled),
    potions: (player.potions ?? []).map((id) => ({ name: POTIONS[id].name, text: POTIONS[id].description,
      enabled: enabled && (!POTIONS[id].heal || player.hp < player.maxHp) })),
    rivals: state.enemies.map((enemy, index) => {
      const defenderType = CRITTERS[enemy.animal].type;
      const multiplier = matchup(attackType, defenderType);
      const element = TYPES[defenderType].name;
      const attackerElement = TYPES[attackType].name;
      const statuses = statusEffects(enemy);
      const healer = enemy.hp > 0 ? briarHealer(state, enemy) : null;
      if (healer) statuses.push({
        key: 'ward', label: 'Briar Ward',
        detail: `${rivalName(healer)} halves attack damage to this rival while alive. Poison bypasses the ward.`,
      });
      if (multiplier !== 1) statuses.push({
        key: 'matchup', label: multiplier < 1 ? 'Resists ' + attackerElement : 'Weak to ' + attackerElement,
        detail: `${element} takes ×${multiplier} damage from ${attackerElement} attacks, rounded down.`,
      });
      return {
        element, attackerElement, multiplier, index, name: rivalName(enemy), animal: enemy.animal, hp: enemy.hp,
        maxHp: enemy.maxHp, block: enemy.block, skin: enemy.mutation, poison: enemy.poison ?? 0, statuses,
        intentType: enemy.intent?.type ?? '', intentAmount: intentBadgeAmount(enemy.intent, enemy, state),
        vulnerable: enemy.vulnerable, frail: enemy.frail,
        intent: state.duel ? 'Opponent' : intentLabel(enemy.intent, enemy, state, true),
        intentDetail: state.duel ? 'Your opponent chooses their moves.' : intentLabel(enemy.intent, enemy, state),
        forecast: enabled && forecastAction ? damageForecast(state, seat, forecastAction, index) : '',
      };
    }),
  };
}

export function buildRunUI(state, {
  seat = 0, pending = false, status = '', dailyBest, showShopUpgrades = false, showActMap = false, recruits = [], recruitment = { owned: new Set(), progress: {} }, selections = {}, recoveryCode = '', recoveryOpen = false, sharedScreen = false,
} = {}) {
  if (!state) return null;
  const screen = state.phase;
  const hud = { ...runHud(state, seat), menu_available: true, recovery_available: Boolean(recoveryCode) };
  const model = {
    screen, key: `${state.runId}:${state.encounter}:${screen}`, title: 'Crittercards', subtitle: '',
    status, pending, hud, groups: [], fields: [],
    log: [...(state.log ?? [])].reverse(),
  };
  if (screen === 'route') {
    const { actIndex, level } = campaignPosition(state.encounter, state.shortCampaign);
    model.title = state.daily ? `Daily Challenge · Fight ${state.encounter + 1} of ${DAILY_LEVELS}` : `${ACTS[actIndex].name} · Level ${level}`;
    const wins = regularWinsUntilLevelUp(state);
    const progress = wins === null ? 'Elite fights earn level-up XP.' : `${wins} regular ${wins === 1 ? 'win' : 'wins'} to level up.`;
    model.subtitle = `${seat === 0 ? 'Choose one option.' : 'Player 1 chooses the next route.'} ${progress}`;
    if (showActMap) {
      const levels = state.daily ? Array.from({ length: DAILY_LEVELS }, (_, index) => index)
        : campaignActEncounters(actIndex, state.shortCampaign);
      model.key += ':map';
      model.title = state.daily ? 'Daily Challenge map' : `${ACTS[actIndex].name} map`;
      model.subtitle = levels.map((encounter, index) => {
        const route = routesForCampaignLevel(encounter, state.shortCampaign).find(({ id }) => id === state.path[encounter]);
        const label = state.daily ? 'Fight' : 'Level';
        return `${label} ${index + 1} · ${encounter === state.encounter ? 'Current' : encounter < state.encounter ? route?.name ?? 'Passed' : 'Ahead'}`;
      }).join('\n');
      model.groups = [group('', [choice('act-map', 'Back to routes')])];
    } else {
      model.groups = [...routeGroups(state, seat, recruitment), group('', [choice('act-map', 'View act map')])];
    }
  } else if (screen === 'camp' || screen === 'shop') {
    const sharedShop = screen === 'shop' && sharedScreen && state.players.length === 2;
    model.title = screen === 'shop' ? MERCHANTS[state.encounter].name : 'Campfire';
    if (screen === 'camp' && state.campChoices[seat]) model.subtitle = 'Waiting for your partner.';
    else {
      model.subtitle = screen === 'camp' ? 'Choose one camp action.' : seat === 0 ? '' : 'Player 1 chooses when to leave.';
      if (sharedShop) model.subtitle = `Shopping for ${name(state.players[seat].critterId)} · Player ${seat + 1}`;
      if (screen === 'shop') model.portrait = 'charlotte';
      model.groups = stopGroups(state, seat, sharedShop, showShopUpgrades);
    }
  } else if (screen === 'reward') {
    const event = state.mysteryReward;
    model.title = event ? 'Mystery reward' : grantsLevelUp(state) ? 'Level up' : 'Card reward';
    if (state.rewardPicks[seat]) model.subtitle = 'Waiting for your partner.';
    else {
      const { detail, fields } = rewardChoices(state, seat, recruits, selections);
      model.subtitle = detail;
      model.fields = fields;
      model.groups = [group('', [choice('draft', fields.length ? 'Confirm reward' : 'Continue', '', { tone: 'primary' })])];
    }
  } else if (state.daily && ['victory', 'defeat'].includes(screen)) {
    const won = state.encounter + Number(screen === 'victory');
    model.title = state.dailyPractice ? 'Daily practice complete' : 'Daily challenge complete';
    model.subtitle = `${state.daily} UTC · ${won}/${DAILY_LEVELS} fights won`;
    if (dailyBest !== undefined) model.subtitle += ` · Personal best ${dailyBest}/${DAILY_LEVELS}`;
    const options = state.dailyPractice
      ? [choice('daily-practice', 'Practice again'), choice('daily-result', 'Ranked result')]
      : [choice('share-daily', 'Copy result'), choice('daily-practice', 'Daily practice'), choice('daily-board', 'Leaderboard'),
        ...(!Array.isArray(state.dailyActions) ? [choice('daily-restart', 'Start a verified run')] : [])];
    model.groups = [group('', [...options, choice('home', 'Back to title')])];
  } else if (screen === 'combat') {
    model.title = state.duel ? '1v1 Duel' : campaignBattleTitle(state, getEncounter(state).name);
  }
  if (hud.recovery_available && recoveryOpen) {
    model.fields.push({ id: 'privateCode', label: 'Private room recovery code', value: recoveryCode,
      multiline: true, readonly: true, group: 'Room recovery',
      description: 'Keep this code private. Save the latest copy to restore the room after a restart.' });
  }
  return model;
}
