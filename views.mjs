import { BOSS_PERKS, DAILY_LEVELS, CRITTER_UNLOCKS, meetsRecruitmentRequirement } from './data.mjs';
import { ACTS, CARDS, CRITTERS, COMPANION_ABILITIES, FLOODGATE_RECOIL_PERCENT, FRAIL_BLOCK_LOSS, HARD_PERKS, LEVELS_PER_ACT, TRAIL, TYPES, briarHealer, canAffordCard, canTakeTurn, freeMoveAnimal, getCardDescription, getCompanionDescription, getEncounter, levelXp, LEVEL_UP_XP, matchup, previewRivalHealing, previewRoundDamage, regularWinsUntilLevelUp, trailPosition } from './game.mjs';
import { CAMPAIGN_LEVELS_PER_ACT, campaignBattleTitle, campaignPosition, COMBAT_TERMS, MUTATIONS, POTIONS, POTION_LIMIT } from './data.mjs';

export const playerName = (seat) => `Player ${seat + 1}`;
export const escape = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);
export const button = (label, action, { style = 'secondary', disabled = false, data = '' } = {}) =>
  `<button type="button" class="button button-${style}" data-do="${action}" ${data} ${disabled ? 'disabled' : ''}>${label}</button>`;

export function potionAcquisitions(state, previous) {
  if (!previous || !state || state.runId !== previous.runId || state.duel) return [];
  return state.players.flatMap((player, seat) => {
    const before = [...(previous.players[seat]?.potions ?? [])];
    return (player.potions ?? []).flatMap((id) => {
      const index = before.indexOf(id);
      if (index < 0 && POTIONS[id]) return [`${CRITTERS[player.critterId].name} got a potion: ${POTIONS[id].name}.`];
      if (index >= 0) before.splice(index, 1);
      return [];
    });
  });
}

export function titleScreen({ savedGame = '', modes }) {
  return `<section class="hero title-screen">
    <img class="hero-art" src="/assets/hollow-trail.webp" alt="">
    <div class="hero-copy"><h1>The Hollow Trail</h1>
      ${savedGame}
      ${modes}
    </div>
  </section>`;
}

export function routeRecruits(state, route, owned, progress) {
  const { bossLevel, level, actIndex } = trailPosition(state.encounter);
  const afterWin = {
    wins: (progress.wins ?? 0) + 1,
    clears: (progress.clears ?? 0) + Number(bossLevel),
    encounter: Math.max(progress.encounter ?? 0, actIndex > 0 || bossLevel ? 3 : Math.min(level, 2)),
  };
  return [...new Set(route.enemies.map(({ animal }) => animal))].flatMap((id) => {
    const gate = CRITTER_UNLOCKS[id];
    if (!gate || gate.kind === 'starter' || owned.has(id)) return [];
    const ability = COMPANION_ABILITIES[id];
    const requirement = gate.kind === 'encounter'
      ? ['Win your first fight', 'Win your second fight', 'Clear Act I'][gate.count - 1] ?? 'Career milestone required'
      : `${gate.count} career ${gate.kind === 'clears' ? 'boss' : 'fight'} wins needed`;
    return [{
      name: CRITTERS[id].name,
      ability: ability.name,
      description: getCompanionDescription(id, 0, { compact: true, solo: state.players.length === 1 }),
      requirement: meetsRecruitmentRequirement(id, afterWin) ? '' : requirement,
    }];
  });
}

export function portraitAsset(animal, mutation) {
  return `assets/${mutation === 'glitched' ? 'glitched/' : ''}${animal}.webp`;
}

export function art(animal, className, fallback = animal, mutation) {
  return `<span class="${className}"${mutation ? ` data-mutation="${escape(mutation)}"` : ''}><img src="${escape(portraitAsset(animal, mutation))}" alt="" width="384" height="${mutation === 'glitched' ? 384 : 512}" ${className === 'critter-art' ? 'loading="lazy"' : ''}><span class="art-fallback" hidden aria-hidden="true">${escape(fallback)}</span></span>`;
}

export function regularLevelProgress(state) {
  const wins = regularWinsUntilLevelUp(state);
  if (wins === null) return 'Defeat rivals in an Elite fight to earn XP.';
  return `${wins} regular ${wins === 1 ? 'win' : 'wins'} to your next level-up. Elite wins level you up immediately.`;
}

export function levelMeter(state, seat, { showName = false } = {}) {
  const player = state.players[seat];
  const name = escape(CRITTERS[player.critterId].name);
  const xp = levelXp(state, seat);
  return `<div class="xp-meter">
    <div class="xp-meter-label"><strong>${showName ? `${name} · ` : ''}Level ${player.level}</strong><span>${xp}/${LEVEL_UP_XP} XP</span></div>
    <progress value="${xp}" max="${LEVEL_UP_XP}" aria-label="${name}’s XP toward level ${player.level + 1}"></progress>
  </div>`;
}

function health(unit) {
  return `<span class="health-label">
    <span><span class="combat-metric-label">HP</span> <strong>${unit.hp}/${unit.maxHp}</strong></span>
    ${unit.block ? `<span><span class="combat-metric-label">Block</span> <strong>${unit.block}</strong></span>` : ''}
  </span>
    <span class="health-bar" aria-hidden="true"><span style="width:${Math.max(0, unit.hp / unit.maxHp * 100)}%"></span></span>`;
}

function effects(unit, scope, className = '') {
  const active = ['strength', 'vulnerable', 'frail', 'poison', 'marked'].filter((key) => unit[key]);
  if (!active.length) return '';
  return `<span class="unit-effects ${className}">
    ${active.map((key) => {
      const { label, text } = COMBAT_TERMS[key];
      const amount = key === 'marked' ? '' : ` ${key === 'strength' ? '+' : ''}${unit[key]}`;
      const descriptionId = `term-${scope}-${key}`;
      return `<button class="effect-${key}" type="button" data-effect="${key}" aria-describedby="${descriptionId}">${label}${amount}</button><span id="${descriptionId}" hidden>${escape(text)}</span>`;
    }).join('')}
  </span>`;
}

function allyCard(player, seat, state, skin) {
  const critter = CRITTERS[player.critterId];
  return `<div class="unit-card ${canTakeTurn(state, seat) ? 'is-active' : ''} ${player.hp <= 0 ? 'is-defeated' : ''}">
    ${art(critter.id, 'unit-art', critter.name, skin)}
    <div class="unit-info">
      <span class="combat-label">${playerName(seat)} · Lv. ${player.level} · ${escape(TYPES[critter.type].name)}</span>
      <strong class="unit-name">${escape(critter.name)}</strong>
      ${health(player)}
      ${effects(player, `team-${seat}`)}
      ${(player.bossPerks ?? []).map((id) => `<span class="unit-meta" title="${escape(BOSS_PERKS[id].description)}">${escape(BOSS_PERKS[id].name)}</span>`).join('')}
      ${player.hardPerk ? `<span class="unit-meta" title="${escape(HARD_PERKS[player.hardPerk].description)}">${escape(HARD_PERKS[player.hardPerk].name)}</span>` : ''}
      <span class="unit-meta">${player.hp <= 0 ? 'Fainted' : `${player.energy} energy`}</span>
      ${player.companionId ? `<span class="unit-meta">With ${escape(CRITTERS[player.companionId].name)} · ${escape(TYPES[CRITTERS[player.companionId].type].name)} companion</span>` : ''}
    </div>
  </div>`;
}

const teamIntents = ['eclipse', 'teamAttack', 'openingSurge'];
const defenseIntents = ['guard', 'shadowWard'];
const attackIntents = ['attack', 'frailAttack', 'crownCurse', ...teamIntents];
const intentBlock = (intent, enemy) => Math.max(0, intent.amount - (enemy.frail ? FRAIL_BLOCK_LOSS : 0));
const intentDamage = (intent, enemy, player) =>
  Math.floor(intent.amount * matchup(CRITTERS[enemy.animal].type, CRITTERS[player.critterId].type));
const intentVictim = (intent, state) => state.players[intent.target]?.hp > 0
  ? intent.target : state.players.findIndex((player) => player.hp > 0);

export function intentBadgeAmount(intent, enemy, state) {
  if (!intent) return '';
  if (defenseIntents.includes(intent.type)) return String(intentBlock(intent, enemy));
  if (!attackIntents.includes(intent.type)) return '';
  const targets = teamIntents.includes(intent.type)
    ? state.players.filter((player) => player.hp > 0)
    : [state.players[intentVictim(intent, state)]].filter(Boolean);
  return targets.map((player) => intentDamage(intent, enemy, player)).join('/');
}

export function intentLabel(intent, enemy, state, brief = false) {
  if (!intent) return '';
  if (intent.type === 'guard') return `Will gain ${intentBlock(intent, enemy)} Block`;
  if (intent.type === 'shadowWard') {
    const recovery = previewRivalHealing(state, enemy, intent);
    const healing = recovery.target >= 0 ? `${recovery.amount} HP at current health` : `up to ${recovery.limit} HP`;
    return `Shadow Ward · will gain ${intentBlock(intent, enemy)} Block and heal ${healing}`;
  }
  if (intent.type === 'mendRivals') {
    const rule = `Heals the living ally missing the most HP for up to ${intent.amount} HP`;
    if (!state.enemies?.includes(enemy)) return rule;
    const recovery = previewRivalHealing(state, enemy, intent);
    const ally = state.enemies[recovery.target];
    if (!ally) {
      const hasAlly = state.enemies.some((rival) => rival !== enemy && rival.hp > 0);
      return hasAlly ? (brief ? 'Mend · ally at full HP' : `${rule}. All living allies are currently at full HP.`) :
        'No other rival to mend';
    }
    const summary = `${ally.name} +${recovery.amount} HP`;
    return brief ? summary : `${rule}. Current forecast is ${summary}.`;
  }
  if (intent.type === 'rally') return `Rallies · gains ${intent.amount} Strength for this fight`;
  if (intent.type === 'spentSurge') return 'Opening Surge spent';
  if (intent.type === 'brokenGuard') return 'Guard broken · skips its action';
  const name = (seat) => state.players.length === 1 ? 'you' : `${CRITTERS[state.players[seat].critterId].name} (P${seat + 1})`;
  const damage = (seat) => intentDamage(intent, enemy, state.players[seat]);
  const damageRule = brief ? '' : '. Damage shown after type matchup, before Vulnerable and Block';
  if (teamIntents.includes(intent.type)) {
    const hits = state.players.filter((player) => player.hp > 0).map((player) => `${name(player.id)} for ${damage(player.id)}`).join(', ');
    if (intent.type === 'openingSurge') {
      const count = intent.attacksRemaining;
      const timing = count === 1 ? 'the next attack' : `the next ${count} attacks`;
      if (brief) return `Opening Surge · hits ${hits} after ${timing}`;
      const rush = count === 2 ? 'Aim both attacks here' : intent.focusedAttacks === 1 ? 'Aim the next attack here' : '';
      const recoil = rush ? ` ${rush}. If at least one familiar survives and no hit is fully blocked, recoil deals ${FLOODGATE_RECOIL_PERCENT}% max HP to each living rival through Block.` : '';
      return `Opening Surge · hits ${hits} after ${timing} or at round end${damageRule}. Fully block one hit to strip rival Block and make them Vulnerable.${recoil}`;
    }
    return `${intent.type === 'eclipse' ? 'Eclipse · ' : ''}Hits ${hits}${intent.type === 'eclipse' ? ' and applies Vulnerable' : ''}${damageRule}`;
  }
  const victim = intentVictim(intent, state);
  if (intent.type === 'crownCurse') return `Crown Curse · hits ${name(victim)} for ${damage(victim)}, applies Frail and Vulnerable${damageRule}`;
  return `Hits ${name(victim)} for ${damage(victim)}${intent.type === 'frailAttack' ? ' and applies Frail' : ''}${damageRule}`;
}

function rivalIntent(enemy, index, state) {
  const { intent } = enemy;
  if (!intent || enemy.hp === 0) return '';
  const description = intentLabel(intent, enemy, state);
  const summary = intentLabel(intent, enemy, state, true);
  const descriptionId = `intent-description-${index}`;
  return `<button class="intent rival-intent" type="button" data-intent="${escape(intent.type)}" aria-label="${escape(enemy.name)}’s intent: ${escape(summary)}" aria-describedby="${descriptionId}"><strong>Next move</strong><span>${escape(summary)}</span></button><span id="${descriptionId}" hidden>${escape(description)}</span>`;
}

function clearingFamiliar(player, active, skin) {
  const { id, name } = CRITTERS[player.critterId];
  return `<div class="clearing-familiar${active ? ' is-active' : ''}${player.hp ? '' : ' is-defeated'}" data-familiar-seat="${player.id}" data-critter="${escape(id)}" ${active && player.hp > 0 ? 'data-block-drop' : ''}>
    ${art(id, 'clearing-portrait', name, skin)}
    <div class="clearing-nameplate"><strong class="unit-name">${escape(name)}</strong><span class="rival-vitals">${health(player)}</span></div>
  </div>`;
}

function enemyCard(enemy, index, state, seat) {
  const alive = enemy.hp > 0;
  const healer = briarHealer(state, enemy);
  const bondTarget = !state.duel && state.players.length > 1 && state.lastTarget === index && state.lastAttacker !== seat && !state.bondTriggered;
  const defenderType = CRITTERS[enemy.animal].type;
  return `<div class="rival-entry"><button class="unit-card rival-card ${alive ? '' : 'is-defeated'}" type="button" data-do="target" data-index="${index}" data-rival-type="${escape(defenderType)}" tabindex="-1" ${alive ? '' : 'disabled'}>
    ${art(enemy.animal, 'unit-art', enemy.name, enemy.mutation)}
    <span class="unit-info">
      ${alive ? '<span class="rival-aim-label" aria-hidden="true"></span>' : '<span class="target-label">Defeated</span>'}
      <strong class="unit-name">${escape(enemy.name)}</strong>
      <span class="combat-label">${escape(TYPES[defenderType].name)}${enemy.mutation ? ` · <b class="rival-mutation" data-mutation="${escape(enemy.mutation)}">${escape(MUTATIONS[enemy.mutation]?.name)}</b>` : ''}${bondTarget ? ' · Bond Strike ready' : enemy.boss ? (state.encounter === TRAIL.length - 1 ? ' · Final boss' : ' · Act boss') : ''}</span>
      <span class="rival-vitals">${health(enemy)}</span>
      ${alive ? `<span class="rival-matchup" hidden></span>
        ${healer ? `<span class="type-matchup">Briar Ward from ${escape(healer.name)} · half attack damage</span>` : ''}
        ${enemy.poison >= enemy.hp ? '<span class="type-matchup">Poison is lethal at current HP</span>' : ''}` : ''}
    </span>
  </button>${rivalIntent(enemy, index, state)}${alive ? effects(enemy, `rival-${index}`, 'rival-effects') : ''}</div>`;
}

export function trailLocation(encounter, shortCampaign) {
  const { actIndex, level } = campaignPosition(encounter, shortCampaign);
  return `Act ${actIndex + 1} · Level ${level} of ${LEVELS_PER_ACT}`;
}

export function progress(state) {
  const { actIndex, level } = campaignPosition(state.encounter, state.shortCampaign);
  const actLength = state.shortCampaign ? CAMPAIGN_LEVELS_PER_ACT : LEVELS_PER_ACT;
  if (state.daily) return `<p class="progress-track" aria-label="Daily challenge progress">Fight ${state.encounter + 1} / ${DAILY_LEVELS}</p>`;
  return `<ol class="progress-track" aria-label="Campaign progress">${ACTS.map((_, index) =>
    `<li class="${index < actIndex ? 'is-complete' : ''}" ${index === actIndex ? 'aria-current="step"' : ''}>Act ${index + 1}${index < actIndex ? ' · Cleared' : index === actIndex ? level > actLength ? ' · Finishing saved encounter' : ` · ${level}/${actLength}` : ''}</li>`).join('')}</ol>`;
}

export function purse(state) {
  return `<span class="gold-counter" aria-label="Shared wallet, ${state.gold} gold"><span aria-hidden="true">✦</span> ${state.gold} gold</span>`;
}

const buildHints = {
  venomSalve: ['venomFang', 'Stacks Poison for {card}.'],
  venomFang: ['venomSalve', 'Extra damage from {card}’s Poison.'],
  rootBrace: ['shieldBash', 'Builds Block that {card} can spend.'],
  shieldBash: ['rootBrace', 'Spends Block gained from {card} for damage.'],
  graveOmen: ['graveBreaker', 'Applies Vulnerable for {card}’s bonus.'],
  graveBreaker: ['graveOmen', 'Follow {card} for extra damage and Block.'],
  boneBulwark: ['grimResolve', 'Applies Frail to trigger {card}’s Strength.'],
  grimResolve: ['boneBulwark', 'Turns {card}’s Frail into Strength.'],
  chorusPrelude: ['crescendo', 'Saves energy for more {card} hits next turn.'],
  crescendo: ['chorusPrelude', 'Spend energy saved by {card} on more hits.'],
  hollowRefrain: ['shatteringNote', 'Marks a rival for {card}’s bonus damage.'],
  shatteringNote: ['hollowRefrain', 'Cash in the Mark from {card} before another hit.'],
  starChart: ['cometTrail', 'Banks energy that {card} can spend this turn.'],
  cometTrail: ['starChart', 'Spends energy saved by {card} for damage now.'],
  starlitShelter: ['guidingRay', 'Raises Block so {card} can heal this turn.'],
  guidingRay: ['starlitShelter', 'Play after {card} to heal behind Block.'],
};

export function draftDeckHint(cardId, deck) {
  const baseId = cardId.replace(/\+$/, '');
  const card = CARDS[cardId];
  const otherCards = deck.filter((id) => id.replace(/\+$/, '') !== baseId).map((id) => CARDS[id]);
  const pair = buildHints[baseId];
  const partner = pair && otherCards.find(({ id }) => id.replace(/\+$/, '') === pair[0]);
  if (partner) return pair[1].replace('{card}', partner.name);

  const first = (matches) => otherCards.find(matches)?.name;
  const payoff = [
    [card.markedBonus, (other) => other.mark, 'Follow {card} to use its Mark.'],
    [card.poisonDamageCap, (other) => other.poison, 'Follow {card} to use its Poison.'],
    [card.vulnerableBonus, (other) => other.vulnerable, 'Follow {card} to use its Vulnerable.'],
    [card.frailStrength, (other) => other.frail, 'Follow {card} to use its Frail.'],
    [card.spendReserve, (other) => other.nextEnergy, 'Can spend energy saved by {card} this turn.'],
    [card.guardedHeal || card.spendBlock, (other) => other.block, 'Follow {card} to use its Block.'],
    [card.cost === 'X', (other) => other.nextEnergy || other.energy, 'Extra energy from {card} lets this repeat more.'],
    [card.nextEnergy || card.energy, (other) => other.cost === 'X', 'Gives {card} more energy for repeats.'],
    [card.mark, (other) => other.markedBonus, 'Sets up {card}’s Mark bonus.'],
    [card.block, (other) => other.guardedHeal || other.spendBlock, 'Builds Block for {card}.'],
  ];
  for (const [relevant, matches, hint] of payoff) {
    const name = relevant && first(matches);
    if (name) return hint.replace('{card}', name);
  }
  return '';
}

export function energyBadge(cost) {
  const label = cost === 'X' ? 'Spends all remaining energy' : `${cost} energy`;
  return `<span class="card-cost" aria-label="${label}" title="${label}">${cost}</span>`;
}

export function actionCard(state, seat, cardId, index, enabled, draft = false, selectedCard) {
  const card = CARDS[cardId];
  const active = draft && selectedCard === cardId;
  const copies = draft ? state.players[seat].deck.filter((id) => id === cardId || id === cardId + '+').length : 0;
  const hint = draft ? draftDeckHint(cardId, state.players[seat].deck) : '';
  const aim = !draft && card.target === 'enemy' ? `data-aim="${escape(card.name)}" ${card.damage ? `data-move-type="${escape(CRITTERS[state.players[seat].critterId].type)}"` : ''} aria-pressed="false" aria-describedby="attack-instructions"` : '';
  const selfDrag = !draft && card.target === 'none';
  const blockDrag = selfDrag && (card.block || card.allyBlock);
  const emblem = blockDrag ? '⛨' : ({ attack: '⚔', support: '✦', skill: '☾' })[card.type] ?? '✦';
  const block = selfDrag ? `data-block-drag="${escape(card.name)}" aria-describedby="attack-instructions"` : '';
  return `<button type="button" class="play-card card-${escape(card.type)}" data-do="${draft ? 'draft-pick' : 'play'}" data-seat="${seat}" data-id="${escape(cardId)}" data-index="${index}" data-card-help="${escape(getCardDescription(state, seat, cardId))}" ${aim} ${block} ${draft ? `aria-pressed="${active}"` : ''} ${enabled ? '' : 'disabled'}>
    ${energyBadge(card.cost)}
    <span class="card-type">${active ? '✓ Selected · ' : ''}${blockDrag ? 'Block' : escape(card.type)}</span>
    ${draft ? '' : `<span class="card-emblem" aria-hidden="true">${emblem}</span>`}
    <strong class="card-title">${escape(card.name)}</strong>
    <span class="card-effect">${escape(getCardDescription(state, seat, cardId, { compact: !draft }))}</span>
    ${draft && card.build ? `<span class="draft-card-copies">${escape(card.build)} build</span>` : ''}
    ${hint ? `<span class="draft-deck-hint">${escape(hint)}</span>` : ''}
    ${copies ? `<span class="draft-card-copies">${copies} in deck</span>` : ''}
  </button>`;
}

function combatPile(kind, label, count, seat) {
  return `<button type="button" class="combat-pile" data-do="view-battle-deck" data-id="${kind}" data-seat="${seat}" data-pile="${kind}" aria-haspopup="dialog" aria-label="View ${label.toLowerCase()} pile, ${count} ${count === 1 ? 'card' : 'cards'}">
    <span class="pile-stack" aria-hidden="true">${count}</span><span>${label}</span>
  </button>`;
}

function companionControl(player, canAct, pending, solo, skin) {
  const animal = player.companionId;
  if (!animal) return '';
  const ability = COMPANION_ABILITIES[animal];
  const status = player.companionUsed ? 'Used this round' : canAct ? 'Ready · 0 energy' : 'Ready on your turn';
  return `<button type="button" class="button battle-companion" data-do="companion-strike" data-seat="${player.id}" data-companion-seat="${player.id}"
      data-aim="${escape(ability.name)}" data-move-type="${escape(CRITTERS[animal].type)}" aria-pressed="false" aria-describedby="companion-effect attack-instructions"
      ${!canAct || pending || player.companionUsed ? 'disabled' : ''}>
    ${art(animal, 'battle-companion-art', animal, skin)}
    <span class="battle-companion-copy"><strong>${escape(CRITTERS[animal].name)} · ${escape(ability.name)}</strong>
      <span id="companion-effect">${escape(getCompanionDescription(animal, player.attackBonus + player.strength, { compact: true, solo }))}</span>
    </span>
    <span class="battle-companion-status">${status}</span>
  </button>`;
}

export function combatSeat(state, room) {
  return state.practiceBot ? 0 : (state.simultaneous || state.duel) && room ? room.seat : state.activePlayer;
}

export function combatTurn(state, seat) {
  return `${state.encounter}:${state.round}:${seat}`;
}

function roundDamage(state, seat) {
  const forecast = previewRoundDamage(state);
  const { incoming, blocked, hpLoss } = forecast[seat];
  const summary = incoming ? `${incoming} incoming · ${blocked} blocked · ${hpLoss} HP at risk` : 'No incoming damage';
  const breakdown = state.players.map((player, index) => {
    const risk = forecast[index];
    return `${CRITTERS[player.critterId].name}: ${risk.incoming} incoming, ${risk.blocked} blocked, ${risk.hpLoss} HP at risk.`;
  }).join(' ');
  return `<button type="button" class="round-damage" data-rule aria-describedby="round-damage-help" data-hp-risk="${hpLoss}"><strong>Round end</strong><span>${summary}</span></button>
    <span id="round-damage-help" hidden>Forecast if no more moves are played this round. Incoming damage includes type matchup and Vulnerable. HP at risk is capped at remaining HP. ${escape(breakdown)}</span>`;
}

export function combat(state, { room, pending, newCards, skinFor = () => null }) {
  const seat = combatSeat(state, room);
  const player = state.players[seat];
  const waitingSeat = room && room.seat !== seat ? room.seat : null;
  const canAct = canTakeTurn(state, seat) && (!room || room.seat === seat);
  const enabled = canAct && !pending;
  const entry = getEncounter(state);
  const other = state.players[1 - seat];
  const name = CRITTERS[player.critterId].name;
  const moveAnimal = freeMoveAnimal(state, player);
  const freeMoveReady = moveAnimal && !player.companionUsed;
  const freeMove = COMPANION_ABILITIES[moveAnimal];
  const companionOwner = state.players[waitingSeat ?? seat];
  const playableCards = player.hand.filter((id) => canAffordCard(CARDS[id], player.energy));
  const canAim = freeMoveReady || playableCards.some((id) => CARDS[id].target === 'enemy');
  const canTap = playableCards.some((id) => CARDS[id].target !== 'enemy');
  const partnerName = other && CRITTERS[other.critterId].name;
  const waiting = state.simultaneous || state.duel ? `Waiting for ${partnerName}` : `Waiting for ${name}`;
  const turnTitle = room || state.practiceBot ? canAct ? `Your turn as ${name}` : waiting : `${name}’s turn`;
  const waitingInstructions = state.simultaneous && player.hp > 0
    ? 'You ended your turn. Your partner can keep playing.'
    : 'You can look at the rivals while you wait.';
  let next = 'The rivals act next.';
  if (state.simultaneous && other && canTakeTurn(state, other.id)) next = `The rivals act when ${partnerName} ends their turn.`;
  if (state.duel || (!state.simultaneous && seat === 0 && other?.hp > 0)) next = `${partnerName} goes next.`;
  const party = state.duel ? [player] : state.players;
  return `<div class="combat-screen${state.enemies.length >= 3 ? ' has-crowded-rivals' : ''}" data-turn="${combatTurn(state, seat)}">
    <header class="fight-heading">
      <div><p class="eyebrow">${state.duel ? '1v1' : `Act ${trailPosition(state.encounter).actIndex + 1}`} · Round ${state.round}</p><h1>${state.duel ? 'Duel' : escape(campaignBattleTitle(state, entry.name))}</h1></div>
      <details class="combat-info" data-view-state="combat-info"><summary class="button button-ghost">Battle info</summary>
        <div class="combat-info-panel">
          ${state.duel ? '' : progress(state) + purse(state)}
          <h2>${state.duel ? 'Your fighter' : 'Your team'}</h2><div class="combat-row">${party.map((unit) => allyCard(unit, unit.id, state, skinFor(unit.critterId, unit.id))).join('')}</div>
          ${party.map((unit) => {
            const animal = freeMoveAnimal(state, unit);
            if (!animal) return '';
            return `<div class="companion-battle">${art(animal, 'companion-art', animal, skinFor(animal, unit.id))}<span><strong>${escape(CRITTERS[animal].name)} · ${escape(COMPANION_ABILITIES[animal].name)}</strong><br>${escape(TYPES[CRITTERS[animal].type].name)} type · ${escape(getCompanionDescription(animal, unit.attackBonus + unit.strength, { solo: state.duel || state.players.length === 1 }))}</span></div>`;
          }).join('')}
          ${!state.duel && other?.hp > 0 && other.hand.length ? `<p class="secondary-hand"><strong>${escape(CRITTERS[other.critterId].name)}’s hand</strong> · ${other.hand.map((id) => escape(CARDS[id].name)).join(', ')}</p>` : ''}
          <details class="combat-terms" data-view-state="combat-terms"><summary>Combat terms</summary><dl>${Object.values(COMBAT_TERMS).map(({ label, text }) =>
            `<dt>${label}</dt><dd>${escape(text)}</dd>`).join('')}</dl></details>
          <div class="battle-log"><h2>Battle log</h2><ol>${state.log.slice(0, 4).map((row) => `<li>${escape(row)}</li>`).join('')}</ol></div>
        </div>
      </details>
    </header>
    <div class="arena-scroll" tabindex="0" aria-label="Battle arena">
      <section class="battlefield" aria-label="Battlefield">
        ${cardReveal(newCards)}
        <div class="rival-heading"><h2>${state.duel ? 'Opponent' : 'Rivals'}</h2><p id="aim-status" role="status"></p></div>
        <section class="clearing-party" aria-label="Your party">${party.map((member) => clearingFamiliar(member, member.id === seat, skinFor(member.critterId, member.id))).join('')}</section>
        <div class="combat-row clearing-rivals">${state.enemies.map((enemy, index) => enemyCard(enemy, index, state, seat)).join('')}</div>
      </section>
    </div>
    <section class="hand-panel" aria-labelledby="turn-heading" tabindex="-1">
        <div class="hand-heading" data-block-drop data-hud-seat="${seat}" data-critter="${escape(player.critterId)}">
          ${art(player.critterId, 'hud-portrait', name, skinFor(player.critterId, seat))}
          <div class="hud-familiar"><h2 id="turn-heading">${escape(turnTitle)}</h2><span class="turn-details">${player.hp}/${player.maxHp} HP${player.block ? ` · ${player.block} Block` : ''}</span>${state.duel ? '' : levelMeter(state, seat)}</div>
          <span class="turn-energy" role="group" aria-label="${player.energy} energy available${player.reserveEnergy ? `, plus ${player.reserveEnergy} next turn` : ''}">
            <span class="combat-metric-label" aria-hidden="true">Energy</span>
            <strong aria-hidden="true">${player.energy}</strong>
            ${player.reserveEnergy ? `<span class="energy-reserve" aria-hidden="true">+${player.reserveEnergy} next</span>` : ''}
          </span>
          <div class="hand-pagination" aria-label="Scroll hand">
            ${button('‹', 'hand-scroll', { data: 'data-index="-1" aria-label="Previous cards"' })}${button('›', 'hand-scroll', { data: 'data-index="1" aria-label="Next cards"' })}
          </div>
          ${button('End turn', 'end', { style: 'primary', disabled: !enabled, data: `data-seat="${seat}" title="${escape(next)}"` })}
        </div>
        ${companionControl(companionOwner, canAct, pending, state.duel || state.players.length === 1, skinFor(companionOwner.companionId, companionOwner.id))}
        <div class="hud-instructions">${state.duel ? '' : roundDamage(state, waitingSeat ?? seat)}<p class="turn-instructions" id="attack-instructions">${!canAct ? waitingInstructions : [canAim && 'Choose a move, then a target.', canTap && 'Tap a support card or drop it on your familiar.'].filter(Boolean).join(' ') || 'End your turn when you’re ready.'}</p>${button('Cancel aim', 'cancel-aim', { data: 'hidden' })}</div>
        ${effects(player, 'active', 'hand-effects')}
        <div class="card-table">
          ${combatPile('draw', 'Draw', player.drawPile.length, seat)}
          <div class="hand-grid combat-hand" aria-label="Hand">${player.hand.map((id, index) => actionCard(state, seat, id, index, enabled && canAffordCard(CARDS[id], player.energy))).join('') || '<p class="muted">No cards left in hand.</p>'}</div>
          ${combatPile('discard', 'Discard', player.discardPile.length, seat)}
        </div>
        <div class="turn-actions combat-actions">
          ${player.potions?.length ? `<details class="combat-potions" data-view-state="combat-potions"><summary class="button"><span aria-hidden="true">✦</span> Potion pouch <strong>${player.potions.length}/${POTION_LIMIT}</strong></summary><div class="combat-potion-list">${player.potions.map((id, index) => {
            const potion = POTIONS[id];
            return button(`${escape(potion.name)} · ${escape(potion.description)}`, 'use-potion', {
              disabled: !enabled || (potion.heal && player.hp >= player.maxHp),
              data: `data-seat="${seat}" data-index="${index}"`,
            });
          }).join('')}</div></details>` : ''}
          ${freeMove && !player.companionId && canAct ? button(`${escape(freeMove.name)} · ${player.companionUsed ? 'Used' : 'Free move'}`, 'companion-strike', { disabled: !enabled || !freeMoveReady, data: `data-seat="${seat}" data-aim="${escape(freeMove.name)}" data-move-type="${escape(CRITTERS[moveAnimal].type)}" aria-pressed="false" aria-describedby="attack-instructions"` }) : ''}
          <span class="hand-counts">${escape(TYPES[CRITTERS[player.critterId].type].name)} type</span>
          ${state.players.map((member, index) => button(`${state.players.length === 1 ? 'Deck' : escape(CRITTERS[member.critterId].name) + '’s deck'} (${member.deck.length})`, 'view-battle-deck', { data: `data-seat="${index}" data-id="deck" aria-haspopup="dialog"` })).join('')}
          ${waitingSeat === null ? '' : ['draw', 'discard'].map((kind) => button(`Your ${battleCardViews[kind].label}`, 'view-battle-deck', { data: `data-seat="${waitingSeat}" data-id="${kind}" aria-haspopup="dialog"` })).join('')}
        </div>
    </section>
  </div>`;
}

export function cardReveal(newCards) {
  if (!newCards.length) return '';
  return `<div class="recruit-banner" role="status"><strong>Cards unlocked</strong><span>${newCards.map((id) => escape(CARDS[id].name)).join(' · ')}. Added to your card library.</span></div>`;
}

export const battleCardViews = {
  hand: { key: 'hand', label: 'hand', summary: 'Read the full effects of the cards in your hand.' },
  deck: { key: 'deck', label: 'deck', summary: 'All cards in this deck, including your hand, draw pile, and discard pile.' },
  draw: { key: 'drawPile', label: 'draw pile', summary: 'Cards available to draw, listed by name.' },
  discard: { key: 'discardPile', label: 'discard pile', summary: 'Cards here are shuffled back into the draw pile when you need to draw and it is empty.' },
};
