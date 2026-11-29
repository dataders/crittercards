import { createDevPractice, decodeBattleCode, devCampaignLevels, devPracticeOpponents, jumpDevScene } from './dev-box.mjs';
import { CRITTERS, TRAIL, MERCHANTS, CAMPS, createRun } from './game.mjs';
import { MUTATIONS, mutationAnimals, parseRecruitKey, recruitKey, hasMysteryRoute, CAMPAIGN_LEVELS } from './data.mjs';
import { readStorage, writeStorage, godotSoloSaveKey, godotSoloSaveStatus, savedRunStatus, saveKey, validateSavedRun } from './storage.mjs';
import { escape, playerName } from './views.mjs';

const devCheckpointKey = 'crittercards.dev-checkpoint.v1';

export function mountDevControls({
  ui, devTools, devStatus, render, home, loadDevRun, savedCheckpoint, getBattleOpening, isAutosaving,
  collection, variants, skinPreferences, saveMutationCollection, refreshMutationCollection, backupKeys, dailyKey,
  onCommand,
}) {
  const { collection: collectionKey, mutations: mutationCollectionKey, progress: progressKey,
    cards: cardKey, soloProgress: soloProgressKey } = backupKeys;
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

  carryOverDevUnlocks();
  const targets = document.querySelector('#dev-effects').elements.target;
  const state = ui.run;
  targets.innerHTML = state?.phase === 'combat' ? [
    ...state.players.filter((player) => player.hp > 0).map((player) =>
      `<option value="player:${player.id}">${escape(CRITTERS[player.critterId].name)} · ${state.practiceBot && player.id === 1 ? 'Bot' : playerName(player.id)}</option>`),
    ...(state.duel ? [] : state.enemies.flatMap((enemy, index) => enemy.hp > 0
      ? [`<option value="enemy:${index}">${escape(enemy.name)} · Rival ${index + 1}</option>`] : [])),
  ].join('') : '<option value="">Start a battle first</option>';
  const unlock = document.querySelector('#dev-unlock');
  unlock.elements.animal.innerHTML = mutationAnimals
    .map((id) => `<option value="${escape(id)}">${escape(CRITTERS[id].name)} · ${escape(CRITTERS[id].animal)}</option>`).join('');
  unlock.elements.mutation.insertAdjacentHTML('beforeend', Object.entries(MUTATIONS)
    .map(([id, { name }]) => `<option value="${escape(id)}">${escape(name)}</option>`).join(''));
  onCommand(document.querySelector('#dev-unlock-all'), 'click', () => {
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
  onCommand(unlock, 'submit', () => {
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
  onCommand(document.querySelector('#dev-character-selection'), 'click', () => {
    if (ui.run?.daily) return;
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
  devJump.elements.level.max = devCampaign().shortCampaign ? CAMPAIGN_LEVELS : TRAIL.length;
  onCommand(devJump, 'submit', () => {
    const fields = new FormData(devJump);
    runDevJump(() => ({
      scene: fields.get('scene'), level: Number(fields.get('level')), round: Number(fields.get('round')),
    }));
  });
  onCommand(document.querySelector('#dev-quick-jump'), 'click', (event) => {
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
  onCommand(practice, 'submit', () => {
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
  onCommand(effects, 'submit', () => {
    if (ui.run?.phase !== 'combat') return;
    const state = structuredClone(ui.run);
    const [kind, index] = effects.elements.target.value.split(':');
    const target = (kind === 'player' ? state.players : state.enemies)[Number(index)];
    const effect = effects.elements.effect.value;
    if (!target || !['vulnerable', 'frail', 'poison', 'block'].includes(effect)) return;
    target[effect] = Number(effects.elements.amount.value);
    loadDevRun(state, 'Dev Box · Combat effect applied');
  });

  const replay = document.querySelector('#dev-replay');
  onCommand(document.querySelector('#dev-copy-battle'), 'click', async () => {
    const battleOpening = getBattleOpening();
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
  onCommand(replay, 'submit', () => {
    try {
      loadDevRun(decodeBattleCode(replay.elements.code.value.trim()), 'Dev Box · Battle replay loaded');
    } catch (error) {
      devStatus.textContent = error.message;
    }
  });

  const checkpointKeys = [collectionKey, mutationCollectionKey, progressKey, cardKey, soloProgressKey, saveKey, godotSoloSaveKey];
  onCommand(document.querySelector('#dev-save-checkpoint'), 'click', () => {
    try {
      const entries = Object.fromEntries([...checkpointKeys, dailyKey].map((key) => [key, localStorage.getItem(key)]));
      if (ui.run && validateSavedRun(savedCheckpoint(ui.run))) {
        if (isAutosaving()) entries[godotSoloSaveKey] = JSON.stringify(ui.run);
        else entries[saveKey] = JSON.stringify(savedCheckpoint(ui.run));
      }
      if (!writeStorage(localStorage, devCheckpointKey, entries)) throw new Error();
      devStatus.textContent = 'Checkpoint saved.';
    } catch {
      devStatus.textContent = 'Could not save a checkpoint in this browser.';
    }
  });
  onCommand(document.querySelector('#dev-restore-checkpoint'), 'click', () => {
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
