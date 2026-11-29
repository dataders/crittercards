import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { createDevPractice, decodeBattleCode, devCampaignLevels, devPracticeOpponents, jumpDevScene } from '../dev-box.mjs';
import { applyAction, CAMPS, CRITTERS, createRun, MERCHANTS, trailPosition } from '../game.mjs';
import { hasMysteryRoute, starterCritterIds } from '../data.mjs';

try {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      actions: { type: 'string' },
      'battle-code': { type: 'string' },
      list: { type: 'boolean' },
      help: { type: 'boolean' },
    },
  });
  if (values.help) {
    console.log(`Usage: node scripts/dev-box.mjs ['scene=boss&level=4&seed=42'] [--actions actions.json]
       node scripts/dev-box.mjs --battle-code opening.txt [--actions actions.json]
       node scripts/dev-box.mjs --list ['campaign=full']

Jump settings: scene (combat, route, boss, merchant, mystery, camp, reward), level, round,
seed, campaign (short or full), fighter, gold (nonnegative integer, defaults to 0).
Other defaults: combat, 1, 1, 42, short, fox.
Practice settings: opponent (exact name or bot), fighter, seed, hp, energy, block.
Use scene=character to list the selectable starter roster before starting a run.
Use --list to discover opponents and special levels. Output is JSON.`);
  } else {
    if (positionals.length > 1) throw new Error('Pass settings as one quoted URL query string.');
    const battleCode = values['battle-code'];
    if (battleCode !== undefined && (values.list || positionals.length)) {
      throw new Error('--battle-code takes the place of scenario settings.');
    }
    const params = new URLSearchParams(positionals[0]);
    const practice = params.has('opponent');
    const characterSelection = params.get('scene') === 'character' && !values.list && !practice;
    const allowed = values.list ? ['campaign'] : characterSelection ? ['scene'] : practice
      ? ['opponent', 'fighter', 'seed', 'hp', 'energy', 'block']
      : ['scene', 'level', 'round', 'seed', 'campaign', 'fighter', 'gold'];
    const settings = {};
    for (const [key, value] of params) {
      if (!allowed.includes(key) || value === '' || Object.hasOwn(settings, key)) {
        throw new Error(`Invalid or repeated setting: ${key}.`);
      }
      settings[key] = value;
    }
    const campaign = settings.campaign ?? 'short';
    if (!['short', 'full'].includes(campaign)) throw new Error('Choose campaign=short or campaign=full.');
    const shortCampaign = campaign === 'short';
    if (values.list) {
      if (values.actions !== undefined) throw new Error('--actions requires a scenario.');
      const levels = devCampaignLevels(shortCampaign);
      const matchingLevels = (matches) => levels.flatMap((id, index) => matches(id) ? [index + 1] : []);
      console.log(JSON.stringify({
        campaign, levels: levels.length,
        boss: matchingLevels((id) => trailPosition(id).bossLevel),
        camp: matchingLevels((id) => CAMPS.includes(id)),
        merchant: matchingLevels((id) => Object.hasOwn(MERCHANTS, id)),
        mystery: matchingLevels(hasMysteryRoute),
        opponents: ['bot', ...devPracticeOpponents.keys()],
      }, null, 2));
    } else if (characterSelection) {
      if (values.actions !== undefined) throw new Error('Choose a fighter and run scene before replaying actions.');
      console.log(JSON.stringify({
        phase: 'characterSelection',
        fighters: starterCritterIds.map((id) => ({ id, name: CRITTERS[id].name })),
      }, null, 2));
    } else {
      for (const key of ['seed', 'level', 'round', 'hp', 'energy', 'block', 'gold']) {
        if (!Object.hasOwn(settings, key)) continue;
        const value = Number(settings[key]);
        if (!/^\d+$/.test(settings[key]) || !Number.isSafeInteger(value)) {
          throw new Error(`Choose a nonnegative integer for ${key}.`);
        }
        settings[key] = value;
      }
      const seed = settings.seed ?? 42;
      if (seed > 0xffffffff) throw new Error('Choose a seed from 0 to 4294967295.');
      let state;
      if (battleCode !== undefined) {
        state = decodeBattleCode((await readFile(battleCode, 'utf8')).trim());
      } else if (practice) {
        state = createDevPractice({ ...settings, seed });
      } else {
        const run = createRun([settings.fighter ?? 'fox'], seed, undefined, undefined, { shortCampaign });
        run.gold = settings.gold ?? run.gold;
        state = jumpDevScene(run, settings);
      }
      if (values.actions !== undefined) {
        const actions = JSON.parse(await readFile(values.actions, 'utf8'));
        if (!Array.isArray(actions)) throw new Error('The action file must contain a JSON array.');
        for (const [index, action] of actions.entries()) {
          try {
            state = applyAction(state, action);
          } catch (error) {
            throw new Error(`Action ${index + 1}: ${error.message}`);
          }
        }
      }
      console.log(JSON.stringify(state, null, 2));
    }
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
