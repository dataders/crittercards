import { createDevPractice, decodeBattleCode, devCampaignLevels, devPracticeOpponents, jumpDevScene } from './dev-box.mjs';
import { installMomentTools } from './moment-tools.mjs';
import { createTutorial } from './tutorial.mjs';
import {
  COUSINS, CRITTERS, CRITTER_UNLOCKS, CARDS, CARD_UNLOCKS, BASE_CARDS, startingLibraryFor,
  ENCOUNTERS, TRAIL, MERCHANTS, CAMPS, LEVEL_PERKS, HARD_PERKS, TYPES, COMPANION_ABILITIES, getCompanionDescription, createRun, applyAction, getEncounter, migrateCampaignRun,
  ACTS, LEVELS_PER_ACT, trailPosition, hardPerkOptions, getEnemyIntent, rivalHealth,
  getCardDescription, canAffordCard, freeMoveAnimal, canRemoveRunCard, canTakeTurn, canSkipFight, grantsLevelUp, recruitOptions, MIN_RUN_DECK_SIZE, CARD_REMOVAL_PRICE,
  advanceDuelFlip, botAction, createDailyRun, createDuel, duelOpponent,
} from './game.mjs';
import { BOSS_PERKS, bossPerkOptions, starterCritterIds, CAMPAIGN_DRAFT_CARDS, deckLibrary, describeCard, DAILY_LEVELS, POTIONS, POTION_LIMIT, potionPrice, isEliteRoute, CAMP_HEAL_PERCENT, levelPerkChoices, meetsRecruitmentRequirement, MUTATIONS, recruitKey, parseRecruitKey, SKIP_FIGHT_ROUTE, MUTATION_REWARD_ANIMAL, mutationAnimals, hasCompleteMutationCollection, hasMysteryRoute, CAMPAIGN_LEVELS, campaignActEncounters, campaignBattleTitle, campaignPosition, routesForCampaignLevel } from './data.mjs';
import { campaignBestLevel, dailyBestKey, dailyLevelsCleared, soloGoals, soloProgressKey, updateDailyBest, updateSoloProgress } from './solo-progress.mjs';
import { createCombatInput, createEffectHelp } from './combat-input.mjs';
import { captureCombatActors, freshCombatEffects, playCombatEffects } from './combat-effects.mjs';
import { createAudioController } from './audio.mjs';
import { watchGodotLoad } from './godot-loader.mjs';
import { buildCombatUI, buildRunUI, damageForecast } from './godot-models.mjs';
import { advanceManualDecisionSave, backupLimit, discardManualSave, godotSoloSaveKey, godotSoloSaveStatus, parseSaveBackup, readStorage, restoreSaveBackup, savedRewardChoices, savedRunStatus, saveKey, validateSavedRun, writeStorage } from './storage.mjs';
import { actionCard, art, battleCardViews, button, cardReveal, combat, combatSeat, combatTurn, energyBadge, escape, intentLabel, levelMeter, playerName, portraitAsset, potionAcquisitions, progress, purse, routeRecruits, regularLevelProgress, titleScreen, trailLocation } from './views.mjs';
import { captureViewState, restoreViewState, setupSelect } from './view-state.mjs';
import { createFriendProfile, createRoom, dailyLeaderboard, findPublicMatch, friendProfile, isTerminalRoomError, isUnavailableRoomError, joinRoom, resumeRoom, recoverRoom, roomInvite } from './transport.mjs';

const game = document.querySelector('#game');
const potionAlert = document.createElement('div');
potionAlert.className = 'potion-alert';
potionAlert.setAttribute('role', 'status');
document.body.append(potionAlert);
let potionAlertTimer;
const godotMode = location.pathname !== '/classic';
const versionLink = document.querySelector('#game-version-link');
versionLink.href = godotMode ? '/classic' : '/';
versionLink.textContent = godotMode ? 'Classic version' : 'Godot version';
let devAvailable = false;
let devUnlocked = false;
fetch('/dev-box/available', { cache: 'no-store' }).then((response) => {
  devAvailable = response.ok;
  if (devAvailable) document.querySelector('#open-dev-box').hidden = false;
}).catch(() => {});
const godotFrame = document.querySelector('#godot-battle');
const compactCombat = matchMedia('(max-width: 38rem), (max-width: 60rem) and (max-height: 32rem)');
let combatControlPreference;
function useBrowserCombatControls() {
  return combatControlPreference ?? false;
}
compactCombat.addEventListener('change', () => render());
let godotDelivery;
let stopGodotLoadWatch;
let godotLoadSlow = false;
let godotLoadFailed = false;
let godotAim = null;
let godotTurn;
let godotRunKey;
let godotRecoveryOpen = false;
let godotShopSeat = 0;
const nativeCampaignPhases = new Set(['combat', 'route', 'camp', 'shop', 'reward']);
let godotAutosave = false;
let titlePage = 'title';
let showShopUpgrades = false;
let showActMap = false;
const closeEffectHelp = createEffectHelp(game, document.querySelector('#effect-tooltip'));
const runTools = document.querySelector('#run-tools');
const browserSaveAndChoose = document.querySelector('[data-do="save-and-choose"]');
const soundtrack = document.querySelector('#soundtrack');
const musicToggle = document.querySelector('#music-toggle');
const mutationIndex = document.querySelector('#mutation-index');
const mutationIndexSummary = mutationIndex.querySelector('#mutation-index-summary');
const equipRarest = mutationIndex.querySelector('#equip-rarest');
const equipRarestStatus = mutationIndex.querySelector('#equip-rarest-status');
const mutationIndexAnimals = mutationIndex.querySelector('#mutation-index-animals');
const mutationMissingOnly = mutationIndex.querySelector('#mutation-missing-only');
const mutationExchange = mutationIndex.querySelector('#mutation-exchange');
const shareDialog = document.querySelector('#share-dialog');
const battleDeck = document.querySelector('#battle-deck');
const battleDeckTitle = battleDeck.querySelector('#battle-deck-title');
const battleDeckSummary = battleDeck.querySelector('#battle-deck-summary');
const battleDeckCards = battleDeck.querySelector('#battle-deck-cards');
const shareLink = document.querySelector('#share-link');
const shareApps = document.querySelector('#share-apps');
const shareStatus = document.querySelector('#share-status');
const devTools = document.querySelector('#dev-tools');
const devStatus = document.querySelector('#dev-tools-status');
const shopTalk = document.querySelector('#shop-talk');
const shopTalkReply = document.querySelector('#shop-talk-reply');
const shopTopics = {
  charlotte: 'I follow the trail with my cart and a lantern. I like hearing which parts of the woods people made it through.',
  cards: 'Check your Energy first. A cheap attack is useful when your hand is full of costly cards. If you keep taking hits, buy a good Block card.',
  rest: 'Look for a campfire on the trail map. You can heal there, upgrade a card, or pay to remove one from your deck.',
  mutations: 'Look for a rival with a mutation, then recruit it after you win. The Mutation Index tells you where to find each familiar.',
};
let shareData;
const invite = new URL(location.href).searchParams.get('room')?.toUpperCase() ?? '';
const collectionKey = 'crittercards.collection.v1';
const mutationCollectionKey = 'crittercards.mutations.v1';
const progressKey = 'crittercards.progress.v1';
const cardKey = 'crittercards.cards.v1';
const roomKey = 'crittercards.room.v1';
const devCheckpointKey = 'crittercards.dev-checkpoint.v1';
const dailyKey = 'crittercards.daily.v1';
const dailyBoardKey = 'crittercards.daily-board.v1';
const favoritesKey = 'crittercards.favorites.v1';
const backupKeys = {
  collection: collectionKey, mutations: mutationCollectionKey, progress: progressKey, cards: cardKey,
  soloProgress: soloProgressKey, dailyBest: dailyBestKey, favorites: favoritesKey, save: saveKey, autosave: godotSoloSaveKey,
};
const backupDialog = document.querySelector('#save-backup');
const backupStatus = document.querySelector('#save-backup-status');
const favorites = readStorage(localStorage, favoritesKey, {});
const favoriteFighters = new Set(favorites.fighters ?? []);
const favoriteSkins = new Map(Object.entries(favorites.skins ?? {}));
const dailyBoardDialog = document.querySelector('#daily-board');
const dailyBoardScore = document.querySelector('#daily-board-score');
const dailyBoardStatus = document.querySelector('#daily-board-status');
const dailyBoardButton = document.querySelector('#board-daily');
const allTimeBoardButton = document.querySelector('#board-all-time');
let showingAllTime = false;
let boardRequest = 0;
const duplicatePrice = 5;
setInterval(refreshDuelClock, 250);
let battleOpening;
let practiceBotTimer;
const tutorial = createTutorial({
  storageKey: godotMode ? 'crittercards.godot-tutorial.v1' : 'crittercards.tutorial.v1',
  returnFocus: () => document.querySelector('.game-menu[open] [data-do="rules"], .game-menu:not([open]) summary'),
  godot: godotMode,
});
const areaScenes = [
  { id: 'hollow', image: 'hollow-battle.webp', alt: 'Moonlit pines and a ruined stone arch', description: 'Follow the fireflies through old pines toward a moonlit stone arch.' },
  { id: 'canopy', image: 'drowned-canopy-battle.webp', alt: 'A flooded willow woodland with lights reflected in the water', description: 'Cross the flooded willows where lanterns glow beneath the mist.' },
  { id: 'court', image: 'thorn-court-battle.webp', alt: 'A ruined forest court surrounded by blackthorn', description: 'Enter a ruined court where blackthorn curls around the stones.' },
];
const { startMusic, syncSoundtrack, toggle: toggleMusic, pause: pauseMusic } = createAudioController(soundtrack, musicToggle, localStorage);

function openShare(roomCode, duel = false) {
  const url = new URL(location.href);
  url.search = '';
  url.hash = '';
  if (roomCode) url.searchParams.set('room', roomCode);
  const title = 'Crittercards · The Hollow Trail';
  const text = roomCode ? duel ? 'Join my Crittercards 1v1.' : 'Join my Crittercards co-op room.' : 'Play Crittercards with me.';
  shareData = { title, text, url: url.href };
  document.querySelector('#share-title').textContent = roomCode ? 'Share invite' : 'Share game';
  document.querySelector('#share-email').href =
    `mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(`${text}\r\n\r\n${url.href}`)}`;
  shareLink.value = url.href;
  shareApps.hidden = typeof navigator.share !== 'function' || navigator.canShare?.(shareData) === false;
  shareStatus.textContent = '';
  shareDialog.showModal();
}

const lessonDialog = document.querySelector('#combat-lesson');
const lessonStage = document.querySelector('#combat-lesson-stage');
let lesson;
let lessonStep;
const lessonPrompts = [
  'Play Claw Strike. An attack needs a target.',
  'Choose Ironhide to land your attack.',
  'Play Hold Fast to gain Block before the rival acts.',
  'Look at Ironhide’s next move. Is it an attack or Block?',
  'End your turn and watch your Block absorb the attack.',
];

function renderCombatLesson(message = '') {
  const [rival] = lesson.enemies;
  const player = lesson.players[0];
  const actions = [
    button('Claw Strike · 1 Energy', 'strike', { style: 'primary' }),
    button('Attack Ironhide', 'target', { style: 'primary' }),
    button('Hold Fast · 1 Energy', 'guard', { style: 'primary' }),
    button('Attack', 'attack-intent') + button('Block', 'block-intent'),
    button('End turn', 'end', { style: 'primary' }),
  ];
  lessonStage.innerHTML = `
    <p role="status">${escape(message || lessonPrompts[lessonStep] || 'Practice complete. You attacked, blocked, and read the rival’s next move.')}</p>
    <dl class="lesson-vitals"><div><dt>Ember</dt><dd>${player.hp}/${player.maxHp} HP · ${player.block} Block · ${player.energy} Energy</dd></div>
      <div><dt>Ironhide</dt><dd>${rival.hp}/${rival.maxHp} HP</dd>
      <dd>Next move · ${escape(intentLabel(rival.intent, rival, lesson, true))}</dd></div></dl>
    <div class="turn-actions">${actions[lessonStep] ?? button('Play single player', 'solo', { style: 'primary' })}</div>`;
}

function openCombatLesson() {
  lesson = applyAction(createRun(['fox'], 42), { type: 'route', player: 0, routeId: 'steady' });
  lesson.players[0].hand = ['strike', 'guard'];
  lesson.enemies.splice(1);
  Object.assign(lesson.enemies[0], { mutation: undefined, intent: { type: 'attack', amount: 5, target: 0 } });
  lessonStep = 0;
  renderCombatLesson();
  lessonDialog.showModal();
}

lessonStage.addEventListener('click', (event) => {
  const action = event.target.closest('button')?.dataset.do;
  if (!action) return;
  event.stopPropagation();
  if (action === 'solo') {
    lessonDialog.close();
    if (!ui.room && !ui.run) home('solo', true);
    return;
  }
  if (action === 'block-intent') {
    renderCombatLesson('Look for Attack in the next move. Hold Fast gives you Block against it.');
  } else {
    if (action === 'target' || action === 'guard') {
      lesson = applyAction(lesson, { type: 'play', player: 0, cardIndex: 0, ...(action === 'target' ? { target: 0 } : {}) });
    } else if (action === 'end') {
      lesson = applyAction(lesson, { type: 'endTurn', player: 0 });
    }
    lessonStep += 1;
    renderCombatLesson();
  }
  lessonStage.querySelector('button')?.focus();
});

const friendsDialog = document.querySelector('#friends');
const friendsCreate = document.querySelector('#friends-create');
const friendsRequest = document.querySelector('#friends-request');
const friendsPanel = document.querySelector('#friends-panel');
const friendsLists = document.querySelector('#friends-lists');
const friendsStatus = document.querySelector('#friends-status');
const friendKey = 'crittercards.friend-profile.v1';
let friendTicket = readStorage(localStorage, friendKey, null);
let friendsBusy = false;
let shownFriends;
const friendActionLabels = {
  accept: 'Accept', decline: 'Decline', cancel: 'Cancel', invite: 'Invite to 1v1',
  joinInvite: 'Join 1v1', declineInvite: 'Decline invite',
};

function showFriendProfile(profile) {
  shownFriends = profile ? JSON.stringify([profile.friends, profile.incoming, profile.outgoing, profile.gameInvites]) : null;
  friendsCreate.hidden = false;
  friendsPanel.hidden = !profile;
  if (!profile) return;
  friendsCreate.hidden = true;
  document.querySelector('#friend-code').textContent = profile.code;
  friendsLists.innerHTML = [
    ['Duel invites', profile.gameInvites ?? [], ['joinInvite', 'declineInvite']],
    ['Incoming requests', profile.incoming, ['accept', 'decline']],
    ['Sent requests', profile.outgoing, ['cancel']],
    ['Friends', profile.friends, ['invite']],
  ].map(([label, people, actions]) => `<section class="friend-list"><h3>${label}</h3>
    ${people.length ? `<ul>${people.map(({ name, code }) => `<li><span>${escape(name)} · ${escape(code)}</span>
      ${actions.map((action) => button(friendActionLabels[action], action, { data: `data-friend-code="${escape(code)}" aria-label="${friendActionLabels[action]} · ${escape(name)}"` })).join('')}</li>`).join('')}</ul>` : '<p>None yet.</p>'}</section>`).join('');
}

async function updateFriends(operation, message = '') {
  if (friendsBusy) return;
  friendsBusy = true;
  const controls = friendsDialog.querySelectorAll('button:not([formmethod])');
  for (const control of controls) {
    if (control.closest('form')?.method !== 'dialog') control.disabled = true;
  }
  try {
    showFriendProfile(await operation());
    friendsStatus.textContent = message;
  } catch (error) {
    if (error.status === 404) {
      showFriendProfile(null);
      friendTicket = null;
      writeStorage(localStorage, friendKey, null);
    }
    friendsStatus.textContent = error.message;
  } finally {
    friendsBusy = false;
    for (const control of controls) control.disabled = false;
  }
}

friendsCreate.addEventListener('submit', (event) => {
  event.preventDefault();
  updateFriends(async () => {
    friendTicket = await createFriendProfile(friendsCreate.elements.name.value.trim());
    writeStorage(localStorage, friendKey, friendTicket);
    return friendProfile(friendTicket);
  }, 'Your friend profile is ready.');
});
friendsRequest.addEventListener('submit', (event) => {
  event.preventDefault();
  const target = friendsRequest.elements.code.value.trim().toUpperCase();
  updateFriends(async () => {
    const profile = await friendProfile(friendTicket, { action: 'request', target });
    friendsRequest.reset();
    return profile;
  }, 'Friend request sent.');
});
friendsLists.addEventListener('click', (event) => {
  const control = event.target.closest('[data-friend-code]');
  if (!control) return;
  event.stopPropagation();
  const action = control.dataset.do;
  const target = control.dataset.friendCode;
  const room = ui.room;
  if ((action === 'invite' || action === 'joinInvite') && (ui.run || ui.reconnect ||
      (room && (action === 'joinInvite' || room.state || !room.duel || room.publicMatch || room.seat !== 0 || room.joined[1])))) {
    friendsStatus.textContent = 'Return to the title or open an empty private duel room before inviting a friend.';
    return;
  }
  updateFriends(async () => {
    const profile = await friendProfile(friendTicket, {
      action, target, ...(action === 'invite' && room ? { roomCode: room.code, roomToken: room.token } : {}),
    });
    if (profile.room) {
      const { code, token } = profile.room;
      writeStorage(sessionStorage, roomKey, { code, token });
      attachRoom(await resumeRoom(code, token));
      friendsDialog.close();
      ui.notice = action === 'invite' ? 'Duel invite sent. Your friend can accept in Friends.' : '';
      render();
    }
    return profile;
  }, action === 'invite' ? 'Duel invite sent.' : '');
});
document.querySelector('#friends-refresh').addEventListener('click', () => updateFriends(() => friendProfile(friendTicket)));
setInterval(async () => {
  if (!friendsDialog.open || !friendTicket || friendsBusy) return;
  const ticket = friendTicket;
  try {
    const profile = await friendProfile(ticket);
    if (!friendsDialog.open || friendsBusy || friendTicket !== ticket) return;
    const lists = JSON.stringify([profile.friends, profile.incoming, profile.outgoing, profile.gameInvites]);
    if (shownFriends !== lists) showFriendProfile(profile);
  } catch {}
}, 4000);
document.querySelector('#copy-friend-code').addEventListener('click', async () => {
  if (!friendTicket) return;
  try {
    await navigator.clipboard.writeText(friendTicket.code);
    friendsStatus.textContent = 'Friend code copied.';
  } catch {
    friendsStatus.textContent = `Your friend code is ${friendTicket.code}.`;
  }
});

shareApps.addEventListener('click', async () => {
  const data = shareData;
  try {
    await navigator.share(data);
    if (shareData === data) shareDialog.close();
  } catch (error) {
    if (shareData === data && error.name !== 'AbortError') {
      shareStatus.textContent = 'Choose Email or copy the link to share it.';
    }
  }
});

document.querySelector('#share-copy').addEventListener('click', async () => {
  const data = shareData;
  try {
    await navigator.clipboard.writeText(data.url);
    if (shareData === data) shareStatus.textContent = 'Link copied.';
  } catch {
    if (shareData !== data || !shareDialog.open) return;
    shareLink.focus();
    shareLink.select();
    shareStatus.textContent = 'The link is selected. Copy it to share.';
  }
});

function waitingForPublicMatch(room) {
  return room?.publicMatch && room.seat === 0 && !room.joined[1];
}

const savedCollection = readStorage(localStorage, collectionKey, []);
const collection = new Set([...starterCritterIds, ...(Array.isArray(savedCollection) ? savedCollection : [])]);
const mutationData = readStorage(localStorage, mutationCollectionKey, {});
const variants = new Set(Array.isArray(mutationData.variants) ? mutationData.variants.filter((key) => parseRecruitKey(key)?.mutation) : []);
const skinPreferences = new Map(Object.entries(mutationData.equipped ?? {}));

function equippedSkin(id) {
  const skin = skinPreferences.get(id);
  return skin && variants.has(recruitKey(id, skin)) ? skin : null;
}

function saveFavorites() {
  return writeStorage(localStorage, favoritesKey, { fighters: [...favoriteFighters], skins: Object.fromEntries(favoriteSkins) });
}

function refreshMutationCollection() {
  const saved = readStorage(localStorage, mutationCollectionKey, {});
  if (Array.isArray(saved.variants)) {
    for (const key of saved.variants) {
      if (parseRecruitKey(key)?.mutation) variants.add(key);
    }
  }
  for (const [id, skin] of Object.entries(saved.equipped ?? {})) skinPreferences.set(id, skin);
}

function unlockMutationReward() {
  if (collection.has(MUTATION_REWARD_ANIMAL) || !hasCompleteMutationCollection(variants)) return;
  collection.add(MUTATION_REWARD_ANIMAL);
  const saved = readStorage(localStorage, collectionKey, []);
  const animals = new Set([...(Array.isArray(saved) ? saved : []), ...collection]);
  writeStorage(localStorage, collectionKey, [...animals]);
}

function saveMutationCollection(overrides = {}) {
  return writeStorage(localStorage, mutationCollectionKey, {
    ...readStorage(localStorage, mutationCollectionKey, {}),
    variants: [...variants], equipped: Object.fromEntries(skinPreferences),
    ...overrides,
  });
}

const cardLibrary = [...deckLibrary];
const savedCards = readStorage(localStorage, cardKey, []);
const earnedCards = Object.values(CARD_UNLOCKS).filter((group) =>
  Array.isArray(savedCards) && group.some((id) => savedCards.includes(id))).flat();
const knownCards = new Set([...BASE_CARDS, ...earnedCards, ...CAMPAIGN_DRAFT_CARDS]);
const ui = {
  mode: invite ? 'online' : 'local',
  showSetup: Boolean(invite),
  picks: [null, null],
  companions: [null, null],
  pickSeat: 0,
  filter: 'all',
  room: null,
  reconnect: null,
  stopWatching: null,
  run: null,
  perks: [null, null],
  hardPerks: [null, null],
  bossPerks: [null, null],
  drafts: [null, null],
  recruitSelections: [null, null],
  recruits: [],
  newCards: [],
  pending: false,
  error: '',
  notice: '',
  joinCode: invite,
  inviteActive: Boolean(invite),
  inviteDetails: null,
  savedRunOrigin: null,
  savedRecruitSeat: null,
};
let presentedBattle;
let lastCardPlay;
let battleCardsView;
let runToolsMarkup;
const momentState = () => ui.room ? ui.room.state : ui.run;
const momentTools = installMomentTools({
  getState: momentState,
  getContext: () => {
    const state = momentState();
    return {
      client: godotMode && !godotFrame.hidden ? 'godot' : 'browser',
      mode: ui.room ? 'room' : state?.players.length === 2 ? 'shared' : 'solo',
      seat: state ? godotSceneSeat(state) : 0,
    };
  },
});
let soloProgress = updateSoloProgress(readStorage(localStorage, soloProgressKey, null));
let recruitProgress = readStorage(localStorage, progressKey, { runs: {}, wins: 0, clears: 0, encounter: 0 });

function ownsRecruitsFor(seat) {
  const owner = ui.room?.seat ?? ui.savedRecruitSeat;
  return owner == null || owner === seat;
}

function updateRecruitProgress(state) {
  if (!state) return;
  const current = readStorage(localStorage, progressKey, recruitProgress);
  const runKey = `${ui.room?.code ?? ui.savedRunOrigin ?? 'local'}:${state.runId}`;
  const bossMystery = state.mysteryReward && trailPosition(state.encounter).bossLevel;
  const completed = state.phase === 'victory' ? (state.daily ? DAILY_LEVELS : TRAIL.length) : state.encounter + Number(state.phase === 'reward' && !bossMystery);
  const previous = current.runs[runKey] ?? 0;
  if (completed > previous) {
    current.runs[runKey] = completed;
    for (let level = previous; level < completed; level++) {
      if ([null, 'mystery', SKIP_FIGHT_ROUTE].includes(state.path[level])) continue;
      current.wins += 1;
      if (trailPosition(level).bossLevel) current.clears += 1;
    }
    current.encounter = Math.max(current.encounter, completed >= LEVELS_PER_ACT ? 3 : Math.min(completed, 2));
    writeStorage(localStorage, progressKey, current);
  }
  recruitProgress = current;
}

function unlockRecruits(state) {
  let changed = false;
  const newSkins = new Set();
  const earnedSkins = (state?.recruitedMutations ?? []).flat();
  let creditUpdate;
  if (state?.mutationFinds?.length) {
    refreshMutationCollection();
    const saved = readStorage(localStorage, mutationCollectionKey, {});
    const seen = new Set(saved.creditedFinds ?? []);
    let credits = saved.credits ?? 0;
    const owned = new Set(variants);
    for (const { encounter, key } of state.mutationFinds) {
      if (!parseRecruitKey(key)?.mutation) continue;
      const receipt = `${state.runId}:${encounter}:${key}`;
      if (seen.has(receipt)) continue;
      seen.add(receipt);
      if (owned.has(key)) credits += 1;
      owned.add(key);
    }
    if (seen.size !== (saved.creditedFinds?.length ?? 0)) {
      creditUpdate = { credits, creditedFinds: [...seen] };
    }
  }
  if (earnedSkins.some((key) => !variants.has(key))) refreshMutationCollection();
  for (const key of earnedSkins) {
    const recruit = parseRecruitKey(key);
    if (!recruit?.mutation) continue;
    if (!collection.has(recruit.id)) {
      collection.add(recruit.id);
      changed = true;
    }
    if (variants.has(key)) continue;
    variants.add(key);
    newSkins.add(recruit.id);
    if (!skinPreferences.has(recruit.id)) skinPreferences.set(recruit.id, recruit.mutation);
    ui.recruits.push(key);
  }
  if (newSkins.size || creditUpdate) saveMutationCollection(creditUpdate);
  for (const [seat, ids] of (state?.recruited ?? []).entries()) {
    if (!ownsRecruitsFor(seat)) continue;
    for (const id of ids) {
      if (collection.has(id)) continue;
      collection.add(id);
      if (!newSkins.has(id)) ui.recruits.push(id);
      changed = true;
    }
  }
  if (changed) writeStorage(localStorage, collectionKey, [...collection]);
}

function unlockCards(state) {
  if (!state) return;
  // Earlier encounters count as wins even if an online tab skipped their snapshots.
  const defeated = state.path.slice(0, state.encounter).flatMap((id, level) =>
    routesForCampaignLevel(level, state.distinctRivalLevels?.includes(level)).find((route) => route.id === id)?.enemies.map(({ animal }) => animal) ?? []);
  defeated.push(...state.enemies.filter((enemy) => enemy.hp === 0).map(({ animal }) => animal));
  for (const id of defeated.flatMap((animal) => CARD_UNLOCKS[animal] ?? [])) {
    if (knownCards.has(id)) continue;
    knownCards.add(id);
    ui.newCards.push(id);
  }
  if (ui.newCards.length) writeStorage(localStorage, cardKey, [...knownCards]);
}

function recruitmentHint(id) {
  if (id === MUTATION_REWARD_ANIMAL) return 'Collect all 150 mutations';
  const { kind, count } = CRITTER_UNLOCKS[id];
  const animal = CRITTERS[id].animal;
  if (meetsRecruitmentRequirement(id, recruitProgress)) return `Defeat a ${animal} and recruit it`;
  if (kind === 'encounter') {
    const milestone = ['Win your first fight', 'Win your second fight', 'Clear Act I'][count - 1];
    return `${milestone}, then recruit a defeated ${animal}`;
  }
  const progress = recruitProgress[kind] ?? 0;
  return `${progress}/${count} ${kind === 'clears' ? 'boss wins' : 'fight wins'} · Then recruit a defeated ${animal}`;
}

function collectionCount() {
  return Object.keys(CRITTER_UNLOCKS).filter((id) => collection.has(id)).length;
}

function rosterCard(critter, seat, picks, enabled) {
  const selected = picks[seat] === critter.id;
  const locked = !collection.has(critter.id) && !selected;
  const subtitle = [critter.animal, critter.role, `${TYPES[critter.type].name} type`, `${critter.maxHp} HP`].filter(Boolean).join(' · ');
  const signature = CARDS[critter.signature];
  return `<button class="critter-card ${locked ? 'is-locked' : ''}" type="button" data-do="pick" data-seat="${seat}" data-id="${escape(critter.id)}" aria-pressed="${selected}" ${!enabled || locked ? 'disabled' : ''}>
    ${art(critter.id, 'critter-art', critter.name, equippedSkin(critter.id))}
    <span class="critter-info">
      <strong class="critter-name">${escape(critter.name)}</strong>
      <span class="critter-role">${escape(subtitle)}</span>
      <span class="critter-description">${energyBadge(signature.cost)} <strong>${escape(signature.name)}</strong><br>${escape(describeCard(signature, 0, { compact: true, solo: ui.mode === 'solo' || ui.room?.duel }))}</span>
      ${locked ? `<span class="critter-badge">◆ ${escape(recruitmentHint(critter.id))}</span>` : ''}
    </span>
  </button>`;
}

function roster(seat, picks, enabled, companions, setupActions, soloDeck) {
  const solo = ui.mode === 'solo';
  const creatures = Object.values(CRITTERS).filter(({ animal }) => animal);
  const filtered = creatures.filter(({ id }) => ui.filter === 'all' || collection.has(id) === (ui.filter === 'owned'));
  const cousin = Object.hasOwn(COUSINS, picks[seat] ?? '');
  const animalCard = (critter) => `<div class="familiar-option">
    ${rosterCard(critter, seat, picks, enabled)}
    ${cousin ? button(companions[seat] === critter.id ? '✓ Companion selected' : 'Choose as companion', 'pick-companion', { disabled: !enabled || !collection.has(critter.id), data: `data-seat="${seat}" data-id="${escape(critter.id)}" aria-label="Choose ${escape(critter.name)} as companion" aria-pressed="${companions[seat] === critter.id}"` }) : ''}
    ${collection.has(critter.id) ? button(favoriteFighters.has(critter.id) ? '★ Pinned' : '☆ Pin fighter', 'favorite-fighter', {
      style: 'ghost', data: `data-id="${critter.id}" aria-label="Pin ${escape(critter.name)}" aria-pressed="${favoriteFighters.has(critter.id)}"`,
    }) : ''}
    ${favoriteSkins.has(critter.id) && favoriteSkins.get(critter.id) !== equippedSkin(critter.id) &&
      variants.has(recruitKey(critter.id, favoriteSkins.get(critter.id))) ? button('Equip favorite skin', 'favorite-equip', {
        style: 'ghost', data: `data-id="${critter.id}" aria-label="Equip favorite skin for ${escape(critter.name)}"`,
      }) : ''}
  </div>`;
  const owned = creatures.filter(({ id }) => collection.has(id));
  const pinned = owned.filter(({ id }) => favoriteFighters.has(id));
  return `
      ${solo ? '' : `<div class="section-heading"><h2>${playerName(seat)}</h2><span class="muted">${enabled ? 'Choose a character' : picks[seat] ? 'Character chosen' : 'Waiting to choose'}</span></div>`}
      ${pinned.length ? `<h3>Favorites</h3><div class="critter-grid">${pinned.map(animalCard).join('')}</div>` : ''}
      <details class="type-key" data-view-state="type-key"><summary>Type strengths</summary><p>Ember beats Grove · Grove beats Tide · Tide beats Stone · Stone beats Ember</p></details>
      <div class="turn-actions setup-actions">
        <h3>The four cousins</h3>
        ${setupActions}
      </div>
      ${soloDeck ?? ''}
      <div class="critter-grid cousin-roster">
        ${Object.values(COUSINS).map((critter) => rosterCard(critter, seat, picks, enabled)).join('')}
      </div>
      ${cousin ? `<section class="companion-picker" aria-label="Animal companion">
        <div class="section-heading"><h2>Choose ${escape(CRITTERS[picks[seat]].name)}’s animal</h2><span class="muted">Companion</span></div>
        <p>Choose a companion. Its move is free once per round.</p>
        <label class="field">Animal companion<select data-companion-seat="${seat}" ${!enabled ? 'disabled' : ''}><option value="" disabled ${companions[seat] ? '' : 'selected'}>Choose an animal</option>
          ${Object.values(CRITTERS).filter((animal) => animal.animal && (collection.has(animal.id) || companions[seat] === animal.id)).map((animal) => `<option value="${animal.id}" ${companions[seat] === animal.id ? 'selected' : ''}>${escape(animal.name)} · ${escape(TYPES[animal.type].name)} · ${escape(COMPANION_ABILITIES[animal.id].name)}</option>`).join('')}
        </select></label>
        ${companions[seat] ? `<div class="companion-preview">${art(companions[seat], 'companion-art', companions[seat], equippedSkin(companions[seat]))}<span><strong>${escape(CRITTERS[companions[seat]].name)} · ${escape(COMPANION_ABILITIES[companions[seat]].name)}</strong><br>${escape(TYPES[CRITTERS[companions[seat]].type].name)} type · free once per round<br>${escape(getCompanionDescription(companions[seat], 0, { solo }))}</span></div>` : ''}
      </section>` : ''}
      <h3>Recruited familiars</h3>
      <div class="critter-grid">${owned.filter(({ id }) => !favoriteFighters.has(id)).map(animalCard).join('') || '<p>All recruited familiars are pinned above.</p>'}</div>
      <details class="creature-library" data-view-state="creature-library" ${ui.showCreatures ? 'open' : ''}><summary>Creature collection · ${collectionCount()} / ${Object.keys(CRITTER_UNLOCKS).length} recruited</summary>
      <div class="roster-filters" aria-label="Filter creatures">
        ${[['all', 'All creatures'], ['owned', 'Recruited'], ['locked', 'Unrecruited']].map(([id, label]) =>
          button(label, 'filter', { data: `data-id="${id}" aria-pressed="${ui.filter === id}"` })).join('')}
      </div>
      <div class="critter-grid" aria-label="Creature collection">
        ${filtered.map(animalCard).join('') || '<p class="muted">No creatures in this view.</p>'}
      </div>
      </details>`;
}

function deckBuilder(seat, critterId, room) {
  if (!critterId) return '';
  const critter = CRITTERS[critterId];
  const signature = CARDS[critter.signature];
  const cards = room ? room.dealtDeck ?? room.deck ?? [] : startingLibraryFor(critterId);
  const formatCard = (card, compact = false) => escape(describeCard(card, 0, { solo: ui.mode === 'solo' || room?.duel, compact }));
  return `<section class="deck-builder" aria-labelledby="deck-title">
    <div class="section-heading"><h2 id="deck-title">${escape(critter.name)}’s starting deck</h2><span class="muted">${cards.length + (critter.signatureCopies ?? 2)} cards</span></div>
    <p class="deck-signature" tabindex="0" data-card-help="${formatCard(signature)}">${energyBadge(signature.cost)} <strong>${escape(signature.name)} × ${critter.signatureCopies ?? 2}</strong> · ${formatCard(signature, true)}</p>
    <div class="deck-slots">${cards.map((id) => {
      const card = CARDS[id];
      return `<article class="battle-deck-card" tabindex="0" data-starting-card="${escape(id)}" data-card-help="${formatCard(card)}">${energyBadge(card.cost)}<strong>${escape(card.name)}</strong><p>${formatCard(card, true)}</p></article>`;
    }).join('')}</div>
    <details class="deck-library" data-view-state="deck-library" ${ui.showLibrary ? 'open' : ''}><summary>Card library · ${knownCards.size} of ${cardLibrary.length} unlocked</summary>
      <ul>${cardLibrary.map((id) => {
        const rival = ENCOUNTERS.flatMap((entry) => entry.enemies).find(({ animal }) => CARD_UNLOCKS[animal]?.includes(id));
        return `<li>${energyBadge(CARDS[id].cost)} <strong>${escape(CARDS[id].name)}</strong> · ${knownCards.has(id) ? formatCard(CARDS[id]) : `Defeat ${escape(rival?.name)} to unlock.`}${CAMPAIGN_DRAFT_CARDS.includes(id) ? ' · Campaign draft' : ''}</li>`;
      }).join('')}</ul>
    </details>
    ${room && !room.deck ? `<div class="turn-actions">${button('Confirm deck', 'ready', { style: 'primary', disabled: ui.pending || (Object.hasOwn(COUSINS, critterId) && !room.companions[seat]) })}</div>` : ''}
  </section>`;
}

function soloGoalsPanel() {
  return `<details class="solo-goals" data-view-state="solo-goals">
    <summary>Solo trail goals · Best: ${campaignBestLevel(soloProgress)}/${CAMPAIGN_LEVELS} levels</summary>
    <ul>${soloGoals(soloProgress, true).map(({ label, complete }) =>
      `<li><strong>${complete ? 'Complete' : 'Open'}</strong> · ${escape(label)}</li>`).join('')}</ul>
  </details>`;
}

function savedRunLabel(state) {
  const fighters = (state.practiceBot ? state.players.slice(0, 1) : state.players)
    .map(({ critterId }) => CRITTERS[critterId].name).join(' & ');
  const { actIndex, level } = campaignPosition(state.encounter, state.shortCampaign);
  return [fighters, state.practiceBot ? 'Practice duel' : `Act ${actIndex + 1} · Level ${level}`,
    state.phase === 'combat' ? `Round ${state.round}` : ''].filter(Boolean).join(' · ');
}

function titleMenu() {
  const { saved, corrupt } = savedRunStatus(localStorage);
  const legacy = godotSoloSaveStatus(localStorage);
  const continueAction = saved && legacy.saved ? 'title:saves' : saved ? 'continue' : legacy.saved ? 'continue-autosave' : null;
  const choice = (id, label, description = '') => ({ id, label, description });
  const back = choice('title:title', 'Back');
  const pages = {
    title: { title: 'The Hollow Trail', options: [
      choice('title:play', 'Play Game'), ...(continueAction ? [choice(continueAction, 'Continue')] : []), choice('title:menu', 'Menu'),
    ] },
    play: { title: 'Play Game', options: [choice('solo', 'Single Player'), choice('title:coop', 'Co-op'),
      ...(godotMode ? [choice('title:duel', '1v1'), choice('title:challenge', 'Challenge')] : []), back] },
    coop: { title: 'Co-op', options: [choice('local', 'Share a screen'), choice('online', 'Play with a room code'), choice('public-match', 'Find a public co-op match'), choice('title:play', 'Back')] },
    duel: { title: '1v1', options: [choice('create-duel', 'Invite a friend'), choice('public-duel', 'Find a 1v1 opponent'), choice('title:play', 'Back')] },
    menu: { title: 'Menu', options: [choice('rules', 'How to play'), choice('combat-lesson', 'Combat practice'),
      choice('mutation-index', 'Mutation index'), choice('whats-new', 'What’s new'), choice('friends', 'Friends'),
      choice('title-settings', 'Settings and credits'),
      ...(corrupt ? [choice('clear-save', 'Clear unreadable save')] : []),
      ...(legacy.corrupt ? [choice('clear-autosave', 'Clear unreadable legacy save')] : []),
      ...(saved ? [choice('discard-manual-save', 'Discard saved game')] : []), back] },
    saves: { title: 'Choose a save to keep', subtitle: 'This browser has two older saves. Choose which one Continue should use.',
      options: [...(saved ? [choice('continue', savedRunLabel(saved.state), 'Manual save')] : []),
        ...(legacy.saved ? [choice('continue-autosave', savedRunLabel(legacy.saved.state), 'Godot autosave')] : []), back] },
  };
  if (titlePage === 'challenge' || titlePage === 'challenge-deck') {
    const date = new Date().toISOString().slice(0, 10);
    const { critterId, hp, deck } = createDailyRun(date).players[0];
    if (titlePage === 'challenge-deck') {
      const counts = new Map();
      for (const id of deck) counts.set(id, (counts.get(id) ?? 0) + 1);
      return { title: `${CRITTERS[critterId].name}’s starting deck`,
        subtitle: [...counts].map(([id, count]) => `${count} × ${CARDS[id].name}`).join('\n'),
        options: [choice('title:challenge', 'Back to challenge')] };
    }
    const existing = readStorage(localStorage, dailyKey, null);
    const today = existing?.daily === date;
    const label = !today ? 'Start challenge' : ['victory', 'defeat'].includes(existing.phase) ? 'View today’s result' : 'Resume challenge';
    return { title: 'Daily Challenge', subtitle: `${CRITTERS[critterId].name} starts with ${hp} HP and a fixed deck. Win ${DAILY_LEVELS} fights in a row. You can draft after fights, with no camp or merchant visits. Everyone faces the same rivals for the UTC day. There’s no final boss.`,
      options: [choice('daily', label), choice('title:challenge-deck', 'Starting deck'), choice('daily-board', 'Leaderboard'), choice('title:play', 'Back')] };
  }
  return pages[titlePage] ?? pages.title;
}

function writeCheckpoint(checkpoint) {
  return writeStorage(localStorage, saveKey, checkpoint) && writeStorage(localStorage, godotSoloSaveKey, null);
}

function confirmSaveReplacement(state) {
  const { saved } = savedRunStatus(localStorage);
  const legacy = godotSoloSaveStatus(localStorage).saved;
  const other = [saved, legacy].find((entry) => entry && entry.state.runId !== state.runId);
  return !other || confirm(`Replace the saved game for ${savedRunLabel(other.state)} with ${savedRunLabel(state)}?`);
}

function showNativeAction(action) {
  const control = document.createElement('button');
  control.hidden = true;
  control.dataset.do = action;
  game.append(control);
  control.click();
  control.remove();
}

function lobby() {
  const room = ui.room;
  if (!room && ui.inviteActive) {
    const details = ui.inviteDetails;
    const title = details ? details.duel ? 'Join 1v1' : 'Join co-op' : 'Room invite';
    return `<section class="lobby-panel invite-panel">
      <h1>${title}</h1>
      <p>Room <strong class="room-code">${escape(invite)}</strong></p>
      ${!details ? '<p role="status">Checking the room…</p>' : details.error || details.full
        ? `<p role="status">${escape(details.error ?? 'This room is full. Ask your friend for a new invite.')}</p>${details.retry ? button('Check again', 'check-invite') : ''}`
        : `<p>Join your friend, then choose a fighter.</p>${button(title, 'join-invite', { style: 'primary', disabled: ui.pending })}`}
      ${button('Use another room code', 'manual-room')}
    </section>`;
  }
  if (room?.waitingForHost) return `<section class="lobby-panel">
    <h1>Opponent found</h1><p>Your opponent is playing a bot. They can accept now or finish their duel first.</p>
    ${button('Leave queue', 'leave-bot-wait', { disabled: ui.pending })}
  </section>`;
  const { saved } = !room ? savedRunStatus(localStorage) : {};
  const showingSetup = ui.showSetup || room;
  if (!showingSetup) {
    const menu = titleMenu();
    return titleScreen({ savedGame: '', modes: `<h2>${escape(menu.title)}</h2>
      ${menu.subtitle ? `<p>${escape(menu.subtitle)}</p>` : ''}
      <div class="mode-picker">${menu.options.map(({ id, label }) => button(escape(label), id)).join('')}</div>` }) + soloGoalsPanel();
  }
  const picks = room ? room.picks : ui.picks;
  const seat = room?.seat ?? ui.pickSeat;
  const companions = room?.companions ?? ui.companions;
  const companionNeeded = (index) => Object.hasOwn(COUSINS, picks[index] ?? '') && !companions[index];
  const solo = ui.mode === 'solo';
  const startingDeck = deckBuilder(seat, picks[seat], room);
  const soloDeck = solo && startingDeck
    ? `<details class="solo-deck-preview" data-view-state="starting-deck"><summary>Review starting deck</summary>${startingDeck}</details>` : '';
  const setupActions = `
    ${solo && companionNeeded(0) ? '<span class="muted">Choose a companion below</span>' : ''}
    ${!room || room.seat === 0 ? button(room?.duel ? 'Start duel' : 'Begin the trail', 'start', { style: 'primary', disabled: ui.pending || !(ui.mode === 'solo' ? picks[0] : picks.every(Boolean)) || (ui.mode === 'solo' ? companionNeeded(0) : picks.some((_, index) => companionNeeded(index))) || (room && !room.ready.every(Boolean)) }) : ''}
    ${!room && ui.mode !== 'solo' && !picks[1 - seat] ? button(`Choose for ${playerName(1 - seat)}`, 'seat', { data: `data-seat="${1 - seat}"` }) : ''}
    ${room ? `<span class="muted">${room.ready.filter(Boolean).length} of 2 decks confirmed</span>` : ''}`;
  return `
    <div class="lobby-panel setup-screen">
      <h1>${ui.mode === 'online' && !room ? 'Multiplayer' : 'Choose your character'}</h1>
      ${!room ? button('Back to main menu', 'home') : ''}
      ${saved && ui.mode !== 'online' ? `<div class="turn-actions">${button(`Continue saved game · ${escape(savedRunLabel(saved.state))}`, 'continue')}</div>` : ''}
      ${ui.mode === 'solo' ? soloGoalsPanel() : ''}
      ${ui.mode === 'online' && !room ? `
        <div class="form-row">
          ${button('Create room', 'create', { style: 'primary', disabled: ui.pending })}
          <form class="form-row" id="join-form">
            <label class="field">Room code<input name="code" required autocomplete="off" value="${escape(ui.joinCode)}" maxlength="8"></label>
            <button type="submit" class="button button-secondary" ${ui.pending ? 'disabled' : ''}>Join room</button>
          </form>
        </div>
        ${roomRecoveryForm()}` : ''}
      ${room ? `
        <div class="form-row">
          <span>${room.duel ? '1v1 room' : 'Room'} <strong class="room-code">${escape(room.code)}</strong></span>
          ${room.bot || (room.duel && room.publicMatch) ? '' : button('Share invite', 'invite')}
          ${waitingForPublicMatch(room) ? button('Play with a bot', 'add-bot', { disabled: ui.pending }) : ''}
          ${waitingForPublicMatch(room) ? button('Leave queue', 'leave-queue', { disabled: ui.pending }) : ''}
          <span class="muted">${room.bot ? `Bot ${room.duel ? 'opponent' : 'teammate'} · ${escape(CRITTERS[room.picks[1]].name)}` : `${room.publicMatch ? 'Public match · ' : ''}${room.joined[1] ? 'Both players joined' : 'Waiting for Player 2'}`} · You are ${playerName(room.seat)}</span>
        </div>${recoveryControls(room)}` : ''}
      ${room?.duel ? `<p>${room.publicMatch ? (room.joined[1] ? 'Opponent found. Choose your fighter.' : 'Waiting for another player in the 1v1 queue.') : 'Share the invite with a friend, then each choose a fighter.'} The fighter who goes second gets 10 Block before the opening turn.</p>` : ''}
      ${room?.duel && !room.publicMatch ? `<div class="turn-actions" aria-label="Duel rules">
        ${room.seat === 0 && !room.seriesScore?.some(Boolean) ? `
          ${button(room.bestOfThree ? 'Best of 3' : 'Single duel', 'duel-format', { disabled: ui.pending })}
          ${button(room.balanced ? 'Balanced' : 'Full power', 'duel-balance', { disabled: ui.pending })}
        ` : `<span>${room.bestOfThree ? 'Best of 3' : 'Single duel'} · ${room.balanced ? 'Balanced' : 'Full power'}</span>`}
        ${room.balanced ? '<span class="muted">40 HP per fighter with caps on powerful card effects.</span>' : ''}
      </div>` : ''}
      ${ui.mode !== 'online' || room ? `
        ${room || ui.mode === 'solo' ? '' : `<div class="seat-picker" aria-label="Choose whose character to edit">${[0, 1].map((seat) => button(
          `${playerName(seat)} · ${escape(CRITTERS[picks[seat]]?.name ?? 'Choose character')}`, 'seat', { data: `data-seat="${seat}" aria-pressed="${ui.pickSeat === seat}"` }
        )).join('')}</div>`}
        <section aria-label="${playerName(seat)} character selection">
          ${roster(seat, picks, !ui.pending, companions, setupActions, soloDeck)}
          ${solo ? '' : startingDeck}
        </section>
      ` : ''}
    </div>`;
}

async function checkInvite() {
  try {
    ui.inviteDetails = await roomInvite(invite);
  } catch (error) {
    ui.inviteDetails = isTerminalRoomError(error)
      ? { error: 'This invite expired or is no longer available. Ask your friend for a new link.' }
      : { error: 'Could not check this invite. Try again.', retry: true };
  }
  if (ui.inviteActive && !ui.room) render();
}

function trailMap(state) {
  const canLead = !ui.pending && (!ui.room || ui.room.seat === 0);
  const { actIndex, act } = trailPosition(state.encounter);
  const levels = state.daily ? Array.from({ length: DAILY_LEVELS }, (_, index) => index) : campaignActEncounters(actIndex, state.shortCampaign);
  const area = areaScenes[actIndex];
  const currentIndex = levels.indexOf(state.encounter);
  return `<section class="area-overview" aria-labelledby="area-title">
      <img class="area-art" src="assets/${area.image}" alt="${escape(area.alt)}" width="1536" height="1024" fetchpriority="high">
      <div class="area-copy">
        <p class="eyebrow">${state.daily ? `${state.dailyPractice ? 'Daily practice' : 'Daily challenge'} · ${escape(state.daily)} UTC` : `Act ${actIndex + 1} · Choose your route`}</p>
        <h1 id="area-title" tabindex="-1">${escape(act.name)}</h1>
        <p>${escape(area.description)}</p>
        <p class="area-boss">${state.daily ? `Fight ${currentIndex + 1} of ${DAILY_LEVELS}` : `Level ${levels.length} · ${escape(act.boss)}`}</p>
      </div>
      ${purse(state)}
    </section>
    ${state.dailyPractice ? `<p>Practice · ${dailyLevelsCleared(state)} / ${DAILY_LEVELS} levels cleared</p>` : state.daily ? dailyPersonalBest(state) : ''}
    ${progress(state)}
    ${recruitment()}
    <section class="trail-xp" aria-label="Level progress">
      <div class="trail-xp-meters">${state.players.map((_, seat) => levelMeter(state, seat, { showName: state.players.length > 1 })).join('')}</div>
      <p>${regularLevelProgress(state)}</p>
    </section>
    ${ui.room?.seat === 1 ? '<p class="muted trail-wait">Player 1 chooses the next stop.</p>' : ''}
    <ol class="trail-ladder current-route" aria-label="Current route" start="${currentIndex + 1}">${renderLevel(routesForCampaignLevel(state.encounter, state.shortCampaign), currentIndex)}</ol>
    <details class="campaign-map" data-view-state="campaign-map"><summary>Act map</summary><ol class="act-levels">${levels.map((level, index) => {
      const route = TRAIL[level].find(({ id }) => id === state.path[level]);
      const routeName = state.path[level] === SKIP_FIGHT_ROUTE ? 'Passed without fighting' : route?.name;
      return `<li ${level === state.encounter ? 'aria-current="step"' : ''}><strong>${index + 1}</strong> <span>${routeName ? escape(routeName) : level === state.encounter ? 'Current level' : index === levels.length - 1 ? escape(act.boss) : 'Ahead'}</span></li>`;
    }).join('')}</ol></details>`;

  function renderLevel(routes, index) {
    const level = levels[index];
    const bossLevel = index === levels.length - 1;
    const merchant = !state.daily && MERCHANTS[level];
    const visited = state.visitedShops.includes(level);
    const camp = !state.daily && CAMPS.includes(level);
    const campVisited = (state.visitedCamps ?? []).includes(level);
    return `<li class="trail-rung is-current" aria-current="step">
      <h2><span>${bossLevel ? '♛' : '✦'}</span> Level ${index + 1}${bossLevel ? ` · ${escape(act.boss)}` : ''}</h2>
      ${canSkipFight(state) ? `<div class="turn-actions">${skipFightButton(canLead)}</div>` : ''}
      <div class="route-options">
        ${routes.filter(({ id }) => state.daily ? id === 'steady' :
          id !== 'mystery-ambush' && (id !== 'mystery' || hasMysteryRoute(level))).map((route) => {
          if (route.id === 'mystery') {
            return `<div class="route-choice route-choice-mystery">
              <button type="button" class="route-option route-mystery" data-do="route" data-id="mystery" ${canLead ? '' : 'disabled'}>
                <span class="route-tag">Option 3</span>
                <strong>? Mystery</strong>
                <span class="route-prize">50% reward · 50% hard fight</span>
                <span>${bossLevel ? 'A reward comes before the standard boss fight.' : 'A reward skips this level’s fight.'}</span>
              </button>
            </div>`;
          }
          const totalGold = route.goldPerEnemy * route.enemies.length;
          const rivals = `<span class="route-rivals">${route.enemies.map((enemy) => `
            <span class="route-rival">${art(enemy.animal, 'route-rival-art')}<span><b>${escape(enemy.name)}</b><br>${rivalHealth(enemy, route, state.players.length)} HP${enemy.openingBlock ? ` · ${enemy.openingBlock} Block` : ''}</span></span>`).join('')}</span>`;
          const elite = isEliteRoute(route);
          const featured = route.trialReward ? CARDS[route.trialReward] : null;
          const routeName = route.name.replace(/^(?:Level \d+|Final boss) · /, '');
          const kind = featured ? 'Trial' : elite ? 'Elite' : 'Normal';
          const reward = featured ? 'Featured card' : elite ? 'Level up + perk' : 'Card draft';
          const opening = elite ? route.enemies.map((enemy, index) =>
            `${enemy.name}: ${intentLabel(getEnemyIntent({ ...state, enemies: [] }, route, index, 1), enemy, state, true)}.`).join(' ') : '';
          const recruits = routeRecruits(state, route, collection, recruitProgress);
          const rules = [
            ...recruits.map(({ name, ability, description, requirement }) =>
              `${name} · ${ability}. ${description}${requirement ? ' ' + requirement + '.' : ''}`),
            route.subtitle,
            opening,
            featured ? `Each player can draft ${featured.name}. ${featured.description}` :
              elite ? 'Each player gains one level and 3 max HP, chooses a perk, and can draft or skip a card.' :
                'Each player can draft one card or skip.',
            route.hardReward ? `Extra run-long perk: ${hardPerkOptions(state.players.length).map((perk) => perk.name).join(', ')}.` : '',
            !state.daily && bossLevel && level < TRAIL.length - 1 ? 'Choose an act boss perk and recover to full health before the next act.' : '',
          ].filter(Boolean).join(' ');
          const helpId = `route-rules-${route.id}`;
          const routeClass = featured ? 'route-trial' : elite ? 'route-hard' : 'route-standard';
          return `<div class="route-choice ${featured ? 'route-choice-trial' : ''}">
            <button type="button" class="route-option ${routeClass}" data-do="route" data-id="${route.id}" ${canLead ? '' : 'disabled'}>
              <span class="route-tag">${kind} · ${totalGold} gold</span>
              <strong>${escape(routeName)}</strong>
              <span class="route-prize">${reward}${featured ? ' · ' + escape(featured.name) : ''}</span>
              ${rivals}
              ${recruits.length ? `<span class="route-prize">${recruits.map(({ name, ability, requirement }) => escape(
                `${requirement ? 'Locked' : 'Recruit'} · ${name} · ${ability}`)).join('<br>')}</span>` : ''}
              ${canLead ? '<span class="route-fight-label">Start fight →</span>' : ''}
            </button>
            <button type="button" class="button route-rules" data-rule aria-label="Details for ${escape(route.name)}" aria-describedby="${helpId}">Details</button>
            <span id="${helpId}" hidden>${escape(rules)}</span>
          </div>`;
        }).join('')}
      </div>
      ${merchant ? `<div class="merchant-detour">${!visited ? `<button type="button" class="route-option route-merchant" data-do="route" data-id="merchant" ${canLead ? '' : 'disabled'}>
          <span class="route-tag">Merchant · optional stop</span><strong>${escape(merchant.name)}</strong><span>Buy cards from ${escape(merchant.keeper)}, then pick a fight on this level.</span>
        </button>` : `<div class="route-option route-merchant ${visited ? 'is-cleared' : 'is-future'}"><span class="route-tag">Merchant${visited ? ' · visited' : ' · optional stop'}</span><strong>${escape(merchant.name)}</strong><span>Returns to the same level.</span></div>`}</div>` : ''}
      ${camp ? `<div class="merchant-detour">${!campVisited ? `<button type="button" class="route-option route-camp" data-do="route" data-id="camp" ${canLead ? '' : 'disabled'}><span class="route-tag">Camp · optional stop</span><strong>Campfire</strong><span>Heal ${CAMP_HEAL_PERCENT}% of max HP, upgrade a card, or remove a card.</span></button>` : `<div class="route-option route-camp ${campVisited ? 'is-cleared' : 'is-future'}"><span class="route-tag">Camp${campVisited ? ' · visited' : ' · optional stop'}</span><strong>Campfire</strong><span>Heal or tune your deck, then return to this level.</span></div>`}</div>` : ''}
    </li>`;
  }
}

function campScreen(state) {
  const outcomes = { heal: 'Rested', upgrade: 'Card upgraded', remove: 'Card removed' };
  return `<section class="battle-head"><div><p class="eyebrow">${trailLocation(state.encounter, state.shortCampaign)} · Camp</p><h1>Rest by the fire</h1></div>${purse(state)}</section>
    <div class="reward-panel camp-panel"><p>Each familiar chooses one. Your choice lasts for this run.</p>
      ${state.players.map((player, seat) => {
        const enabled = !ui.pending && !state.campChoices[seat] && (!ui.room || ui.room.seat === seat);
        const recovered = Math.min(player.maxHp - player.hp, Math.ceil(player.maxHp * CAMP_HEAL_PERCENT / 100));
        const hasCampChoice = player.deck.some((id, index) => CARDS[id + '+'] ||
          (state.gold >= CARD_REMOVAL_PRICE && canRemoveRunCard(player.deck, index)));
        const critter = CRITTERS[player.critterId];
        return `<section><div class="section-heading"><h2>${escape(critter.name)} · ${playerName(seat)}</h2><span class="muted">${player.hp} / ${player.maxHp} HP</span></div>
          ${state.campChoices[seat] ? `<p class="collection-status">${outcomes[state.campChoices[seat]]} · waiting for the pack.</p>` : `
            <p>Heal ${recovered} HP, upgrade a card, or remove a card for ${CARD_REMOVAL_PRICE} gold. Keep at least ${MIN_RUN_DECK_SIZE} cards and one attack.</p>
            ${button(recovered ? `Heal ${recovered} HP` : hasCampChoice ? 'Already at full HP' : 'Leave camp', 'camp-heal', { style: 'primary', disabled: !enabled || (!recovered && hasCampChoice), data: `data-seat="${seat}"` })}
            <div class="camp-cards">${player.deck.map((id, index) => {
              const card = CARDS[id];
              const improved = CARDS[`${id}+`];
              const controls = `data-seat="${seat}" data-index="${index}"`;
              return `<article class="camp-card">
                <strong>${escape(card.name)}</strong>
                <span>${escape(getCardDescription(state, seat, id))}</span>
                ${improved ? `<span class="camp-improvement">Upgrade · ${escape(getCardDescription(state, seat, improved.id))}</span>` : '<span class="muted">Already upgraded</span>'}
                <div class="camp-card-actions">
                  ${button('Upgrade', 'camp-upgrade', { disabled: !enabled || !improved, data: `${controls} aria-label="Upgrade ${escape(card.name)}"` })}
                  ${button(`Remove · ${CARD_REMOVAL_PRICE} gold`, 'camp-remove', { disabled: !enabled || state.gold < CARD_REMOVAL_PRICE || !canRemoveRunCard(player.deck, index), data: `${controls} aria-label="Remove ${escape(card.name)} for ${CARD_REMOVAL_PRICE} gold"` })}
                </div>
              </article>`;
            }).join('')}</div>`}
        </section>`;
      }).join('')}
    </div>`;
}

function skipFightButton(canLead) {
  return button('Continue without fighting', 'route', { disabled: !canLead, data: `data-id="${SKIP_FIGHT_ROUTE}"` });
}

function merchantShop(state) {
  const merchant = MERCHANTS[state.encounter];
  const canLead = !ui.pending && (!ui.room || ui.room.seat === 0);
  const buyers = state.players.filter(({ id }) => !ui.room || ui.room.seat === id);
  return `<section class="battle-head"><div><p class="eyebrow">${trailLocation(state.encounter, state.shortCampaign)} · Merchant</p><h1>${escape(merchant.name)}</h1></div>${purse(state)}</section>
    <section class="lobby-panel shop-panel" aria-label="Cards for sale">
      <div class="shopkeeper">
        <button type="button" class="shopkeeper-portrait" data-do="shop-talk" aria-haspopup="dialog">
          <img src="/assets/charlotte.webp" alt="" width="384" height="384">
          <span>Talk to Charlotte</span>
        </button>
        <div><h2>${escape(merchant.keeper)} <small>Shopkeeper</small></h2><p>“Welcome, travelers. Take a look before you head back into the woods.”</p></div>
      </div>
      <p class="muted">Spend from the shared wallet. Drop a card on its Buy button or click the button to add it to that familiar’s deck.</p>
      ${button(showShopUpgrades ? 'Show base cards' : 'Preview upgraded cards', 'shop-upgrades', { data: `aria-pressed="${showShopUpgrades}"` })}
      <div class="shop-stock">${merchant.stock.map(({ id, price }) => {
        const card = (showShopUpgrades && CARDS[id + '+']) || CARDS[id];
        const sold = state.soldCards.includes(id);
        const options = { solo: state.players.length === 1 };
        return `<article class="shop-item">
          <div class="shop-card-face" tabindex="0" data-card-help="${escape(describeCard(card, 0, options))}"
            ${sold || ui.pending || state.gold < price ? '' : `data-shop-drag="${escape(id)}"`}>
            <p class="route-tag">${energyBadge(card.cost)} ${escape(card.type)}</p>
            <h2>${escape(card.name)}</h2><p>${escape(describeCard(card, 0, { ...options, compact: true }))}</p>
          </div>
          <strong class="shop-price">${sold ? 'Sold' : `${price} gold`}</strong>
          ${sold ? '' : `<div class="shop-buy">${state.players.filter(({ id: seat }) => !ui.room || ui.room.seat === seat).map((player) =>
            button(`Buy for ${escape(CRITTERS[player.critterId].name)}${ui.room ? '' : ` (P${player.id + 1})`}`, 'buy', {
              disabled: ui.pending || state.gold < price,
              data: `data-seat="${player.id}" data-id="${id}" aria-label="Buy ${escape(card.name)} for Player ${player.id + 1} for ${price} gold"`,
            })).join('')}</div>`}
        </article>`;
      }).join('')}</div>
      <details class="shop-potions" data-view-state="shop-potions" open>
        <summary>Potions</summary>
        <p class="muted">Use once in battle for no energy. Carry up to ${POTION_LIMIT} per player.</p>
        <div class="shop-stock">${Object.entries(POTIONS).map(([id, potion]) => {
          const price = potionPrice(state.encounter, id);
          const sold = state.soldPotions?.includes(id);
          return `<article class="shop-item"><h3>${escape(potion.name)}</h3><p>${escape(potion.description)}</p>
            <strong class="shop-price">${sold ? 'Sold' : `${price} gold`}</strong>
            ${sold ? '' : buyers.map((player) => {
              const full = (player.potions?.length ?? 0) >= POTION_LIMIT;
              return button(full ? `${escape(CRITTERS[player.critterId].name)}’s pouch is full` : `Buy for ${escape(CRITTERS[player.critterId].name)}`, 'buy-potion', {
                disabled: ui.pending || full || state.gold < price,
                data: `data-seat="${player.id}" data-id="${id}" aria-label="Buy ${escape(potion.name)} for ${escape(CRITTERS[player.critterId].name)} for ${price} gold"`,
              });
            }).join('')}</article>`;
        }).join('')}</div>
      </details>
      <h2>Remove a card · ${CARD_REMOVAL_PRICE} gold</h2>
      <p class="muted">Remove a card from your deck for this run. Keep at least ${MIN_RUN_DECK_SIZE} cards and one attack.</p>
      ${state.players.filter(({ id: seat }) => !ui.room || ui.room.seat === seat).map((player) => `<section><h3>${escape(CRITTERS[player.critterId].name)} · ${playerName(player.id)}</h3><div class="camp-cards">${player.deck.map((id, index) => `<article class="camp-card"><strong>${escape(CARDS[id].name)}</strong><span>${escape(getCardDescription(state, player.id, id))}</span>${button(`Remove · ${CARD_REMOVAL_PRICE} gold`, 'shop-remove', { disabled: ui.pending || state.gold < CARD_REMOVAL_PRICE || !canRemoveRunCard(player.deck, index), data: `data-seat="${player.id}" data-index="${index}" aria-label="Remove ${escape(CARDS[id].name)} for ${CARD_REMOVAL_PRICE} gold"` })}</article>`).join('')}</div></section>`).join('')}
      ${state.log.length ? `<p class="status-line" role="status">${escape(state.log[0])}</p>` : ''}
      <div class="turn-actions">${button('Return to the trail', 'leave-shop', { style: 'primary', disabled: !canLead })}${canSkipFight(state) ? skipFightButton(canLead) : ''}${ui.room?.seat === 1 ? '<span class="muted">Player 1 leads the pack back to the trail.</span>' : ''}</div>
    </section>`;
}

function recruitName(key) {
  const { id, mutation } = parseRecruitKey(key) ?? {};
  return id ? [MUTATIONS[mutation]?.name, CRITTERS[id].name].filter(Boolean).join(' ') : '';
}

function mutationLocations(id) {
  const locations = [];
  for (const [encounter, routes] of TRAIL.entries()) {
    const route = routes.find(({ id: routeId, enemies }) =>
      routeId !== 'mystery-ambush' && enemies.some((enemy) => enemy.animal === id));
    if (!route) continue;
    const routeName = route.name.replace(/^(?:Level \d+|Final boss) · /, '');
    locations.push(`${trailLocation(encounter)} · ${routeName}`);
    if (locations.length === 2) break;
  }
  return locations;
}

function renderMutationIndex() {
  refreshMutationCollection();
  unlockMutationReward();
  equipRarest.disabled = variants.size === 0;
  const animals = mutationAnimals;
  const kinds = Object.keys(MUTATIONS);
  const credits = readStorage(localStorage, mutationCollectionKey, {}).credits ?? 0;
  const missingKeys = animals.flatMap((id) => kinds.map((kind) => recruitKey(id, kind))).filter((key) => !variants.has(key));
  const selected = mutationExchange.elements.mutation.value;
  mutationExchange.elements.mutation.innerHTML = missingKeys.map((key) =>
    `<option value="${key}">${escape(recruitName(key))}</option>`).join('');
  if (missingKeys.includes(selected)) mutationExchange.elements.mutation.value = selected;
  mutationExchange.querySelector('button').disabled = credits < duplicatePrice || !missingKeys.length;
  mutationExchange.elements.mutation.disabled = !missingKeys.length;
  document.querySelector('#mutation-credits').textContent = `${credits} duplicate mutation credits`;
  const odds = Object.values(MUTATIONS).map(({ name, odds }) => `${name} 1 in ${odds}`).join(', ');
  mutationIndexSummary.textContent = `${variants.size} / ${animals.length * kinds.length} mutations collected. Recruit a mutated rival to unlock its skin for everyone in co-op. Odds per rival are ${odds}. ${collection.has(MUTATION_REWARD_ANIMAL) ? 'Eclipse the dragon is unlocked.' : 'Collect every mutation to unlock Eclipse the dragon.'}`;
  mutationIndexAnimals.innerHTML = animals.map((id) => {
    const { name, animal } = CRITTERS[id];
    const owned = kinds.filter((kind) => variants.has(recruitKey(id, kind)));
    const missing = owned.length < kinds.length;
    if (mutationMissingOnly.checked && !missing) return '';
    const locations = missing ? mutationLocations(id) : [];
    const skin = equippedSkin(id);
    return `<article class="mutation-entry">
      ${art(id, 'mutation-portrait', name, skin)}
      <div><h3>${escape(name)} <small>${escape(animal)}</small></h3>
        <div class="mutation-chips">${kinds.map((kind) => {
          const unlocked = owned.includes(kind);
          const { name: label, odds } = MUTATIONS[kind];
          return `<span class="mutation-chip" data-mutation="${kind}" data-collected="${unlocked}" title="1 in ${odds} per rival" aria-label="${label}, ${unlocked ? 'collected' : 'missing'}, 1 in ${odds} per rival">${label}${unlocked ? ' ✓' : ''}</span>`;
        }).join('')}</div>
        ${locations.length ? `<p class="mutation-location">Look for them at ${locations.map(escape).join(' or ')}.</p>` : ''}
        ${owned.length ? `<label class="mutation-skin-label">Skin <select data-skin-animal="${id}" aria-label="Skin for ${escape(name)}">
          <option value="standard">Standard</option>${owned.map((kind) => `<option value="${kind}" ${skin === kind ? 'selected' : ''}>${MUTATIONS[kind].name}</option>`).join('')}
        </select></label>
        <label class="mutation-skin-label">Favorite skin <select data-favorite-skin="${id}" aria-label="Favorite skin for ${escape(name)}">
          <option value="">None</option>${owned.map((kind) => `<option value="${kind}" ${favoriteSkins.get(id) === kind ? 'selected' : ''}>${MUTATIONS[kind].name}</option>`).join('')}
        </select></label>` : ''}
      </div>
    </article>`;
  }).join('') || '<p>Every mutation is collected.</p>';
}

mutationMissingOnly.addEventListener('change', renderMutationIndex);
mutationExchange.addEventListener('submit', (event) => {
  event.preventDefault();
  refreshMutationCollection();
  const saved = readStorage(localStorage, mutationCollectionKey, {});
  const key = mutationExchange.elements.mutation.value;
  const recruit = parseRecruitKey(key);
  if (!recruit?.mutation || variants.has(key) || !(saved.credits >= duplicatePrice)) return;
  if (!writeStorage(localStorage, mutationCollectionKey, {
    ...saved, variants: [...variants, key], credits: saved.credits - duplicatePrice,
  })) {
    equipRarestStatus.textContent = 'Could not save the mutation trade.';
    return;
  }
  variants.add(key);
  collection.add(recruit.id);
  const animals = readStorage(localStorage, collectionKey, []);
  writeStorage(localStorage, collectionKey, [...new Set([...animals, ...collection])]);
  render();
  renderMutationIndex();
  equipRarestStatus.textContent = `${recruitName(key)} unlocked.`;
});

equipRarest.addEventListener('click', () => {
  refreshMutationCollection();
  const kinds = Object.keys(MUTATIONS).sort((a, b) => MUTATIONS[b].odds - MUTATIONS[a].odds);
  const rarest = mutationAnimals.flatMap((id) => {
    const skin = kinds.find((kind) => variants.has(recruitKey(id, kind)));
    return skin ? [[id, skin]] : [];
  });
  const equipped = Object.fromEntries([...skinPreferences, ...rarest]);
  if (!saveMutationCollection({ equipped })) {
    equipRarestStatus.textContent = 'This browser could not save the equipped skins.';
    return;
  }
  for (const [id, skin] of rarest) skinPreferences.set(id, skin);
  renderMutationIndex();
  render();
  equipRarestStatus.textContent = `Equipped the rarest owned skin for ${rarest.length} ${rarest.length === 1 ? 'animal' : 'animals'}.`;
});

mutationIndex.addEventListener('change', (event) => {
  const favorite = event.target.dataset.favoriteSkin;
  if (favorite) {
    const selected = event.target.value;
    if (selected && variants.has(recruitKey(favorite, selected))) favoriteSkins.set(favorite, selected);
    else favoriteSkins.delete(favorite);
    if (!saveFavorites()) equipRarestStatus.textContent = 'Could not save the favorite skin.';
    return;
  }
  const { skinAnimal: id } = event.target.dataset;
  const skin = event.target.value;
  refreshMutationCollection();
  if (!Object.hasOwn(CRITTER_UNLOCKS, id) || (skin !== 'standard' && !variants.has(recruitKey(id, skin)))) return;
  skinPreferences.set(id, skin);
  saveMutationCollection();
  const portrait = event.target.closest('.mutation-entry').querySelector('.mutation-portrait');
  if (skin === 'standard') delete portrait.dataset.mutation;
  else portrait.dataset.mutation = skin;
  const image = portrait.querySelector('img');
  image.height = skin === 'glitched' ? 384 : 512;
  image.src = portraitAsset(id, skin);
  render();
});

function recruitment() {
  if (!ui.recruits.length) return '';
  return `<div class="recruit-banner" role="status"><strong>New recruits</strong><span>${ui.recruits.map((key) => escape(recruitName(key))).join(' · ')}. Play them on your next trail.${ui.recruits.some((key) => parseRecruitKey(key)?.mutation) ? ' New skin available in the Mutation index.' : ''}</span></div>`;
}

function rewardPerkChoices(perks, action, seat, selected, enabled) {
  return perks.map((perk) =>
    `<button type="button" class="level-choice" data-do="${action}" data-seat="${seat}" data-id="${escape(perk.id)}" aria-pressed="${selected === perk.id}" ${enabled && !perk.maxed ? '' : 'disabled'}><strong>${escape(perk.name)}${perk.maxed ? ' · Maxed' : ''}</strong><span>${escape(action === 'perk' ? perk.description.replace(/ for the rest of this run.$/, '.') : perk.description)}${perk.limit ? ` Limit ${perk.limit} per run.` : ''}</span></button>`).join('');
}

function availableRecruits(state, seat) {
  if (!ownsRecruitsFor(seat)) return [];
  return recruitOptions(state, seat).filter((key) => {
    const { id } = parseRecruitKey(key);
    return collection.has(id) || meetsRecruitmentRequirement(id, recruitProgress);
  });
}

function recruitReward(state, seat, options, enabled) {
  if (!options.length) return '';
  return `<div class="recruit-reward">
    <h3 class="reward-label">Recruit an animal <small>(optional)</small></h3>
    <p>Choose one, including animals you already have.</p>
    <div class="recruit-options">
      ${options.map((key) => {
        const { id, mutation } = parseRecruitKey(key);
        const animal = CRITTERS[id];
        const signature = CARDS[animal.signature];
        const selected = ui.recruitSelections[seat] === key;
        return `<button type="button" class="recruit-option" data-do="recruit-pick" data-seat="${seat}" data-id="${escape(key)}"
            aria-pressed="${selected}" ${enabled ? '' : 'disabled'}>
          ${art(id, 'recruit-portrait', animal.name, mutation)}
          <span class="recruit-details">
            <strong>${selected ? '✓ ' : ''}${escape(recruitName(key))} · ${escape(animal.role)}</strong>
            ${mutation ? `<span class="mutation-chip" data-mutation="${mutation}" data-collected="true">${MUTATIONS[mutation].name} skin${state.players.length > 1 ? ' · shared in co-op' : ''}</span>` : ''}
            <span>${escape(animal.animal)} · ${escape(TYPES[animal.type].name)} · ${animal.maxHp} HP</span>
            <span>${energyBadge(signature.cost)} <b>Signature</b> ${escape(signature.name)} · ${escape(describeCard(signature, 0, { compact: true, solo: state.players.length === 1 }))}</span>
            <span><b>Companion</b> ${escape(COMPANION_ABILITIES[id].name)} · ${escape(getCompanionDescription(id, 0, { compact: true, solo: state.players.length === 1 }))}</span>
          </span>
        </button>`;
      }).join('')}
    </div>
  </div>`;
}

function rewards(state) {
  const { actIndex, bossLevel } = trailPosition(state.encounter);
  const levelUp = grantsLevelUp(state);
  const mystery = state.mysteryReward;
  const mysteryName = mystery && (mystery.kind === 'card' ? CARDS[mystery.id].name :
    mystery.kind === 'potion' ? POTIONS[mystery.id].name : recruitName(mystery.id));
  // The last offer is the featured card, including on reward screens saved before a prize rotation.
  const trialReward = getEncounter(state)?.trialReward ? state.rewardOptions[0].at(-1) : null;
  const solo = state.players.length === 1;
  const unlockCount = ui.recruits.length + ui.newCards.length;
  return `
    <section class="battle-head"><div><p class="eyebrow">${mystery ? '? Mystery' : bossLevel ? `Act ${actIndex + 1} cleared` : state.regularLevelUp ? 'Three regular wins' : levelUp ? 'Elite defeated' : 'Trainer defeated'}</p><h1 id="reward-title" tabindex="-1">${mystery ? escape(mysteryName) : levelUp ? (solo ? 'Level up' : 'Level up your familiars') : 'Card reward'}</h1></div>${purse(state)}</section>
    ${mystery?.kind === 'mutation' ? '<p class="status-line">The animal joins your collection with its skin.</p>' : ''}
    ${mystery && bossLevel ? '<p class="status-line">The boss fight starts after everyone confirms.</p>' : ''}
    ${!state.daily && !mystery && bossLevel && ACTS[actIndex + 1] ? `<p class="status-line">The pack recovers to full health before entering ${escape(ACTS[actIndex + 1].name)}.</p>` : ''}
    ${state.potionFinds?.length ? `<p class="status-line">${mystery ? 'Potion found' : 'Potion drops'} · ${state.potionFinds.map(({id, seat}) => solo ? escape(POTIONS[id].name) : `${escape(CRITTERS[state.players[seat].critterId].name)} found ${escape(POTIONS[id].name)}`).join(' · ')}</p>` : ''}
    ${trialReward ? `<p class="status-line">Trial cleared. Each player can draft ${escape(CARDS[trialReward].name)} as their card reward.</p>` : ''}
    ${!solo ? recruitment() + cardReveal(ui.newCards) : ''}
    ${solo && unlockCount ? `<details class="reward-unlocks" data-view-state="reward-unlocks"><summary>New unlocks · ${unlockCount}</summary>${recruitment()}${cardReveal(ui.newCards)}</details>` : ''}
    <div class="reward-panel${solo ? ' solo-reward' : ''}">
      ${state.players.map((player, seat) => {
        const critter = CRITTERS[player.critterId];
        const saved = state.rewardPicks[seat];
        const savedCard = typeof saved === 'string' ? saved : saved?.cardId;
        const savedPerk = levelUp ? (saved?.perkId ?? player.perks.at(-1)) : null;
        const savedHardPerk = saved?.hardPerkId;
        const enabled = !ui.pending && !saved && (!ui.room || ui.room.seat === seat);
        const perks = levelUp ? levelPerkChoices(player) : [];
        const perk = perks.find(({ id, maxed }) => id === ui.perks[seat] && !maxed);
        const offers = state.rewardOptions[seat];
        const card = offers.length ? ui.drafts[seat] : 'skip';
        const recruits = availableRecruits(state, seat);
        const recruit = recruits.includes(ui.recruitSelections[seat]) ? recruitName(ui.recruitSelections[seat]) : null;
        const bossPerks = bossPerkOptions(state, player);
        const savedBossPerk = saved?.bossPerkId;
        const ready = (!levelUp || perk) && card && (!state.hardReward || ui.hardPerks[seat]) &&
          (!bossPerks.length || ui.bossPerks[seat]);
        const selection = offers.length ? (card === 'skip' ? 'No new card' : CARDS[card]?.name) : 'Ready to continue.';
        const guidance = !enabled ? 'Waiting for this player to choose.' : levelUp && !perk ? 'Choose a perk to level up.' :
          !card ? 'Choose a card or select Skip card.' : !ready ? (bossPerks.length ? 'Choose an act boss perk.' : 'Choose a Hard route perk.') :
          solo ? [perk?.name, selection, recruit && `Recruit ${recruit}`].filter(Boolean).join(' · ') : recruit ? `Ready to recruit ${recruit}.` : 'Ready to confirm.';
        return `<section>
          <div class="section-heading"><h2>${escape(critter.name)}${solo ? '' : ` · ${playerName(seat)}`}</h2><span class="muted">${saved ? 'Ready' : levelUp ? `Level ${player.level} → ${player.level + 1}` : ''}</span></div>
          ${levelMeter(state, seat)}
          ${saved ? `<p>${savedCard ? `Learned ${escape(CARDS[savedCard].name)}` : offers.length ? 'Skipped the card' : 'Confirmed the find'}${savedPerk ? ` and chose ${escape(LEVEL_PERKS[savedPerk]?.name)}` : ''}${savedHardPerk ? ` and ${escape(HARD_PERKS[savedHardPerk].name)}` : ''}${savedBossPerk ? ` and ${escape(BOSS_PERKS[savedBossPerk].name)}` : ''}.${saved.recruitId ? ` Recruited ${escape(recruitName(recruitKey(saved.recruitId, saved.recruitMutation)))}.` : ''}</p>` : `
            ${recruitReward(state, seat, recruits, enabled)}
            ${levelUp ? `<h3 class="reward-label">1. Choose a perk for this run</h3>
            <div class="level-options" aria-label="Level-up perk">${rewardPerkChoices(perks, 'perk', seat, ui.perks[seat], enabled)}</div>` : ''}
            ${offers.length ? `<div class="reward-card-heading"><h3 class="reward-label">${levelUp ? '2. ' : ''}Take a card <small>(optional)</small></h3>
              ${button('Skip card', 'draft-pick', { disabled: !enabled, data: `data-seat="${seat}" data-id="skip" aria-pressed="${card === 'skip'}"` })}
            </div>
            <div class="hand-grid">${offers.map((id, index) => actionCard(state, seat, id, index, enabled, true, card)).join('')}</div>` : ''}
            ${state.hardReward ? `<h3 class="reward-label">3. Choose a Hard route perk</h3>
              <div class="level-options" aria-label="Hard route perk">${rewardPerkChoices(hardPerkOptions(state.players.length), 'hard-perk', seat, ui.hardPerks[seat], enabled)}</div>` : ''}
            ${bossPerks.length ? `<h3 class="reward-label">Choose an act boss perk</h3>
              <div class="level-options" aria-label="Act boss perk">${rewardPerkChoices(bossPerks, 'boss-perk', seat, ui.bossPerks[seat], enabled)}</div>` : ''}
            <div class="reward-confirm">
              <p class="reward-status" aria-live="polite">${escape(guidance)}</p>
              ${button(solo ? (offers.length ? 'Claim reward' : 'Continue') : `Confirm ${playerName(seat)} reward`, 'draft', { style: 'primary', disabled: !enabled || !ready, data: `data-seat="${seat}"` })}
            </div>
          `}
        </section>`;
      }).join('')}
    </div>`;
}

function duelFlipScreen(state, animate) {
  const first = state.firstSeat;
  const face = first === 0 ? 'Heads' : 'Tails';
  const alternates = ui.room?.seriesScore?.some(Boolean);
  const fighter = (index) => `${CRITTERS[state.players[index].critterId].name} (${(ui.room?.bot || state.practiceBot) && index === 1 ? 'Bot' : playerName(index)})`;
  return `<section class="end-panel duel-flip" aria-labelledby="duel-flip-title">
    <p class="eyebrow">1v1 duel</p>
    <h1 id="duel-flip-title" tabindex="-1">${alternates ? 'First turn switches' : 'Coin flip'}</h1>
    ${alternates ? '' : `<div class="duel-coin${animate ? ' duel-coin-flip' : ''}" aria-hidden="true">${face === 'Heads' ? 'H' : 'T'}</div>`}
    <p class="duel-flip-result">${alternates ? '' : `<strong>${face}!</strong> `}${escape(fighter(first))} goes first.</p>
    <p>${escape(fighter(1 - first))} goes second and gets 10 Block before the opening turn.</p>
    <p role="status">Combat starts automatically.</p>
  </section>`;
}

function duelStatus(state) {
  if (!ui.room?.duel) return '';
  const score = ui.room.seriesScore;
  const clock = state.phase === 'combat' && state.turnDeadline;
  if (!score && !clock) return '';
  return `<div class="duel-status">
    ${score ? `<strong>Best of 3 · Player 1 ${score[0]}–${score[1]} Player 2</strong>` : ''}
    ${clock ? `<span>Player ${state.activePlayer + 1} · <time id="duel-turn-clock"></time></span>
      ${state.reconnectUntil ? '<span>Reconnect grace period</span>' : ''}
      ${button('Surrender', 'duel-surrender', { disabled: ui.pending })}` : ''}
  </div>`;
}

function botQueueStatus(room) {
  if (!room?.searchingWithBot) return '';
  return `<section class="duel-status bot-queue" aria-label="Public duel queue">
    <span role="status">${room.humanReady ? 'Opponent found. Accept now or finish your bot duel first.' : 'Searching for a human opponent while you play.'}</span>
    ${room.humanReady ? button('Accept opponent', 'accept-human', { style: 'primary', disabled: ui.pending }) : ''}
    ${button('Stop searching', 'stop-bot-search', { disabled: ui.pending })}
  </section>`;
}

function refreshDuelClock() {
  const display = document.querySelector('#duel-turn-clock');
  if (!display) return;
  const deadline = ui.room?.state?.turnDeadline;
  const remaining = `${Math.max(0, Math.ceil((deadline - Date.now() - (ui.room.clockOffset ?? 0)) / 1000))}s`;
  if (display.textContent !== remaining) display.textContent = remaining;
}

function dailySummary(state) {
  const cleared = dailyLevelsCleared(state);
  return `Crittercards Daily · ${state.daily} UTC · ${CRITTERS[state.players[0].critterId].name} · ${cleared}/${DAILY_LEVELS} levels cleared`;
}

function recordDailyBest(state) {
  const previous = readStorage(localStorage, dailyBestKey, null);
  const best = updateDailyBest(previous, state);
  return best === previous || writeStorage(localStorage, dailyBestKey, best);
}

function dailyPersonalBest(state) {
  const best = updateDailyBest(readStorage(localStorage, dailyBestKey, null), state);
  return `<section class="daily-personal-best" aria-label="Daily Challenge progress">
    <div><span>Today’s run</span><strong>${dailyLevelsCleared(state)} / ${DAILY_LEVELS} levels cleared</strong></div>
    <div><span>Personal best</span><strong>${best ? `${best.levels} / ${DAILY_LEVELS} levels cleared` : 'No score yet'}</strong>
      ${best ? `<small>${escape(best.date)} UTC</small>` : ''}</div>
  </section>`;
}

function renderDailyBoard(board) {
  dailyBoardStatus.textContent = showingAllTime ? 'Top 100 verified scores across all dates.' : `Daily top 100 · ${board.day} UTC`;
  document.querySelector('#daily-board-scores').innerHTML = board.entries.length
    ? board.entries.map(({ name, levels, date }) => `<li>${escape(name)} · ${levels} levels cleared${date ? ` · ${escape(date)}` : ''}</li>`).join('')
    : `<li>${showingAllTime ? 'No all-time scores yet.' : 'No scores posted today.'}</li>`;
  const run = readStorage(localStorage, dailyKey, null);
  const savedName = readStorage(localStorage, dailyBoardKey, {}).name;
  dailyBoardScore.elements.name.value = savedName ?? '';
  const postButton = dailyBoardScore.querySelector('button[type="submit"]');
  postButton.textContent = savedName ? `Post as ${savedName}` : 'Post today’s result';
  dailyBoardScore.hidden = run?.daily !== board.day || !Array.isArray(run.dailyActions) ||
    !['victory', 'defeat'].includes(run.phase);
}

async function loadDailyBoard(score) {
  const request = ++boardRequest;
  dailyBoardButton.setAttribute('aria-pressed', String(!showingAllTime));
  allTimeBoardButton.setAttribute('aria-pressed', String(showingAllTime));
  dailyBoardStatus.textContent = 'Loading leaderboard…';
  dailyBoardScore.hidden = true;
  try {
    const board = await dailyLeaderboard(score, showingAllTime);
    if (request === boardRequest) renderDailyBoard(board);
  } catch (error) {
    if (request !== boardRequest) return;
    dailyBoardStatus.textContent = error.message;
    document.querySelector('#daily-board-scores').replaceChildren();
  }
}

dailyBoardButton.addEventListener('click', () => { showingAllTime = false; loadDailyBoard(); });
allTimeBoardButton.addEventListener('click', () => { showingAllTime = true; loadDailyBoard(); });

dailyBoardScore.elements.name.addEventListener('input', () => {
  const name = dailyBoardScore.elements.name.value.trim();
  dailyBoardScore.querySelector('button[type="submit"]').textContent = name ? `Post as ${name}` : 'Post today’s result';
});
dailyBoardScore.addEventListener('submit', (event) => {
  event.preventDefault();
  const run = readStorage(localStorage, dailyKey, null);
  if (!run || !Array.isArray(run.dailyActions) || !['victory', 'defeat'].includes(run.phase)) return;
  const saved = readStorage(localStorage, dailyBoardKey, {});
  const member = saved.member ?? crypto.randomUUID();
  const name = dailyBoardScore.elements.name.value.trim();
  if (!name) {
    dailyBoardStatus.textContent = 'Enter a display name.';
    return;
  }
  writeStorage(localStorage, dailyBoardKey, { member, name });
  loadDailyBoard({
    date: run.daily, name, member, actions: run.dailyActions,
  });
});

function seriesRecap(room) {
  if (!room?.seriesRecap?.length) return '';
  return `<details class="series-recap" open><summary>Series recap</summary>
    <ol>${room.seriesRecap.map(({ winner, fighters }, index) => `<li>
      <strong>Game ${index + 1} · ${playerName(winner)} won</strong>
      <span>${fighters.map(({ critterId, hp, maxHp }) =>
        `${escape(CRITTERS[critterId].name)} ${hp}/${maxHp} HP`).join(' · ')}</span>
    </li>`).join('')}</ol>
  </details>`;
}

function duelBreakdown(state) {
  if (!state.duelStats) return '';
  return `<details class="series-recap" open><summary>Match breakdown</summary>
    <div class="duel-breakdown">${state.duelStats.map(({ damage, blocked, cards }, seat) => {
      const fighter = CRITTERS[state.players[seat].critterId].name;
      const played = Object.entries(cards).map(([id, count]) => `${escape(CARDS[id].name)} ×${count}`);
      return `<section><h3>${escape(fighter)} · ${playerName(seat)}</h3>
        <p>${damage} damage dealt · ${blocked} damage blocked</p>
        <p>${played.length ? played.join(', ') : 'No cards played'}</p>
      </section>`;
    }).join('')}</div>
  </details>`;
}

function conclusion(state) {
  if (state.duel) {
    const won = state.winner === (ui.room?.seat ?? 0);
    const choice = ui.room?.rematch?.[ui.room.seat];
    const seriesWinner = ui.room?.seriesScore?.indexOf(2) ?? -1;
    const rematch = ui.room || state.practiceBot ? `
      <div class="turn-actions">
        ${button(seriesWinner >= 0 ? 'New series' : 'Rematch', 'duel-rematch', { style: 'primary', disabled: ui.pending || choice === 'keep' })}
        ${ui.room ? button('Rematch with a different fighter', 'duel-change-fighter', { disabled: ui.pending || choice === 'change' }) : ''}
      </div>
      ${choice ? '<p role="status">Waiting for your opponent to choose a rematch.</p>' : ''}` : '';
    return `<section class="end-panel"><p class="eyebrow">1v1 duel</p>
      <h1>${won ? 'You won the duel!' : 'You lost the duel'}</h1>
      <p>${escape(CRITTERS[state.players[state.winner].critterId].name)} wins in round ${state.round}.</p>
      ${state.duelEnd ? `<p>${won ? 'Your opponent' : 'You'} ${state.duelEnd === 'timeout' ? 'ran out of time' : 'surrendered'}.</p>` : ''}
      ${seriesWinner >= 0 ? `<strong>${seriesWinner === ui.room.seat ? 'You won the series!' : 'Your opponent won the series.'}</strong>` : ''}
      ${seriesRecap(ui.room)}
      ${duelBreakdown(state)}
      ${godotMode ? godotBattleLog(state) : ''}
      ${rematch}
      ${button('Back to title', 'home', { style: 'secondary' })}
    </section>`;
  }
  if (state.dailyPractice) return `<section class="end-panel">
    <h1>Daily practice complete</h1><p>${dailyLevelsCleared(state)} / ${DAILY_LEVELS} levels cleared</p>
    <div class="turn-actions">${button('Practice again', 'daily-practice', { style: 'primary' })}${button('Ranked result', 'daily-result')}${button('Back to title', 'home')}</div>
  </section>`;
  if (state.daily) return `<section class="end-panel">
    <h1>Daily challenge complete</h1><p>${escape(dailySummary(state))}</p>
    ${dailyPersonalBest(state)}
    ${!Array.isArray(state.dailyActions) ? '<p>Start a new daily run to post a verified score.</p>' : ''}
    <div class="turn-actions">${button('Copy daily result', 'share-daily', { style: 'primary' })}${button('Daily practice', 'daily-practice')}${button('Daily leaderboard', 'daily-board')}${!Array.isArray(state.dailyActions) ? button('Start a verified run', 'daily-restart') : ''}${button('Back to title', 'home')}</div>
  </section>`;
  const won = state.phase === 'victory';
  return `<section class="end-panel">
    <p class="eyebrow">${won ? 'Trail complete' : 'Run ended'}</p>
    <h1>${won ? 'The Hollow Crown falls' : 'The woods close in'}</h1>
    <p>${won ? `Your party defeated ${escape(ACTS.at(-1).boss)} and cleared all ${state.shortCampaign ? CAMPAIGN_LEVELS : TRAIL.length} levels.` : `The pack fell in ${trailLocation(state.encounter, state.shortCampaign)}. Recruits you found on this run are still in your collection.`}</p>
    ${recruitment()}
    ${cardReveal(ui.newCards)}
    <p class="collection-status"><strong>${collectionCount()} / ${Object.keys(CRITTER_UNLOCKS).length}</strong> creatures recruited</p>
    ${state.players.length === 1 ? soloGoalsPanel() : ''}
    <div class="turn-actions">
      ${state.players.length === 1 ? button('Run again with this team', 'solo-rematch', { style: 'primary' }) : ''}
      ${button('Back to title', 'home', { style: state.players.length === 1 ? 'secondary' : 'primary' })}
    </div>
  </section>`;
}

function visibleHandCards() {
  const hand = game.querySelector('.combat-hand');
  if (!hand) return [];
  const bounds = hand.getBoundingClientRect();
  return [...hand.querySelectorAll('.play-card')].flatMap((card) => {
    const rect = card.getBoundingClientRect();
    const center = rect.left + rect.width / 2;
    return center >= bounds.left && center <= bounds.right ? [{ card, rect }] : [];
  });
}

function pileRect(kind) {
  return game.querySelector(`[data-pile="${kind}"] .pile-stack`)?.getBoundingClientRect();
}

function combatMotion(before, after) {
  if (after?.phase !== 'combat' || before === after || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const sameFight = before?.phase === 'combat' && before.runId === after.runId && before.encounter === after.encounter;
  const nextSeat = combatSeat(after, ui.room);
  const previousSeat = sameFight ? combatSeat(before, ui.room) : null;
  const sameTurn = sameFight && before.round === after.round && previousSeat === nextSeat;
  const outgoing = [];
  if (sameFight) {
    const seat = previousSeat;
    const oldPlayer = before.players[seat];
    const newPlayer = after.players[seat];
    if (sameTurn && oldPlayer.hand.length === newPlayer.hand.length) return;
    const candidate = lastCardPlay?.state === before ? lastCardPlay.index : -1;
    const playedIndex = candidate >= 0 && oldPlayer.hand.length === newPlayer.hand.length + 1 &&
      newPlayer.hand.every((id, index) => id === oldPlayer.hand[index + Number(index >= candidate)]) ? candidate : -1;
    let retained = 0;
    const removed = oldPlayer.hand.map((id, index) => {
      if (!sameTurn) return true;
      if (index !== playedIndex && id === newPlayer.hand[retained]) {
        retained++;
        return false;
      }
      return true;
    });
    if (removed.some(Boolean)) {
      const copiesInPiles = (player, id) => [...player.hand, ...player.drawPile, ...player.discardPile].filter((cardId) => cardId === id).length;
      for (const { card, rect } of visibleHandCards()) {
        const index = Number(card.dataset.index);
        if (!removed[index]) continue;
        const id = oldPlayer.hand[index];
        const spent = CARDS[id].exhaust && copiesInPiles(newPlayer, id) < copiesInPiles(oldPlayer, id);
        outgoing.push({ rect, title: CARDS[id].name, spent });
      }
    }
  }
  const arriving = !sameTurn;
  if (!arriving && !outgoing.length) return;
  const prior = sameFight ? before.players[nextSeat] : null;
  const next = after.players[nextSeat];
  const recycle = prior && after.round > before.round && !next.discardPile.length &&
    prior.drawPile.length < next.hand.length &&
    (prior.discardPile.length || (previousSeat === nextSeat && prior.hand.length));
  return { outgoing, arriving, recycle };
}

function flyCard(from, to, kind, title = '', delay = 0) {
  if (!from || !to) return;
  const card = document.createElement('div');
  card.className = `card-flight card-flight-${kind}`;
  card.setAttribute('aria-hidden', 'true');
  card.textContent = title;
  card.style.left = `${from.left + from.width / 2}px`;
  card.style.top = `${from.top + from.height / 2}px`;
  document.body.append(card);
  const x = to.left + to.width / 2 - from.left - from.width / 2;
  const y = to.top + to.height / 2 - from.top - from.height / 2;
  const animation = card.animate([
    { transform: 'translate(-50%, -50%) scale(.72)', opacity: 0 },
    { opacity: .95, offset: .22 },
    { transform: `translate(calc(-50% + ${x}px), calc(-50% + ${y}px)) scale(${kind === 'draw' ? 1.08 : .58})`, opacity: 0 },
  ], { duration: 265, delay, easing: 'ease-in-out', fill: 'backwards' });
  animation.finished.then(() => card.remove(), () => card.remove());
}

function animateCombatMotion(motion) {
  const draw = pileRect('draw');
  const discard = pileRect('discard');
  motion.outgoing.forEach(({ rect, title, spent }, index) => flyCard(rect, spent ? rect : discard, 'discard', title, index * 22));
  const transferDelay = motion.outgoing.length ? 120 : 0;
  if (motion.recycle) flyCard(discard, draw, 'recycle', '', transferDelay);
  if (motion.arriving) {
    const drawDelay = transferDelay + (motion.recycle ? 150 : 0);
    visibleHandCards().forEach(({ card, rect }, index) => {
      const delay = drawDelay + index * 34;
      flyCard(draw, rect, 'draw', '', delay);
      card.animate([{ opacity: .28 }, { opacity: 1 }], { duration: 200, delay: delay + 105, fill: 'backwards' });
    });
  }
}

function godotSceneSeat(state) {
  if (state.phase === 'combat') return combatSeat(state, ui.room);
  if (ui.room) return ui.room.seat;
  if (state.phase === 'shop') return godotShopSeat;
  const decisions = state.phase === 'reward' ? state.rewardPicks : state.phase === 'camp' ? state.campChoices : [];
  return Math.max(0, decisions.findIndex((choice) => !choice));
}

function godotRunModel(state, seat = godotSceneSeat(state)) {
  return buildRunUI(state, {
    sharedScreen: !ui.room && state.players.length === 2, showShopUpgrades, showActMap,
    dailyBest: state.daily && !state.dailyPractice
      ? updateDailyBest(readStorage(localStorage, dailyBestKey, null), state)?.levels : undefined,
    seat, pending: ui.pending, status: ui.error || (ui.notice === 'Saved game loaded.' ? '' : ui.notice),
    recruitment: { owned: collection, progress: recruitProgress },
    recruits: state.phase === 'reward' ? availableRecruits(state, seat) : [],
    selections: { perkId: ui.perks[seat], hardPerkId: ui.hardPerks[seat], bossPerkId: ui.bossPerks[seat], cardId: ui.drafts[seat], recruit: ui.recruitSelections[seat] },
    recoveryOpen: godotRecoveryOpen, recoveryCode: ui.room?.seat === 0 ? ui.room.recoveryCode : '',
  });
}

function clearGodotLoadWatch() {
  stopGodotLoadWatch?.();
  stopGodotLoadWatch = undefined;
  godotLoadSlow = false;
}

function failGodotLoad() {
  clearGodotLoadWatch();
  godotLoadFailed = true;
  render();
}

function updateGodotBattle(state, primary) {
  godotFrame.hidden = !primary;
  if (!primary) {
    godotAim = null;
    godotTurn = undefined;
    godotRunKey = undefined;
    godotRecoveryOpen = false;
    godotDelivery?.('{"active":false,"run_ui":{}}');
    return;
  }
  if (!godotFrame.hasAttribute('src')) {
    stopGodotLoadWatch = watchGodotLoad(godotFrame, {
      onSlow() {
        godotLoadSlow = true;
        if (!useBrowserCombatControls()) render();
      },
      onFailure: failGodotLoad,
    });
    godotFrame.src = '/godot-preview/';
  }
  if (!state) {
    const { title, subtitle, options } = titleMenu();
    godotDelivery?.(JSON.stringify({ active: false, run_ui: {
      screen: 'title', key: titlePage, title, subtitle, status: ui.error || ui.notice, pending: ui.pending,
      groups: [{ options }],
    } }));
    return;
  }
  const seat = godotSceneSeat(state);
  const runKey = [state.runId, state.encounter, state.phase].join(':');
  if (runKey !== godotRunKey) godotRecoveryOpen = false;
  godotRunKey = runKey;
  const model = buildCombatUI(state, {
    seat, pending: ui.pending || Boolean(ui.room && ui.room.seat !== seat), selection: godotAim,
    compact: compactCombat.matches, reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
    skin: equippedSkin(state.players[seat].critterId),
  });
  godotDelivery?.(JSON.stringify({ ...model, run_ui: godotRunModel(state, seat) }));
}

function godotBattleLog(state) {
  const recent = state.log.slice(0, 8);
  return recent.length ? `<details class="godot-battle-log" data-view-state="godot-battle-log">
    <summary><strong>Battle log</strong> <span>${escape(recent[0])}</span></summary>
    <ol>${recent.map((line) => `<li>${escape(line)}</li>`).join('')}</ol>
  </details>` : '';
}

function showGodotMenu() {
  const menu = document.querySelector('.game-menu');
  menu.open = true;
  const first = menu.querySelector('button:not(:disabled), a[href]');
  first?.focus({ preventScroll: true });
}

function godotUiAction(state, action, payload) {
  if (ui.pending || typeof action !== 'string') return;
  const player = godotSceneSeat(state);
  const model = godotRunModel(state, player);
  if (action === 'menu') return showGodotMenu();
  if (action === 'room-code' && model.hud.recovery_available) {
    godotRecoveryOpen = !godotRecoveryOpen;
    render();
    return;
  }
  if (action === 'copy-room-code' && model.hud.recovery_available && godotRecoveryOpen) {
    return runRemote(async () => {
      ui.error = '';
      try {
        await navigator.clipboard.writeText(ui.room.recoveryCode);
        ui.notice = 'Recovery code copied. Keep it private.';
      } catch {
        ui.notice = 'Select the code and copy it manually.';
      }
    });
  }
  if (!model.groups.some(({ options }) => options.some((option) => option.id === action && !option.disabled))) return;
  ui.error = '';
  ui.notice = '';
  startMusic(state);
  if (state.daily && ['victory', 'defeat'].includes(state.phase)) return showNativeAction(action);
  if (action === 'act-map') {
    showActMap = !showActMap;
    render();
    return;
  }
  if (action === 'shop-upgrades') {
    showShopUpgrades = !showShopUpgrades;
    render();
    return;
  }
  if (action === 'shop-talk') {
    shopTalkReply.textContent = 'Good to see you. What’s on your mind?';
    shopTalk.showModal();
    shopTalk.querySelector('[data-do="shop-topic"]').focus();
    return;
  }
  if (action === 'draft') {
    let values;
    try { values = JSON.parse(payload); } catch { return; }
    const found = Object.fromEntries(model.fields.filter(({ options }) => options).map((field) => {
      const value = values?.[field.id];
      return [field.id, field.options.some(({ id }) => id === value) ? value : field.value];
    }));
    const { cardId, perkId, hardPerkId, bossPerkId, recruit } = found;
    if (perkId === '' || hardPerkId === '' || bossPerkId === '' || cardId === '') {
      ui.error = perkId === '' ? 'Choose a level perk.' : hardPerkId === '' ? 'Choose a Hard route perk.' : bossPerkId === '' ? 'Choose an act boss perk.' : 'Choose a card or skip it.';
      render();
      return;
    }
    ui.perks[player] = perkId;
    ui.hardPerks[player] = hardPerkId;
    ui.bossPerks[player] = bossPerkId;
    ui.drafts[player] = cardId;
    ui.recruitSelections[player] = recruit;
    const selected = parseRecruitKey(recruit);
    return dispatch({ type: 'draft', player, cardId: cardId === 'skip' ? null : cardId, perkId, hardPerkId: hardPerkId ?? null, bossPerkId: bossPerkId ?? null,
      recruitId: selected?.id ?? null, recruitMutation: selected?.mutation ?? null });
  }
  const [kind, id] = action.split(':');
  if (kind === 'shop-seat') {
    godotShopSeat = Number(id);
    render();
    return;
  }
  if (kind === 'route') return dispatch({ type: 'route', player: ui.room ? player : 0, routeId: id });
  if (kind === 'buy') return dispatch({ type: 'buy', player, cardId: id });
  if (kind === 'buy-potion') return dispatch({ type: 'buyPotion', player, potionId: id });
  if (kind === 'leave-shop') return dispatch({ type: 'leaveShop', player: ui.room ? player : 0 });
  if (kind === 'remove' && state.phase === 'shop') return dispatch({ type: 'removeCard', player, cardIndex: Number(id) });
  if (['heal', 'upgrade', 'remove'].includes(kind)) {
    return dispatch({ type: 'camp', player, choice: kind, ...(id !== undefined ? { cardIndex: Number(id) } : {}) });
  }
}

if (godotMode) window.crittercardsGodot = {
  attachView(callback) {
    clearGodotLoadWatch();
    godotLoadFailed = false;
    godotDelivery = callback;
    render();
  },
  dragForecast(index, target, cardId) {
    const state = ui.room ? ui.room.state : ui.run;
    if (godotFrame.hidden || ui.pending || state?.phase !== 'combat') return '';
    const player = combatSeat(state, ui.room);
    if (!canTakeTurn(state, player) || (ui.room && ui.room.seat !== player)) return '';
    const currentId = state.players[player].hand[index];
    const card = CARDS[currentId];
    if ((cardId !== undefined && cardId !== currentId) ||
        card?.target !== 'enemy' || !canAffordCard(card, state.players[player].energy)) return '';
    return damageForecast(state, player, { type: 'play', cardIndex: index }, target);
  },
  input(kind, index, target, cardId) {
    const state = ui.room ? ui.room.state : ui.run;
    if (godotFrame.hidden) return;
    if (!state) {
      if (kind === 'ui_action' && !ui.pending && titleMenu().options.some(({ id }) => id === index)) showNativeAction(index);
      return;
    }
    if (kind === 'ui_action') return godotUiAction(state, index, target);
    if (state.phase !== 'combat') return;
    const player = combatSeat(state, ui.room);
    if (kind === 'cancel' && godotAim !== null) {
      godotAim = null;
      render();
      return;
    }
    if (ui.pending || !canTakeTurn(state, player) || (ui.room && ui.room.seat !== player)) return;
    const fighter = state.players[player];
    const play = (cardIndex, target) => {
      const card = CARDS[fighter.hand[cardIndex]];
      if (!card || !canAffordCard(card, fighter.energy) ||
          (card.target === 'enemy' ? !state.enemies[target]?.hp : Number.isInteger(target) && target >= 0)) return;
      godotAim = null;
      startMusic(state);
      return dispatch({ type: 'play', player, cardIndex, target });
    };
    if (kind === 'card') {
      const card = CARDS[fighter.hand[index]];
      if (!card || !canAffordCard(card, fighter.energy)) return;
      if (card.target !== 'enemy') return play(index);
      godotAim = godotAim === index ? null : index;
    } else if (kind === 'drag') {
      if (typeof cardId !== 'string' || fighter.hand[index] !== cardId) return;
      return play(index, target);
    } else if (kind === 'target' && state.enemies[index]?.hp > 0) {
      if (Number.isInteger(godotAim)) return play(godotAim, index);
      if (godotAim !== 'companion' || !freeMoveAnimal(state, fighter) || fighter.companionUsed) return;
      godotAim = null;
      return dispatch({ type: 'companionStrike', player, target: index });
    } else if (kind === 'companion' && freeMoveAnimal(state, fighter) && !fighter.companionUsed) {
      godotAim = godotAim === 'companion' ? null : 'companion';
    } else if (kind === 'end') {
      godotAim = null;
      return dispatch({ type: 'endTurn', player });
    } else if (kind === 'potion' && fighter.potions?.[index]) {
      if (POTIONS[fighter.potions[index]].heal && fighter.hp >= fighter.maxHp) return;
      return dispatch({ type: 'usePotion', player, potionIndex: index });
    } else return;
    render();
  },
};

function render() {
  momentTools.sync();
  clearTimeout(practiceBotTimer);
  const practice = ui.run;
  if (practice?.practiceBot && practice.phase === 'duelFlip') {
    practiceBotTimer = setTimeout(() => {
      if (ui.run !== practice) return;
      ui.run = advanceDuelFlip(practice, Date.now());
      acceptState(ui.run, practice);
      render();
    }, Math.max(0, practice.startsAt - Date.now()));
  } else if (practice?.practiceBot && canTakeTurn(practice, 1) && !devTools.open) {
    practiceBotTimer = setTimeout(() => {
      if (ui.run === practice && !devTools.open) dispatch(botAction(practice, 1));
    }, 650);
  }
  unlockMutationReward();
  closeEffectHelp();
  clearAttackDrag();
  const previousAim = aimedControl()?.dataset;
  setAimedMove();
  const previousStage = game.querySelector('.game-stage');
  const stageTop = previousStage?.scrollTop ?? 0;
  const arenaTop = game.querySelector('.arena-scroll')?.scrollTop ?? 0;
  const handLeft = game.querySelector('.combat-hand')?.scrollLeft ?? 0;
  const previousBattle = game.querySelector('.combat-screen');
  const previousTurn = previousBattle?.dataset.turn;
  const previous = document.activeElement;
  const hadBattleFocus = previousBattle?.contains(previous);
  const gameView = captureViewState(game);
  const toolsView = captureViewState(runTools);
  const focusInRunTools = runTools.contains(previous);
  const focusInCollection = previous?.closest('.creature-library');
  const focus = previous?.dataset.do ? ['do', 'seat', 'id', 'index'].map((key) => previous.dataset[key]) : null;
  const state = ui.room ? ui.room.state : ui.run;
  if (shopTalk.open && state?.phase !== 'shop') shopTalk.close();
  const godotBattle = godotMode && state?.phase === 'combat';
  const godotCampaign = godotMode && state && !state.duel &&
    (nativeCampaignPhases.has(state.phase) || (state.daily && ['victory', 'defeat'].includes(state.phase)));
  const godotTitle = godotMode && !state && !ui.room && !ui.showSetup && !ui.reconnect && !ui.inviteActive;
  const canUseGodot = godotBattle || godotCampaign || godotTitle;
  const primaryGodot = canUseGodot && !useBrowserCombatControls() && !godotLoadFailed;
  const canSaveAndChoose = canSaveBattleAndChoose(state);
  browserSaveAndChoose.hidden = primaryGodot || !canSaveAndChoose;
  browserSaveAndChoose.disabled = ui.pending;
  if (primaryGodot && godotBattle) {
    const seat = combatSeat(state, ui.room);
    const turn = JSON.stringify([state.runId, combatTurn(state, seat), state.players[seat].hand]);
    if (turn !== godotTurn) godotAim = null;
    godotTurn = turn;
  }
  const motion = primaryGodot ? null : combatMotion(presentedBattle, state);
  const effects = primaryGodot || state?.duel || matchMedia('(prefers-reduced-motion: reduce)').matches ? [] : freshCombatEffects(presentedBattle, state);
  const actors = effects.length ? captureCombatActors(game) : null;
  if (presentedBattle !== state) lastCardPlay = undefined;
  presentedBattle = state?.phase === 'combat' ? state : undefined;
  const battleArea = state?.phase === 'combat' ? areaScenes[trailPosition(state.encounter).actIndex]?.id : null;
  if (battleArea) document.body.dataset.battleArea = battleArea;
  else delete document.body.dataset.battleArea;
  syncSoundtrack(state);
  const messages = `<div class="feedback" aria-live="polite">${ui.error ? `<p class="error-line" role="alert">${escape(ui.error)}</p>` : ''}${ui.notice ? `<p class="status-line">${escape(ui.notice)}</p>` : ''}</div>`;
  const enteringFlip = state?.phase === 'duelFlip' && previousStage?.dataset.scene !== 'duelFlip';
  const runScenes = { route: trailMap, camp: campScreen, shop: merchantShop, combat: (state) => combat(state, { ...ui, skinFor: (id, seat) => !ui.room || ui.room.seat === seat ? equippedSkin(id) : null }), reward: rewards, victory: conclusion, defeat: conclusion, duelFlip: (state) => duelFlipScreen(state, enteringFlip), duelResult: conclusion };
  const scene = primaryGodot ? '' : state ? runScenes[state.phase](state) : ui.reconnect
    ? `<section class="lobby-panel"><h1>Reconnect to room ${escape(ui.reconnect.code)}</h1><p>The room is not available yet. If the server restarted, Player 1 can restore it with their recovery code. Your seat is saved in this tab.</p><div class="turn-actions">${button('Retry connection', 'retry-room', { style: 'primary', disabled: ui.pending })}${button('Return to setup', 'forget-room', { disabled: ui.pending })}</div>${roomRecoveryForm()}</section>`
    : lobby();
  const saveControl = state && !state.daily && (!state.duel || state.practiceBot) && !['victory', 'defeat', 'duelResult'].includes(state.phase)
    ? `<div class="save-controls">${button('Save game', 'save', { disabled: ui.pending })}<span class="muted">Saved in this browser${ui.room ? ' · resumes on one screen' : ''}</span></div>` : '';
  const browserControls = canUseGodot && !primaryGodot && !godotLoadFailed ? button('Return to Godot', 'toggle-godot-controls', { style: 'ghost' }) : '';
  const retryGodot = canUseGodot && godotLoadFailed ? button('Retry Godot', 'retry-godot') : '';
  const discardSave = state && savedRunStatus(localStorage).saved ? button('Discard manual save', 'discard-manual-save', { style: 'ghost', disabled: ui.pending }) : '';
  const inspectDeck = state?.phase === 'combat' ? button('View full deck', 'view-battle-deck', {
    data: `data-id="deck" data-seat="${combatSeat(state, ui.room)}"`,
  }) : '';
  const nextToolsMarkup = inspectDeck + saveControl + discardSave + (state ? recoveryControls(ui.room) : '') + browserControls + retryGodot;
  if (nextToolsMarkup !== runToolsMarkup) {
    runTools.innerHTML = nextToolsMarkup;
    runToolsMarkup = nextToolsMarkup;
  }
  for (const child of [...game.children]) if (child !== godotFrame) child.remove();
  game.toggleAttribute('data-godot-combat', Boolean(primaryGodot && godotBattle));
  game.toggleAttribute('data-godot-loading', Boolean(primaryGodot && !godotDelivery));
  game.toggleAttribute('data-godot-run', Boolean(primaryGodot && godotDelivery && (godotCampaign || godotTitle)));
  const duelTools = botQueueStatus(ui.room) + (state?.duel ? duelStatus(state) : '');
  const loading = primaryGodot && !godotDelivery
    ? `<p class="status-line" role="status">${godotLoadSlow ? 'Godot is still loading…' : 'Loading Godot…'}</p>`
    : '';
  const fallback = loading || (canUseGodot && !primaryGodot) ? `<div class="godot-fallback">${loading}${godotLoadFailed ? retryGodot : browserControls}</div>` : '';
  const nativeSaveAndChoose = primaryGodot && canSaveAndChoose
    ? `<div class="godot-fallback">${button('Save &amp; choose cousin', 'save-and-choose', { style: 'ghost', disabled: ui.pending })}</div>${ui.error ? messages : ''}`
    : '';
  const shellTools = duelTools + fallback + nativeSaveAndChoose;
  const stage = primaryGodot ? (shellTools ? `<div class="godot-shell-tools">${shellTools}</div>` : '') :
    `${messages}<div class="game-stage" data-scene="${state?.phase ?? 'lobby'}">${duelTools}${fallback}${scene}</div>`;
  game.insertAdjacentHTML('afterbegin', stage);
  refreshDuelClock();
  if (godotMode) updateGodotBattle(state, primaryGodot);
  const focusedGameField = restoreViewState(game, gameView);
  const focusedToolsField = restoreViewState(runTools, toolsView);
  if (!ui.scrollToTop && !primaryGodot) {
    game.querySelector('.game-stage').scrollTop = stageTop;
    if (state?.phase === 'combat') {
      game.querySelector('.arena-scroll').scrollTop = arenaTop;
      if (game.querySelector('.combat-screen').dataset.turn === previousTurn) {
        game.querySelector('.combat-hand').scrollLeft = handLeft;
        if (previousAim) {
          const control = [...game.querySelectorAll('[data-aim]:not(:disabled)')].find(({ dataset }) =>
            ['do', 'seat', 'id', 'index'].every((key) => dataset[key] === previousAim[key]));
          if (control) setAimedMove(control);
        }
      }
    }
  }
  ui.scrollToTop = false;
  if (!document.querySelector('dialog[open]')) {
    let equivalent = focusedToolsField ?? focusedGameField;
    if (focus) {
      const focusRoot = focusInRunTools ? runTools : focusInCollection ? game.querySelector('.creature-library') : game;
      equivalent ??= [...(focusRoot?.querySelectorAll('[data-do]:not(:disabled):not([hidden])') ?? [])].find((node) =>
        ['do', 'seat', 'id', 'index'].every((key, i) => node.dataset[key] === focus[i]) && node.tabIndex >= 0);
    }
    if (enteringFlip) game.querySelector('#duel-flip-title')?.focus({ preventScroll: true });
    else if (equivalent) equivalent.focus({ preventScroll: true });
    else if (primaryGodot && godotDelivery && previousStage && previousStage.dataset.scene !== state.phase) godotFrame.focus({ preventScroll: true });
    else if (state?.phase === 'reward' && previousStage?.dataset.scene !== 'reward') game.querySelector('#reward-title')?.focus({ preventScroll: true });
    else if (state?.phase === 'route' && previousStage?.dataset.scene === 'reward') game.querySelector('#area-title')?.focus({ preventScroll: true });
    else if (state?.phase === 'combat' && !primaryGodot && (!previousBattle || hadBattleFocus)) {
      const cardInSlot = focus?.[0] === 'play' && previousTurn === game.querySelector('.combat-screen').dataset.turn
        ? game.querySelector(`.combat-hand [data-index="${Number(focus[3])}"]:not(:disabled)`) : null;
      const nextCard = cardInSlot ?? game.querySelector('.combat-hand [data-do="play"]:not(:disabled)');
      const info = game.querySelector('.combat-info summary');
      const nextControl = nextCard ?? game.querySelector('[data-do="end"]:not(:disabled)') ?? info;
      if (previousBattle) (ui.pending ? game.querySelector('.hand-panel') : nextControl)?.focus();
      else {
        const cardBounds = nextCard?.getBoundingClientRect();
        const stageBounds = game.querySelector('.game-stage').getBoundingClientRect();
        (cardBounds && cardBounds.bottom <= stageBounds.bottom ? nextCard : info)?.focus({ preventScroll: true });
      }
    }
  }
  if (battleDeck.open) renderBattleCards(state);
  if (motion) animateCombatMotion(motion);
  if (actors) playCombatEffects(effects, actors, captureCombatActors(game));
}

function acceptState(state, previous) {
  if (!previous) momentTools.clear();
  if (state?.phase === 'shop' && (previous?.phase !== 'shop' || previous.encounter !== state.encounter)) godotShopSeat = 0;
  const acquisitions = potionAcquisitions(state, previous);
  if (acquisitions.length) {
    potionAlert.textContent = acquisitions.join(' ') + ' Use potions above your hand in combat.';
    clearTimeout(potionAlertTimer);
    potionAlertTimer = setTimeout(() => { potionAlert.textContent = ''; }, 6500);
  }
  if (state?.practiceBot) state.enemies = [duelOpponent(state, 0)];
  if (state?.phase === 'combat' && !ui.room &&
      (previous?.phase !== 'combat' || state.runId !== previous.runId || state.encounter !== previous.encounter)) {
    battleOpening = structuredClone(state);
  }
  if (state?.encounter !== previous?.encounter || state?.phase !== previous?.phase) {
    ui.perks = [null, null];
    ui.hardPerks = [null, null];
    ui.bossPerks = [null, null];
    ui.drafts = [null, null];
    ui.recruitSelections = [null, null];
    ui.recruits = [];
    ui.scrollToTop = true;
  }
  if (state?.encounter !== previous?.encounter) ui.newCards = [];
  if (state?.phase !== 'shop') showShopUpgrades = false;
  if (state?.phase !== 'route') showActMap = false;
  if (godotAutosave && state === ui.run && state?.players.length === 1 && state !== previous) {
    const finished = ['victory', 'defeat', 'duelResult'].includes(state.phase);
    const currentSave = savedRunStatus(localStorage).saved;
    if ((!currentSave || currentSave.state.runId === state.runId) &&
        !writeCheckpoint(finished ? null : savedCheckpoint(state))) {
      ui.error = 'Could not autosave this run in this browser.';
    }
  }
  if (state?.duel) return;
  if (state?.dailyPractice) return;
  if (state?.daily) {
    const saved = writeStorage(localStorage, dailyKey, state);
    if (!recordDailyBest(state) || !saved) ui.error = 'Could not save the daily challenge.';
    return;
  }
  updateRecruitProgress(state);
  unlockRecruits(state);
  unlockCards(state);
  if (state?.players.length === 1 && !ui.room) {
    const next = updateSoloProgress(soloProgress, state);
    if (next.bestLevel !== soloProgress.bestLevel || next.bestTrials !== soloProgress.bestTrials) {
      soloProgress = next;
      writeStorage(localStorage, soloProgressKey, next);
    }
  }
}

function attachRoom(room) {
  ui.stopWatching?.();
  ui.room = room;
  ui.inviteActive = false;
  ui.reconnect = null;
  ui.mode = 'online';
  ui.savedRunOrigin = null;
  ui.savedRecruitSeat = null;
  let latestState = room.state;
  let latestInstance = room.instanceId;
  let deferredRender;
  writeStorage(sessionStorage, roomKey, { code: room.code, token: room.token });
  acceptState(latestState, null);

  function renderRoomUpdate() {
    clearTimeout(deferredRender);
    if (ui.room !== room) return;
    const field = document.activeElement;
    const fight = room.state;
    const editingSetup = !fight && game.contains(field) && field.matches(setupSelect);
    const draggingInSameTurn = fight?.simultaneous && isDragging() && canTakeTurn(fight, room.seat) &&
      game.querySelector('.combat-screen')?.dataset.turn === combatTurn(fight, room.seat);
    if (editingSetup || draggingInSameTurn) {
      // Keep the control mounted during a native selection or a captured drag.
      deferredRender = setTimeout(renderRoomUpdate, 250);
      return;
    }
    render();
  }

  ui.stopWatching = room.watch(() => {
    if (ui.room !== room) return;
    if (room.instanceId !== latestInstance) {
      clearAttackDrag();
      setAimedMove();
      godotAim = null;
      godotRecoveryOpen = false;
      if (latestState?.phase === 'combat') godotDelivery?.('{"active":false,"run_ui":{}}');
      latestInstance = room.instanceId;
      latestState = null;
    }
    acceptState(room.state, latestState);
    latestState = room.state;
    ui.error = '';
    renderRoomUpdate();
  }, (error) => {
    if (ui.room !== room) return;
    if ((waitingForPublicMatch(room) || room.waitingForHost) && isTerminalRoomError(error)) {
      home('online');
      ui.notice = 'The public lobby closed. Find another match to rejoin the queue.';
      render();
      return;
    }
    if (isUnavailableRoomError(error)) {
      ui.stopWatching?.();
      ui.room = null;
      ui.reconnect = { code: room.code, token: room.token };
      ui.error = error.status === 410 ? error.message : '';
      render();
      return;
    }
    ui.error = error.message;
    render();
  });
}

function roomRecoveryForm() {
  return `<details data-view-state="restore-room"><summary>Restore with a private recovery code</summary>
    <p>Player 1 restores the room. Afterward, Player 2 can retry from their original tab.</p>
    <form id="recover-form" class="form-row"><label class="field">Recovery code<textarea name="recoveryCode" data-view-field="restore-code" required></textarea></label><button type="submit" class="button button-secondary" ${ui.pending ? 'disabled' : ''}>Restore room</button></form>
  </details>`;
}

function recoveryControls(room) {
  if (!room || room.seat !== 0 || !room.recoveryCode) return '';
  return `<details data-view-state="private-recovery"><summary>Private room recovery code</summary><p>Save this code somewhere safe after your latest move. If the server restarts, Player 1 can restore the room with it. Anyone with this code can control both seats, so do not share it publicly.</p><label class="field">Recovery code<textarea readonly rows="3" data-view-field="private-code">${escape(room.recoveryCode)}</textarea></label>${button('Copy recovery code', 'copy-recovery')}</details>`;
}

async function runRemote(operation) {
  if (ui.pending) return;
  ui.pending = true;
  render();
  try {
    await operation();
  } catch (error) {
    ui.error = error.message;
  } finally {
    ui.pending = false;
    render();
  }
}

function dispatch(action) {
  const context = momentTools.captureContext();
  if (action.type === 'play') lastCardPlay = { state: ui.room ? ui.room.state : ui.run, index: action.cardIndex };
  if (ui.room) {
    const room = ui.room;
    return runRemote(() => room.act(action, (move) => {
      if (ui.room === room) momentTools.record({ ...move, context });
    }));
  }
  try {
    const previous = ui.run;
    const next = applyAction(previous, action);
    if (['draft', 'camp', 'buy', 'buyPotion', 'removeCard'].includes(action.type) &&
        !advanceManualDecisionSave(localStorage, previous, next, ui.savedRunOrigin ?? 'local')) {
      throw new Error('Could not write this choice to the saved game. Please try again.');
    }
    ui.run = next;
    if (previous.daily && Array.isArray(previous.dailyActions)) ui.run.dailyActions.push(action);
    acceptState(ui.run, previous);
    momentTools.record({ before: previous, action, after: next, context: { ...context, seat: action.player } });
  } catch (error) {
    ui.error = error.message;
  }
  render();
}

function canSaveBattleAndChoose(state) {
  return !ui.room && state?.phase === 'combat' && !state.daily && (!state.duel || state.practiceBot);
}

function savedCheckpoint(state) {
  return {
    version: 1, state, ...(godotAutosave ? { autosave: true } : {}), origin: ui.room?.code ?? ui.savedRunOrigin ?? 'local',
    perks: ui.perks, hardPerks: ui.hardPerks, bossPerks: ui.bossPerks, drafts: ui.drafts,
    recruitSelections: ui.recruitSelections, recruitSeat: ui.room?.seat ?? ui.savedRecruitSeat,
  };
}

document.querySelector('#save-export').addEventListener('click', () => {
  try {
    const data = Object.fromEntries(Object.entries(backupKeys).map(([field, key]) => [field, readStorage(localStorage, key, null)]));
    const active = !ui.room && ui.run && !ui.run.daily ? savedCheckpoint(ui.run) : null;
    if (active && validateSavedRun(active)) data.save = active;
    const backup = { format: 'crittercards-save', version: 1, data };
    backup.data = parseSaveBackup(JSON.stringify(backup));
    const source = JSON.stringify(backup);
    const file = URL.createObjectURL(new Blob([source], { type: 'application/json' }));
    const download = document.createElement('a');
    download.href = file;
    download.download = `crittercards-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.append(download);
    download.click();
    download.remove();
    setTimeout(() => URL.revokeObjectURL(file), 30000);
    backupStatus.textContent = 'Backup exported.';
  } catch (error) {
    backupStatus.textContent = error.message;
  }
});

document.querySelector('#save-import').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (ui.room || ui.reconnect) {
    backupStatus.textContent = 'Leave the online room before importing a backup.';
    return;
  }
  const file = event.currentTarget.elements.file.files[0];
  if (!file) return;
  try {
    if (file.size > backupLimit) throw new Error('This backup is too large.');
    const data = parseSaveBackup(await file.text());
    if (!backupDialog.open || ui.room || ui.reconnect) return;
    if (!confirm('Replace this browser’s collection, progress, and saved runs with the selected backup?')) return;
    restoreSaveBackup(localStorage, backupKeys, data);
    location.reload();
  } catch (error) {
    backupStatus.textContent = error.message;
  }
});

function loadDevRun(state, notice) {
  ui.run = state;
  if (state.players.length !== 1) godotAutosave = false;
  ui.mode = state.players.length === 1 ? 'solo' : 'local';
  ui.savedRunOrigin = null;
  ui.savedRecruitSeat = null;
  ui.scrollToTop = true;
  acceptState(state, null);
  if (!godotAutosave || state.players.length !== 1) {
    if (!writeStorage(localStorage, saveKey, savedCheckpoint(state))) ui.error = 'Could not save the Dev Box change.';
  }
  ui.notice = notice;
  devTools.close();
  render();
}

function encodeBattleCode(state) {
  const bytes = new TextEncoder().encode(JSON.stringify(state));
  return 'CC1-' + btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''));
}

function carryOverDevUnlocks() {
  const oldCollection = readStorage(localStorage, 'dev-box.' + collectionKey, []);
  const oldMutations = readStorage(localStorage, 'dev-box.' + mutationCollectionKey, {});
  if (Array.isArray(oldCollection) && oldCollection.length) {
    const animals = [...new Set([
      ...collection, ...readStorage(localStorage, collectionKey, []),
      ...oldCollection.filter((id) => Object.hasOwn(CRITTERS, id)),
    ])];
    if (writeStorage(localStorage, collectionKey, animals)) animals.forEach((id) => collection.add(id));
  }
  if (Array.isArray(oldMutations.variants) && oldMutations.variants.length) {
    refreshMutationCollection();
    const skins = [...new Set([...variants, ...oldMutations.variants.filter((key) => parseRecruitKey(key)?.mutation)])];
    const equipped = { ...oldMutations.equipped, ...Object.fromEntries(skinPreferences) };
    if (saveMutationCollection({ variants: skins, equipped })) refreshMutationCollection();
  }
  if (localStorage.getItem(saveKey) === null && !godotSoloSaveStatus(localStorage).saved) {
    const { saved } = savedRunStatus({ getItem: (key) => localStorage.getItem('dev-box.' + key) });
    if (saved) writeStorage(localStorage, saveKey, saved);
  }
}

{
  const login = document.querySelector('#dev-login');
  const actions = document.querySelector('#dev-actions');
  devTools.addEventListener('close', () => {
    devUnlocked = false;
    login.reset();
    login.hidden = false;
    actions.hidden = true;
    if (ui.run?.practiceBot) render();
  });
  login.addEventListener('submit', async (event) => {
    event.preventDefault();
    const submit = login.querySelector('button');
    submit.disabled = true;
    devStatus.textContent = '';
    try {
      const response = await fetch('/dev-box/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: login.elements.password.value }),
      });
      if (!response.ok) throw new Error((await response.json()).message);
      if (!devTools.open) return;
      carryOverDevUnlocks();
      devUnlocked = true;
      login.reset();
      login.hidden = true;
      actions.hidden = false;
      const targets = document.querySelector('#dev-effects').elements.target;
      const state = ui.run;
      targets.innerHTML = state?.phase === 'combat' ? [
        ...state.players.filter((player) => player.hp > 0).map((player) =>
          `<option value="player:${player.id}">${escape(CRITTERS[player.critterId].name)} · ${state.practiceBot && player.id === 1 ? 'Bot' : playerName(player.id)}</option>`),
        ...(state.duel ? [] : state.enemies.flatMap((enemy, index) => enemy.hp > 0
          ? [`<option value="enemy:${index}">${escape(enemy.name)} · Rival ${index + 1}</option>`] : [])),
      ].join('') : '<option value="">Start a battle first</option>';
      render();
      actions.querySelector('select').focus();
    } catch (error) {
      devStatus.textContent = error.message;
    } finally {
      submit.disabled = false;
    }
  });
  const unlock = document.querySelector('#dev-unlock');
  unlock.elements.animal.innerHTML = mutationAnimals
    .map((id) => `<option value="${escape(id)}">${escape(CRITTERS[id].name)} · ${escape(CRITTERS[id].animal)}</option>`).join('');
  unlock.elements.mutation.insertAdjacentHTML('beforeend', Object.entries(MUTATIONS)
    .map(([id, { name }]) => `<option value="${escape(id)}">${escape(name)}</option>`).join(''));
  document.querySelector('#dev-unlock-all').addEventListener('click', () => {
    if (!devUnlocked || ui.room || ui.reconnect) return;
    const animals = mutationAnimals;
    const kinds = Object.keys(MUTATIONS);
    if (!writeStorage(localStorage, collectionKey, [...new Set([...collection, ...animals])])) {
      devStatus.textContent = 'This browser could not save the unlocks.';
      return;
    }
    animals.forEach((id) => collection.add(id));
    refreshMutationCollection();
    const skins = animals.flatMap((id) => kinds.map((kind) => recruitKey(id, kind)));
    if (saveMutationCollection({
      variants: [...new Set([...variants, ...skins])],
      equipped: Object.fromEntries(skinPreferences),
    })) {
      skins.forEach((key) => variants.add(key));
      devStatus.textContent = `All ${skins.length} mutations and ${animals.length + 1} animals are unlocked, including Eclipse.`;
    } else {
      devStatus.textContent = 'All animals were unlocked, but this browser could not save the mutations.';
    }
    render();
  });
  unlock.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!devUnlocked || ui.room || ui.reconnect) return;
    const id = unlock.elements.animal.value;
    const mutation = unlock.elements.mutation.value;
    if (!mutationAnimals.includes(id) || (mutation && !Object.hasOwn(MUTATIONS, mutation))) return;
    if (!writeStorage(localStorage, collectionKey, [...new Set([...collection, id])])) {
      devStatus.textContent = 'This browser could not save the unlock.';
      return;
    }
    collection.add(id);
    if (mutation) {
      refreshMutationCollection();
      const key = recruitKey(id, mutation);
      const equipped = { ...Object.fromEntries(skinPreferences), [id]: mutation };
      if (!saveMutationCollection({ variants: [...new Set([...variants, key])], equipped })) {
        devStatus.textContent = 'The animal was unlocked, but this browser could not save the skin.';
        render();
        return;
      }
      variants.add(key);
      skinPreferences.set(id, mutation);
      devStatus.textContent = `${MUTATIONS[mutation].name} ${CRITTERS[id].name} is unlocked and equipped.`;
    } else devStatus.textContent = `${CRITTERS[id].name} is unlocked in Dev Box.`;
    render();
  });
  document.querySelector('#dev-character-selection').addEventListener('click', () => {
    if (!devUnlocked || ui.room || ui.reconnect || ui.run?.daily) return;
    ui.picks = [null, null];
    ui.companions = [null, null];
    ui.pickSeat = 0;
    devTools.close();
    home('solo', true);
  });
  const devJump = document.querySelector('#dev-jump');
  function devCampaign() {
    const existing = ui.run ?? savedRunStatus(localStorage).saved?.state ?? godotSoloSaveStatus(localStorage).saved?.state;
    const run = existing?.practiceBot ? null : existing;
    return { run, shortCampaign: run ? run.shortCampaign === true : true };
  }

  function runDevJump(getDestination) {
    if (!devUnlocked || ui.room || ui.reconnect) return;
    try {
      const { run, shortCampaign } = devCampaign();
      const levels = devCampaignLevels(shortCampaign);
      const settings = getDestination(run, levels);
      const state = jumpDevScene(run ?? createRun(['fox'], Date.now(), undefined, undefined, { shortCampaign }), settings);
      loadDevRun(state, `Dev Box · Level ${levels.indexOf(state.encounter) + 1}`);
    } catch (error) {
      devStatus.textContent = error.message;
    }
  }
  devTools.addEventListener('toggle', () => {
    if (devTools.open) devJump.elements.level.max = devCampaign().shortCampaign ? CAMPAIGN_LEVELS : TRAIL.length;
  });
  devJump.addEventListener('submit', (event) => {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    runDevJump(() => ({
      scene: fields.get('scene'), level: Number(fields.get('level')), round: Number(fields.get('round')),
    }));
  });
  document.querySelector('#dev-quick-jump').addEventListener('click', (event) => {
    const scene = event.target.closest('[data-dev-jump]')?.dataset.devJump;
    if (!scene) return;
    runDevJump((existing, levels) => {
      const current = existing?.encounter ?? 0;
      if (scene === 'mystery') {
        const destination = levels.find((index) => index >= current && hasMysteryRoute(index));
        if (destination === undefined) throw new Error('No Mystery route ahead. Choose an earlier level to revisit one.');
        return { scene, level: levels.indexOf(destination) + 1 };
      }
      const stops = levels.filter((id) => scene === 'merchant' ? MERCHANTS[id] : CAMPS.includes(id));
      const visited = (scene === 'merchant' ? existing?.visitedShops : existing?.visitedCamps) ?? [];
      const destination = stops.find((stop) => stop >= current && !visited.includes(stop));
      if (destination === undefined) throw new Error(`No ${scene} ahead. Choose an earlier level to revisit one.`);
      return { scene, level: levels.indexOf(destination) + 1 };
    });
  });

  const practice = document.querySelector('#dev-practice');
  practice.elements.fighter.innerHTML = Object.values(CRITTERS).filter(({ animal }) => animal)
    .map(({ id, name, animal }) => `<option value="${id}">${escape(name)} · ${escape(animal)}</option>`).join('');
  practice.elements.opponent.innerHTML = '<option value="bot">1v1 bot</option>' +
    [...devPracticeOpponents].map(([name, enemy]) =>
      `<option value="${escape(name)}">${enemy.boss ? 'Boss · ' : ''}${escape(name)}</option>`).join('');
  practice.elements.opponent.selectedIndex = 1;
  practice.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!devUnlocked || ui.room || ui.reconnect) return;
    const fields = new FormData(practice);
    const opponent = fields.get('opponent');
    try {
      const state = createDevPractice({
        fighter: fields.get('fighter'), opponent,
        hp: fields.get('hp') ? Number(fields.get('hp')) : undefined,
        block: Number(fields.get('block')), energy: Number(fields.get('energy')),
      });
      loadDevRun(state, opponent === 'bot' ? 'Dev Box · Practice duel' : 'Dev Box · Practice battle');
    } catch (error) {
      devStatus.textContent = error.message;
    }
  });

  const effects = document.querySelector('#dev-effects');
  effects.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!devUnlocked || ui.room || ui.reconnect || ui.run?.phase !== 'combat') return;
    const state = structuredClone(ui.run);
    const [kind, index] = effects.elements.target.value.split(':');
    const target = (kind === 'player' ? state.players : state.enemies)[Number(index)];
    const effect = effects.elements.effect.value;
    if (!target || !['vulnerable', 'frail', 'poison', 'block'].includes(effect)) return;
    target[effect] = Number(effects.elements.amount.value);
    loadDevRun(state, 'Dev Box · Combat effect applied');
  });

  const replay = document.querySelector('#dev-replay');
  document.querySelector('#dev-copy-battle').addEventListener('click', async () => {
    if (!devUnlocked || ui.room || ui.reconnect) return;
    const matching = battleOpening && ui.run?.runId === battleOpening.runId && ui.run.encounter === battleOpening.encounter;
    const state = matching ? battleOpening : ui.run;
    if (state?.phase !== 'combat') {
      devStatus.textContent = 'Start a battle before copying its code.';
      return;
    }
    const code = encodeBattleCode(state);
    replay.elements.code.value = code;
    try {
      await navigator.clipboard.writeText(code);
      devStatus.textContent = 'Battle code copied.';
    } catch {
      replay.elements.code.select();
      devStatus.textContent = 'Select and copy the battle code.';
    }
  });
  replay.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!devUnlocked || ui.room || ui.reconnect) return;
    try {
      loadDevRun(decodeBattleCode(replay.elements.code.value.trim()), 'Dev Box · Battle replay loaded');
    } catch (error) {
      devStatus.textContent = error.message;
    }
  });

  const checkpointKeys = [collectionKey, mutationCollectionKey, progressKey, cardKey, soloProgressKey, saveKey, godotSoloSaveKey];
  document.querySelector('#dev-save-checkpoint').addEventListener('click', () => {
    if (!devUnlocked || ui.room || ui.reconnect) return;
    try {
      const entries = Object.fromEntries([...checkpointKeys, dailyKey].map((key) => [key, localStorage.getItem(key)]));
      if (ui.run && validateSavedRun(savedCheckpoint(ui.run))) {
        if (godotAutosave) entries[godotSoloSaveKey] = JSON.stringify(ui.run);
        else entries[saveKey] = JSON.stringify(savedCheckpoint(ui.run));
      }
      if (!writeStorage(localStorage, devCheckpointKey, entries)) throw new Error();
      devStatus.textContent = 'Checkpoint saved.';
    } catch {
      devStatus.textContent = 'Could not save a checkpoint in this browser.';
    }
  });
  document.querySelector('#dev-restore-checkpoint').addEventListener('click', () => {
    if (!devUnlocked || ui.room || ui.reconnect) return;
    const entries = readStorage(localStorage, devCheckpointKey, null);
    if (!entries || !checkpointKeys.every((key) => entries[key] === null || typeof entries[key] === 'string')) {
      devStatus.textContent = 'Create a checkpoint first.';
      return;
    }
    if (!confirm('Restore this checkpoint and replace your current collection, progress, and saved runs?')) return;
    const previous = new Map();
    try {
      for (const key of Object.hasOwn(entries, dailyKey) ? [...checkpointKeys, dailyKey] : checkpointKeys) {
        previous.set(key, localStorage.getItem(key));
        if (entries[key] === null) localStorage.removeItem(key);
        else localStorage.setItem(key, entries[key]);
      }
      location.reload();
    } catch {
      for (const [key, value] of previous) {
        try {
          if (value === null) localStorage.removeItem(key);
          else localStorage.setItem(key, value);
        } catch {}
      }
      devStatus.textContent = 'Could not restore the checkpoint in this browser.';
    }
  });
}

function home(mode = 'local', showSetup = mode === 'online', rematch, notice = '') {
  const leavingRun = Boolean(ui.run || ui.room?.state);
  if (leavingRun) {
    ui.picks = [rematch?.critterId ?? null, null];
    ui.companions = [rematch?.companionId ?? null, null];
    ui.pickSeat = 0;
  }
  ui.stopWatching?.();
  godotAutosave = false;
  titlePage = 'title';
  writeStorage(sessionStorage, roomKey, null);
  Object.assign(ui, { room: null, reconnect: null, run: null, mode, showSetup, inviteActive: false, recruits: [], newCards: [], notice, error: '', savedRunOrigin: null, savedRecruitSeat: null });
  const url = new URL(location.href);
  url.searchParams.delete('room');
  history.replaceState(null, '', url);
  ui.scrollToTop = true;
  render();
}

function moveAction(control, target) {
  const player = Number(control.dataset.seat);
  return control.dataset.do === 'play'
    ? { type: 'play', player, cardIndex: Number(control.dataset.index), target }
    : { type: 'companionStrike', player, target };
}

function playCombatMove(control, target) {
  const state = ui.room ? ui.room.state : ui.run;
  const player = Number(control.dataset.seat);
  const cardIndex = Number(control.dataset.index);
  const isCard = control.dataset.do === 'play';
  if (ui.pending || !state || !canTakeTurn(state, player) ||
      control.closest('.combat-screen')?.dataset.turn !== combatTurn(state, player) ||
      (ui.room && ui.room.seat !== player) ||
      (isCard && state.players[player].hand[cardIndex] !== control.dataset.id)) return;
  if (control.hasAttribute('data-aim') && !(state.enemies[target]?.hp > 0)) return;
  ui.error = '';
  ui.notice = '';
  startMusic(state);
  return dispatch(moveAction(control, target));
}

const { clearAttackDrag, setAimedMove, selectTarget, isDragging, aimedControl } = createCombatInput(game, playCombatMove, (control, target) => {
  const state = ui.room?.state ?? ui.run;
  const action = moveAction(control, target);
  const player = state?.players[action.player];
  if (!player || control.closest('.combat-screen')?.dataset.turn !== combatTurn(state, action.player) ||
      (action.type === 'play' && player.hand[action.cardIndex] !== control.dataset.id) ||
      (action.type === 'companionStrike' && player.companionUsed)) return null;
  return damageForecast(state, action.player, action, target);
});

function renderBattleCards(state) {
  const { seat, kind } = battleCardsView;
  const player = state?.phase === 'combat' ? state.players[seat] : null;
  if (!player) {
    battleDeck.close();
    return;
  }
  const { key, label, summary } = battleCardViews[kind];
  const pile = player[key];
  const counts = new Map();
  for (const cardId of pile) counts.set(cardId, (counts.get(cardId) ?? 0) + 1);
  const entries = [...counts];
  if (kind === 'draw') entries.sort(([left], [right]) => CARDS[left].name.localeCompare(CARDS[right].name));
  battleDeckTitle.textContent = `${CRITTERS[player.critterId].name}’s ${label} · ${pile.length} ${pile.length === 1 ? 'card' : 'cards'}`;
  battleDeckSummary.textContent = summary;
  battleDeckCards.innerHTML = entries.length ? entries.map(([cardId, count]) => {
    const card = CARDS[cardId];
    return `<article class="battle-deck-card"><strong>${escape(card.name)}${count > 1 ? ` × ${count}` : ''}</strong><span>${energyBadge(card.cost)} ${escape(card.type)}</span><p>${escape(getCardDescription(state, seat, cardId))}</p></article>`;
  }).join('') : `<p class="muted">This ${label} is empty.</p>`;
}

battleDeck.addEventListener('close', () => {
  if (battleDeck.open) return;
  const { seat, kind } = battleCardsView;
  const trigger = document.querySelector(`[data-do="view-battle-deck"][data-id="${kind}"][data-seat="${seat}"]`);
  const nextFocus = trigger ?? game.querySelector(`[data-pile="${kind}"]`)
    ?? game.querySelector('.combat-info summary')
    ?? game.querySelector('.game-stage button:not(:disabled)');
  nextFocus?.focus({ preventScroll: true });
  battleCardsView = undefined;
});

document.addEventListener('click', async (event) => {
  const control = event.target.closest('[data-do]');
  if (!control || control.disabled) return;
  const { do: action, id } = control.dataset;
  if (action.startsWith('title:')) {
    titlePage = action.slice(6);
    render();
    return;
  }
  const seat = Number(control.dataset.seat);
  const index = Number(control.dataset.index);
  const state = ui.room ? ui.room.state : ui.run;
  if (action === 'view-battle-deck' && state?.phase === 'combat' && state.players[seat] && Object.hasOwn(battleCardViews, id)) {
    clearAttackDrag();
    setAimedMove();
    battleCardsView = { seat, kind: id };
    renderBattleCards(state);
    battleDeck.showModal();
    battleDeck.scrollTop = 0;
    return;
  }
  if (control.hasAttribute('data-aim') || action === 'cancel-aim' || action === 'target') {
    return selectTarget(control, event.detail, index);
  }
  if (action === 'hand-scroll') {
    const hand = game.querySelector('.combat-hand');
    hand.scrollBy({ left: index * hand.clientWidth * .75 });
    return;
  }
  if (action === 'open-soundtrack') { pauseMusic(); return; }
  if (action === 'music') { toggleMusic(state); return; }
  if (action === 'companion-strike' || action === 'play') return playCombatMove(control);
  if (state && game.contains(control)) startMusic(state);
  if (action === 'share-game') { openShare(); return; }
  if (action === 'invite' && ui.room) { openShare(ui.room.code, ui.room.duel); return; }
  if (action === 'shop-talk' && state?.phase === 'shop') {
    shopTalkReply.textContent = 'Good to see you. What’s on your mind?';
    shopTalk.showModal();
    shopTalk.querySelector('[data-do="shop-topic"]').focus();
    return;
  }
  if (action === 'shop-topic' && shopTalk.open && state?.phase === 'shop' && Object.hasOwn(shopTopics, id)) {
    shopTalkReply.textContent = shopTopics[id];
    return;
  }
  if (action === 'title-settings') { showGodotMenu(); return; }
  if (action === 'rules') { tutorial.open(); return; }
  if (action === 'combat-lesson') {
    document.querySelector('#rules[open]')?.close();
    openCombatLesson();
    return;
  }
  if (action === 'whats-new') { document.querySelector('#whats-new').showModal(); return; }
  if (action === 'friends') {
    friendsStatus.textContent = '';
    friendsDialog.showModal();
    if (friendTicket) updateFriends(() => friendProfile(friendTicket));
    return;
  }
  if (action === 'save-backup') {
    backupStatus.textContent = '';
    backupDialog.showModal();
    return;
  }
  if (action === 'check-invite' && ui.inviteActive) {
    ui.inviteDetails = null;
    render();
    return checkInvite();
  }
  if (action === 'manual-room' && ui.inviteActive) {
    ui.joinCode = '';
    return home('online', true);
  }
  if (action === 'join-invite' && ui.inviteActive) {
    return runRemote(async () => {
      try { attachRoom(await joinRoom(invite)); }
      catch (error) {
        if (isTerminalRoomError(error) || error.status === 409) await checkInvite();
        else throw error;
      }
    });
  }
  if (action === 'dev-tools' && devAvailable) {
    if (ui.room || ui.reconnect || state?.daily) {
      ui.error = state?.daily ? 'Return to the title before opening Dev Box.' : 'Leave the online room before opening Dev Box.';
      render();
      return;
    }
    devStatus.textContent = '';
    devTools.showModal();
    control.closest('.game-menu').open = false;
    return;
  }
  if (action === 'toggle-godot-controls' || action === 'retry-godot') {
    godotAim = null;
    if (action === 'toggle-godot-controls') {
      combatControlPreference = !useBrowserCombatControls();
      const menu = control.closest('.game-menu');
      if (menu) menu.open = false;
    }
    if (action === 'retry-godot') {
      godotLoadFailed = false;
      combatControlPreference = false;
      godotDelivery = undefined;
      clearGodotLoadWatch();
      godotFrame.removeAttribute('src');
    }
    render();
    game.querySelector('[data-do="toggle-godot-controls"]')?.focus({ preventScroll: true });
    return;
  }
  if (action === 'mutation-index') { equipRarestStatus.textContent = ''; renderMutationIndex(); mutationIndex.showModal(); return; }
  if (action === 'discard-manual-save') {
    if (ui.pending) return;
    const result = discardManualSave(localStorage, () =>
      confirm('Discard the manual save stored in this browser? The current run and Godot autosave will be kept.'));
    if (result === 'cancelled') return;
    ui.error = result === 'failed' ? 'Could not discard the manual save in this browser.' : '';
    ui.notice = result === 'discarded' ? 'Manual save discarded.' :
      result === 'changed' ? 'The manual save changed in another tab. Review it and try again.' : '';
    const menu = control.closest('.game-menu');
    render();
    if (result === 'discarded' || result === 'unavailable') {
      const next = menu?.querySelector('summary') ?? game.querySelector('[data-do="continue-autosave"], [data-do="solo"]');
      if (menu) menu.open = false;
      next?.focus({ preventScroll: true });
    }
    return;
  }
  ui.error = '';
  ui.notice = '';
  if (action === 'copy-recovery' && ui.room?.seat === 0) {
    try { await navigator.clipboard.writeText(ui.room.recoveryCode); ui.notice = 'Recovery code copied. Keep it private.'; }
    catch { ui.error = 'Could not copy automatically. Select and copy the recovery code instead.'; }
    render();
    return;
  }
  if (action === 'forget-room') { home('online'); return; }
  if (action === 'retry-room' && ui.reconnect) {
    const ticket = ui.reconnect;
    return runRemote(async () => {
      try { attachRoom(await resumeRoom(ticket.code, ticket.token)); }
      catch (error) {
        if (error.status === 404) throw new Error('The room is still unavailable. Ask Player 1 to restore it, then retry.');
        throw error;
      }
    });
  }
  if (action === 'save' || action === 'save-and-choose') {
    const choosing = action === 'save-and-choose';
    if (choosing && (ui.pending || !canSaveBattleAndChoose(state))) return;
    const checkpoint = savedCheckpoint(state);
    if (!validateSavedRun(checkpoint)) {
      ui.error = 'The game cannot be saved at this point. Your previous save is still available.';
      render();
      return;
    }
    if (!confirmSaveReplacement(state)) return;
    try {
      if (!writeCheckpoint(checkpoint)) throw new Error('Could not save');
      if (choosing) {
        home(state.players.length === 1 || state.practiceBot ? 'solo' : 'local', true, undefined, 'Battle saved.');
        game.querySelector('.setup-screen [data-do="continue"]')?.focus({ preventScroll: true });
        return;
      }
      ui.notice = 'Game saved. Open it with Continue saved game.';
      const menu = control.closest('.game-menu');
      if (menu) {
        menu.open = false;
        menu.querySelector('summary').focus({ preventScroll: true });
      }
    } catch {
      ui.error = 'Could not save in this browser. Check browser storage and try again.';
    }
    render();
    return;
  }
  if (action === 'clear-save' || action === 'clear-autosave') {
    const autosave = action === 'clear-autosave';
    if (!(autosave ? godotSoloSaveStatus(localStorage) : savedRunStatus(localStorage)).corrupt) return;
    ui.error = '';
    if (!writeStorage(localStorage, autosave ? godotSoloSaveKey : saveKey, null)) ui.error = 'Could not clear the saved game in this browser.';
    render();
    return;
  }
  if (action === 'continue' || action === 'continue-autosave') {
    const autosave = action === 'continue-autosave';
    const { saved } = autosave ? godotSoloSaveStatus(localStorage) : savedRunStatus(localStorage);
    if (!saved) {
      ui.error = 'This saved game could not be loaded.';
      render();
      return;
    }
    const legacy = godotSoloSaveStatus(localStorage).saved;
    const canonical = savedRunStatus(localStorage).saved;
    if (legacy && canonical && !confirm(`Keep ${savedRunLabel(saved.state)} as your only saved game?`)) return;
    const migrated = migrateCampaignRun(saved.state);
    const converted = migrated !== saved.state && validateSavedRun({ ...saved, state: migrated });
    const loaded = converted ? migrated : saved.state;
    if ((legacy || converted) && !writeCheckpoint({ ...saved, state: loaded, ...(autosave ? { autosave: true } : {}) })) {
      ui.error = 'Could not update the save in this browser.';
      render();
      return;
    }
    ui.stopWatching?.();
    writeStorage(sessionStorage, roomKey, null);
    ui.room = null;
    ui.run = loaded;
    godotAutosave = false;
    ui.mode = saved.state.players.length === 1 ? 'solo' : 'local';
    ui.savedRunOrigin = typeof saved.origin === 'string' ? saved.origin : 'local';
    ui.savedRecruitSeat = saved.recruitSeat ?? null;
    acceptState(ui.run, null);
    Object.assign(ui, savedRewardChoices(saved));
    godotAutosave = autosave || saved.autosave === true;
    ui.scrollToTop = true;
    ui.notice = converted ? 'Saved game moved to the 30-level campaign.' : 'Saved game loaded.';
    startMusic(ui.run);
    render();
    return;
  }
  if (action === 'solo-rematch' && state?.players.length === 1 && ['victory', 'defeat'].includes(state.phase)) {
    return home('solo', true, state.players[0]);
  }
  if (action === 'home' && state && !['victory', 'defeat', 'duelResult'].includes(state.phase) && !confirm('Leave this game and return to the title screen?')) return;
  if (['home', 'local', 'solo', 'leave-queue'].includes(action)) {
    const mode = action === 'solo' ? 'solo' : action === 'leave-queue' ? 'online' : 'local';
    if (mode === 'solo') ui.pickSeat = 0;
    const room = ui.room;
    if (waitingForPublicMatch(room)) {
      return runRemote(async () => {
        try { await room.act({ type: 'cancelMatch' }); }
        catch (error) { if (!isTerminalRoomError(error)) throw error; }
        if (ui.room === room) home(mode, action !== 'home');
      });
    }
    if (action !== 'leave-queue') home(mode, action !== 'home');
    return;
  }
  if (action === 'online') Object.assign(ui, { mode: 'online', showSetup: true, scrollToTop: true });
  if ((action === 'daily' && !state || action === 'daily-restart' && state?.daily) && !ui.room) {
    const date = new Date().toISOString().slice(0, 10);
    const saved = readStorage(localStorage, dailyKey, null);
    recordDailyBest(saved);
    godotAutosave = false;
    ui.mode = 'solo';
    if (action === 'daily' && saved?.daily === date) ui.run = saved;
    else ui.run = { ...createDailyRun(date), dailyActions: [] };
    if (ui.run.encounter >= DAILY_LEVELS) ui.run = { ...ui.run, encounter: DAILY_LEVELS - 1, phase: 'victory' };
    acceptState(ui.run, null);
    startMusic(ui.run);
    render();
    return;
  }
  if (['daily-practice', 'daily-result'].includes(action) && state?.daily && !ui.room) {
    const ranked = readStorage(localStorage, dailyKey, null);
    if (ranked?.daily !== state.daily || !['victory', 'defeat'].includes(ranked.phase)) return;
    ui.run = action === 'daily-practice' ? { ...createDailyRun(ranked.daily), dailyPractice: true } : ranked;
    acceptState(ui.run, null);
    render();
    return;
  }
  if (action === 'daily-board') {
    dailyBoardDialog.showModal();
    showingAllTime = false;
    dailyBoardScore.elements.name.value = readStorage(localStorage, dailyBoardKey, {}).name ?? '';
    loadDailyBoard();
    return;
  }
  if (action === 'share-daily' && state?.daily) {
    try {
      await navigator.clipboard.writeText(dailySummary(state));
      ui.notice = 'Daily result copied.';
    } catch {
      ui.notice = dailySummary(state);
    }
    render();
    return;
  }
  if ((action === 'public-match' || action === 'public-duel') && !ui.room) {
    Object.assign(ui, { mode: 'online', showSetup: true, scrollToTop: true });
    return runRemote(async () => attachRoom(await findPublicMatch({ duel: action === 'public-duel' })));
  }
  if (action === 'seat') ui.pickSeat = seat;
  if (action === 'filter') ui.filter = id;
  if (action === 'favorite-fighter' && collection.has(id)) {
    if (favoriteFighters.has(id)) favoriteFighters.delete(id);
    else favoriteFighters.add(id);
    if (!saveFavorites()) ui.error = 'Could not save the favorite fighter.';
  }
  if (action === 'favorite-equip' && variants.has(recruitKey(id, favoriteSkins.get(id)))) {
    skinPreferences.set(id, favoriteSkins.get(id));
    if (!saveMutationCollection()) ui.error = 'Could not equip the favorite skin.';
  }
  if (action === 'create' || action === 'create-duel') {
    return runRemote(async () => attachRoom(await createRoom(undefined, { duel: action === 'create-duel' })));
  }
  if (action === 'pick') {
    if (ui.room) return dispatch({ type: 'select', critterId: id });
    ui.picks[seat] = id;
    ui.companions[seat] = null;
  }
  if (action === 'pick-companion') {
    if (ui.room) return dispatch({ type: 'companion', companionId: id });
    ui.companions[seat] = id;
  }
  if (action === 'ready' && ui.room) return dispatch({ type: 'deck' });
  if ((action === 'duel-format' || action === 'duel-balance') && ui.room) {
    return dispatch({
      type: 'duelOptions',
      bestOfThree: action === 'duel-format' ? !ui.room.bestOfThree : ui.room.bestOfThree,
      balanced: action === 'duel-balance' ? !ui.room.balanced : ui.room.balanced,
    });
  }
  if (action === 'duel-surrender' && ui.room && state?.phase === 'combat') {
    if (confirm('Surrender this duel?')) return dispatch({ type: 'surrender' });
    return;
  }
  if ((action === 'duel-rematch' || action === 'duel-change-fighter') && state?.phase === 'duelResult') {
    if (ui.room) return dispatch({ type: 'rematch', choice: action === 'duel-rematch' ? 'keep' : 'change' });
    if (state.practiceBot && action === 'duel-rematch') {
      ui.run = createDuel(state.players.map(({ critterId }) => critterId), Date.now());
      ui.run.practiceBot = true;
      acceptState(ui.run, state);
      render();
      return;
    }
  }
  if (action === 'add-bot' && waitingForPublicMatch(ui.room)) return dispatch({ type: 'addBot' });
  if (action === 'accept-human' && ui.room?.humanReady) return dispatch({ type: 'acceptHuman' });
  if (action === 'stop-bot-search' && ui.room?.searchingWithBot) return dispatch({ type: 'stopBotSearch' });
  if (action === 'leave-bot-wait' && ui.room?.waitingForHost) {
    const room = ui.room;
    return runRemote(async () => {
      try { await room.act({ type: 'leaveBotWait' }); }
      finally { if (ui.room === room) home('online'); }
    });
  }
  if (action === 'start') {
    startMusic(state);
    if (ui.room) return dispatch({ type: 'start' });
    ui.savedRunOrigin = null;
    ui.savedRecruitSeat = null;
    const nextRun = createRun(ui.mode === 'solo' ? ui.picks.slice(0, 1) : ui.picks, Date.now(), undefined, ui.mode === 'solo' ? ui.companions.slice(0, 1) : ui.companions, { shortCampaign: true });
    const wantsAutosave = godotMode && ui.mode === 'solo';
    if (wantsAutosave && !confirmSaveReplacement(nextRun)) return;
    if (wantsAutosave && !writeCheckpoint({ version: 1, state: nextRun, autosave: true, origin: 'local' })) {
      ui.error = 'Could not create the autosave.';
      render();
      return;
    }
    godotAutosave = wantsAutosave;
    ui.run = nextRun;
    acceptState(ui.run, null);
  }
  if (action === 'shop-upgrades') {
    showShopUpgrades = !showShopUpgrades;
    render();
    return;
  }
  if (action === 'route') return dispatch({ type: 'route', player: 0, routeId: id });
  if (action === 'buy') return dispatch({ type: 'buy', player: seat, cardId: id });
  if (action === 'buy-potion') return dispatch({ type: 'buyPotion', player: seat, potionId: id });
  if (action === 'use-potion') {
    const pouch = control.closest('.combat-potions');
    pouch.open = false;
    pouch.querySelector('summary').focus({ preventScroll: true });
    return dispatch({ type: 'usePotion', player: seat, potionIndex: index });
  }
  if (action === 'shop-remove') return dispatch({ type: 'removeCard', player: seat, cardIndex: index });
  if (action === 'camp-heal') return dispatch({ type: 'camp', player: seat, choice: 'heal' });
  if (action === 'camp-upgrade') return dispatch({ type: 'camp', player: seat, choice: 'upgrade', cardIndex: index });
  if (action === 'camp-remove') return dispatch({ type: 'camp', player: seat, choice: 'remove', cardIndex: index });
  if (action === 'leave-shop') return dispatch({ type: 'leaveShop', player: 0 });
  if (action === 'end') return dispatch({ type: 'endTurn', player: seat });
  if (action === 'perk') ui.perks[seat] = id;
  if (action === 'hard-perk') ui.hardPerks[seat] = id;
  if (action === 'boss-perk') ui.bossPerks[seat] = id;
  if (action === 'draft-pick') ui.drafts[seat] = id;
  if (action === 'recruit-pick' && availableRecruits(state, seat).includes(id)) {
    ui.recruitSelections[seat] = ui.recruitSelections[seat] === id ? null : id;
  }
  if (action === 'draft') {
    const selected = ui.recruitSelections[seat];
    const recruit = availableRecruits(state, seat).includes(selected) ? parseRecruitKey(selected) : null;
    return dispatch({
      type: 'draft', player: seat, cardId: ui.drafts[seat] === 'skip' ? null : ui.drafts[seat],
      perkId: ui.perks[seat], hardPerkId: ui.hardPerks[seat], bossPerkId: ui.bossPerks[seat],
      recruitId: recruit?.id ?? null, recruitMutation: recruit?.mutation ?? null,
    });
  }
  render();
});

game.addEventListener('submit', (event) => {
  if (event.target.id === 'recover-form') {
    event.preventDefault();
    const recoveryCode = new FormData(event.target).get('recoveryCode');
    ui.error = '';
    return runRemote(async () => attachRoom(await recoverRoom(recoveryCode)));
  }
  if (event.target.id !== 'join-form') return;
  event.preventDefault();
  ui.joinCode = new FormData(event.target).get('code').trim().toUpperCase();
  ui.error = '';
  runRemote(async () => attachRoom(await joinRoom(ui.joinCode)));
});

game.addEventListener('input', (event) => {
  if (event.target.name === 'code') ui.joinCode = event.target.value;
});

game.addEventListener('change', (event) => {
  const field = event.target;
  if (Object.hasOwn(field.dataset, 'companionSeat')) {
    const seat = Number(field.dataset.companionSeat);
    if (!field.value) return;
    if (ui.room) return dispatch({ type: 'companion', companionId: field.value });
    ui.companions[seat] = field.value;
    render();
    return;
  }

});

game.addEventListener('toggle', (event) => {
  if (event.target.matches('.deck-library')) ui.showLibrary = event.target.open;
  if (event.target.matches('.creature-library')) ui.showCreatures = event.target.open;
}, true);

game.addEventListener('error', (event) => {
  const photo = event.target;
  if (photo.tagName !== 'IMG' || !photo.nextElementSibling?.classList.contains('art-fallback')) return;
  photo.hidden = true;
  photo.nextElementSibling.hidden = false;
}, true);

render();
const savedRoom = readStorage(sessionStorage, roomKey, null);
if (invite) checkInvite();
const { saved: availableSave, corrupt: corruptSave } = savedRunStatus(localStorage);
if (!invite && !savedRoom && !tutorial.seen() &&
    !(godotMode && readStorage(localStorage, godotSoloSaveKey, null)) &&
    !availableSave && !corruptSave && !readStorage(localStorage, collectionKey, null)) {
  tutorial.open();
}
if (savedRoom && (!invite || invite === savedRoom.code)) {
  runRemote(async () => {
    try { attachRoom(await resumeRoom(savedRoom.code, savedRoom.token)); }
    catch (error) {
      if (isUnavailableRoomError(error)) {
        ui.reconnect = savedRoom;
        ui.mode = 'online';
        ui.error = error.status === 410 ? error.message : '';
        return;
      }
      if (!isTerminalRoomError(error)) {
        throw new Error('Could not reconnect to your room. Reload this page to retry.', { cause: error });
      }
      writeStorage(sessionStorage, roomKey, null);
      throw error;
    }
  });
}
