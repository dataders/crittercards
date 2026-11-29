import { CARDS, CRITTERS, trailPosition } from './data.mjs';
import { buildCombatUI, buildRunUI } from './godot-models.mjs';
import { watchGodotLoad } from './godot-loader.mjs';
import { momentLimit, parseMoment, stepMoment } from './moments.mjs';
import { combat } from './views.mjs';

const element = (id) => document.getElementById(id);
const classic = element('classic');
const native = element('native');
const screen = element('screen');
const supportedScenes = new Set(['combat', 'route', 'shop', 'camp', 'reward']);
let report, model, deliver, stopWatch, requestId = 0;
let viewport = { width: 960, height: 640 };

function fitScreen() {
  if (screen.hidden) return;
  const width = Math.min(viewport.width, 3840);
  const height = Math.min(viewport.height, 2160);
  screen.style.width = width + 'px';
  const scale = Math.min(1, screen.clientWidth / width);
  screen.style.height = Math.ceil(height * scale) + 'px';
  for (const frame of [native, classic]) {
    frame.style.width = width + 'px';
    frame.style.height = height + 'px';
    frame.style.transform = 'scale(' + scale + ')';
  }
}
new ResizeObserver(fitScreen).observe(document.querySelector('main'));

window.crittercardsGodot = {
  attachView(callback) {
    stopWatch?.();
    deliver = callback;
    if (model && !native.hidden) {
      deliver(JSON.stringify(model));
      element('scene-status').textContent = '';
    }
  },
  input() {},
  dragForecast() { return ''; },
};

function showNative() {
  native.hidden = false;
  if (deliver) return deliver(JSON.stringify(model));
  element('scene-status').textContent = 'Loading the Godot scene…';
  if (native.hasAttribute('src')) return;
  stopWatch = watchGodotLoad(native, {
    onSlow() {
      if (!native.hidden) element('scene-status').textContent = 'Godot is still loading. The recorded game state is available below.';
    },
    onFailure() {
      if (!native.hidden) {
        screen.hidden = true;
        element('scene-status').textContent = 'Godot could not load on this device. The recorded game state is available below.';
      }
      native.removeAttribute('src');
    },
  });
  native.src = '/godot-preview/';
}

// Only copy presentation markup into the scriptless frame. Keep asset URLs local.
function classicScene(state, room) {
  const template = document.createElement('template');
  template.innerHTML = combat(state, { room, newCards: [], pending: false });
  const allowed = new Set('ARTICLE B BR BUTTON DD DETAILS DIV DL DT H1 H2 H3 HEADER IMG LI OL P PROGRESS SECTION SMALL SPAN STRONG SUMMARY'.split(' '));
  for (const node of template.content.querySelectorAll('*')) {
    if (!allowed.has(node.tagName) || node.namespaceURI !== 'http://www.w3.org/1999/xhtml') {
      node.remove();
      continue;
    }
    for (const { name, value } of [...node.attributes]) {
      if (/^(class|id|hidden|disabled|value|max|title|alt|height|width|role|aria-[\w-]+|data-[\w-]+)$/.test(name)) continue;
      if (name === 'src' && node.tagName === 'IMG' && /^assets\/(?:glitched\/)?[\w-]+\.webp$/.test(value)) continue;
      if (name === 'style' && /^width:\s*[\d.]+%$/.test(value)) continue;
      node.removeAttribute(name);
    }
  }
  const area = ['hollow', 'canopy', 'court'][trailPosition(state.encounter).actIndex] ?? 'hollow';
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${location.origin}/assets/; style-src ${location.origin}/styles.css 'unsafe-inline'; base-uri 'none'; form-action 'none'">
    <link rel="stylesheet" href="/styles.css"><body data-battle-area="${area}"><div class="app-shell"><main class="game-main">
    <div class="game-stage" data-scene="combat">${template.innerHTML}</div></main></div></body>`;
}

function actionSummary({ before, action }) {
  if (!action) return 'Snapshot captured without a move.';
  const player = before.players[action.player];
  const actor = CRITTERS[player?.critterId]?.name ?? 'Player ' + (action.player + 1);
  const card = CARDS[player?.hand?.[action.cardIndex]]?.name;
  const target = before.enemies?.[action.target]?.name;
  if (action.type === 'play' && card) return actor + ' played ' + card + (target ? ' on ' + target : '') + '.';
  if (action.type === 'companionStrike') return actor + ' used a companion move' + (target ? ' on ' + target : '') + '.';
  if (action.type === 'endTurn') return actor + ' ended their turn.';
  return actor + ' · ' + action.type;
}

function addSummary(text) {
  const p = document.createElement('p');
  p.textContent = text;
  element('summary').append(p);
}

function viewSeat(state, context, position) {
  if (context.mode === 'shared' && position !== 'before') {
    if (state.phase === 'combat') return state.activePlayer;
    const choices = state.phase === 'camp' ? state.campChoices : state.phase === 'reward' ? state.rewardPicks : null;
    if (choices) return Math.max(0, choices.findIndex((choice) => !choice));
  }
  return state.players[context.seat] ? context.seat : (state.activePlayer ?? 0);
}

function showPosition(state, position) {
  element('position').textContent = { before: report.action ? 'Before move' : 'Flagged position',
    step: 'Replayed result', recorded: 'Recorded result' }[position];
  for (const id of ['before', 'step', 'recorded']) element(id).setAttribute('aria-pressed', String(id === position));
  element('state').textContent = JSON.stringify(state, null, 2);
  element('scene-status').textContent = '';
  element('summary').replaceChildren();
  classic.hidden = native.hidden = screen.hidden = true;
  model = null;
  const { context } = report;
  const seat = viewSeat(state, context, position);
  const player = state.players[seat];
  addSummary(state.players.map((p) => CRITTERS[p.critterId].name + ' · ' + p.hp + '/' + p.maxHp + ' HP').join('   /   '));
  if (state.phase === 'combat') {
    addSummary('Hand · ' + (player.hand.map((id) => CARDS[id].name).join(', ') || 'Empty'));
    addSummary('Rivals · ' + state.enemies.map((enemy) => enemy.name + ' (' + enemy.hp + ' HP)').join(', '));
  }
  if (state.log?.length) addSummary(state.log[0]);
  if (!supportedScenes.has(state.phase)) {
    addSummary('Phase · ' + state.phase);
    return;
  }
  if (context.client !== 'godot' && state.phase === 'combat') {
    classic.srcdoc = classicScene(state, context.mode === 'room' ? { seat } : null);
    classic.hidden = screen.hidden = false;
  } else {
    const run = buildRunUI(state, { seat, sharedScreen: context.mode === 'shared' });
    if (context.client === 'godot') {
      model = { ...buildCombatUI(state, { seat, reducedMotion: true,
        compact: viewport.width <= 608 || (viewport.width <= 960 && viewport.height <= 512) }), run_ui: run };
      screen.hidden = false;
      fitScreen();
      showNative();
    } else {
      addSummary([run.title, run.subtitle].filter(Boolean).join(' · '));
      for (const group of run.groups) addSummary([group.title, ...group.options.map((o) => o.label)].filter(Boolean).join(' · '));
      for (const field of run.fields) addSummary(field.label + ' · ' + field.options.map((o) => o.label).join(', '));
    }
  }
  fitScreen();
}

function render(state, position) {
  try { showPosition(state, position); }
  catch {
    screen.hidden = true;
    element('scene-status').textContent = 'This position could not be drawn. Inspect the game state below.';
  }
}

element('report').addEventListener('change', async (event) => {
  const id = ++requestId;
  const [file] = event.target.files;
  report = null;
  element('review').hidden = true;
  element('status').textContent = '';
  if (!file) return;
  try {
    if (file.size > momentLimit) throw new Error('This moment file is too large.');
    const contents = await file.text();
    if (id !== requestId) return;
    report = parseMoment(contents);
    const { context, note, action } = report;
    viewport = context.viewport ?? { width: 960, height: 640 };
    element('context').textContent = [context.client, context.mode, Number.isInteger(context.seat) && 'Player ' + (context.seat + 1),
      context.input, context.viewport && viewport.width + ' × ' + viewport.height, context.build && 'Build ' + context.build].filter(Boolean).join(' · ');
    element('note').textContent = note;
    element('note').hidden = !note;
    element('action').textContent = actionSummary(report);
    element('command').textContent = action ? JSON.stringify(action, null, 2) : 'No action recorded';
    element('steps').hidden = !action;
    element('review').hidden = false;
    render(report.before, 'before');
  } catch (error) {
    if (id === requestId) element('status').textContent = error.message;
  }
});
element('before').addEventListener('click', () => {
  element('status').textContent = '';
  render(report.before, 'before');
});
element('recorded').addEventListener('click', () => {
  element('status').textContent = '';
  render(report.after, 'recorded');
});
element('step').addEventListener('click', () => {
  try {
    const next = stepMoment(report);
    render(next, 'step');
    element('status').textContent = 'Replay matches the recorded result.';
  } catch (error) {
    render(report.before, 'before');
    element('status').textContent = 'Replay failed. ' + error.message;
  }
});
