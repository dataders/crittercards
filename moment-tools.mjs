import { createMoment, momentNoteLimit, supportsMomentState } from './moments.mjs';

export function installMomentTools({ getState, getContext }) {
  const mount = document.querySelector('.game-menu-panel, .header-tools');
  const frame = document.querySelector('#godot-battle, #combat');
  const stylesheet = document.createElement('link');
  stylesheet.rel = 'stylesheet';
  stylesheet.href = '/moment-tools.css';
  document.head.append(stylesheet);

  const flag = document.createElement('button');
  flag.id = 'flag-moment';
  flag.type = 'button';
  flag.className = 'button button-secondary';
  flag.textContent = 'Flag this moment';
  flag.setAttribute('aria-haspopup', 'dialog');
  flag.hidden = true;
  mount.prepend(flag);

  const dialog = document.createElement('dialog');
  dialog.id = 'moment-dialog';
  dialog.setAttribute('aria-labelledby', 'moment-title');
  dialog.innerHTML = `
    <form class="moment-form">
      <h2 id="moment-title" tabindex="-1" autofocus>Flag this moment</h2>
      <p id="moment-summary"></p>
      <label for="moment-note">What did you expect? <span>(optional)</span></label>
      <textarea id="moment-note" rows="3" maxlength="${momentNoteLimit}" placeholder="I meant to hit the other rival."></textarea>
      <p id="moment-status" role="status"></p>
      <div class="moment-actions">
        <button type="submit" class="button button-primary">Download report</button>
        <button type="button" class="button button-ghost" id="moment-close">Back to game</button>
      </div>
    </form>`;
  document.body.append(dialog);

  const menu = flag.closest('.game-menu');
  const form = dialog.querySelector('form');
  const summary = dialog.querySelector('#moment-summary');
  const note = dialog.querySelector('textarea');
  const status = dialog.querySelector('[role="status"]');
  const download = form.querySelector('[type="submit"]');
  let build;
  fetch('/api/build', { cache: 'no-store' }).then((response) => response.ok ? response.json() : null)
    .then((metadata) => { if (typeof metadata?.build === 'string') build = metadata.build; })
    .catch(() => {});
  let input;
  let lastMove;
  let lastState;
  let draft;

  function observeInput(surface) {
    surface?.addEventListener('pointerdown', (event) => {
      if (['mouse', 'touch', 'pen'].includes(event.pointerType)) input = event.pointerType;
    }, { capture: true, passive: true });
    surface?.addEventListener('keydown', () => { input = 'keyboard'; }, true);
  }

  observeInput(document.querySelector('#game, #controls'));
  if (frame) {
    // Events inside the Godot canvas do not bubble into its parent document.
    frame.addEventListener('load', () => observeInput(frame.contentDocument));
    observeInput(frame.contentDocument);
  }

  function captureContext() {
    return { ...getContext(), viewport: { width: window.innerWidth, height: window.innerHeight }, input, build };
  }

  function clear() {
    lastMove = null;
    lastState = null;
  }

  function record({ before, action, after, context = captureContext() }) {
    clear();
    if (!supportsMomentState(before) || !supportsMomentState(after)) return;
    try {
      lastMove = createMoment({ before, action, after, context });
      lastState = after;
    } catch {
      // A capture failure must leave gameplay available. Flagging can still save the current scene.
    }
  }

  function sync() {
    const state = getState();
    flag.hidden = !supportsMomentState(state);
    if (lastMove && state !== lastState) {
      // Room refreshes can replace a state with a new, equivalent object.
      if (state && JSON.stringify(state) === JSON.stringify(lastState)) lastState = state;
      else clear();
    }
  }

  flag.addEventListener('click', () => {
    sync();
    if (flag.hidden) return;
    note.value = '';
    status.textContent = '';
    try {
      draft = lastMove || createMoment({ before: getState(), context: captureContext() });
      summary.textContent = lastMove
        ? 'Your report includes the game state before and after your last move. Download it to share with a developer.'
        : 'Your report includes the current game state. Download it to share with a developer.';
      download.disabled = false;
    } catch (error) {
      draft = null;
      summary.textContent = 'The game could not capture this moment.';
      status.textContent = error.message;
      download.disabled = true;
    }
    dialog.showModal();
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!draft) return;
    try {
      const report = createMoment({ ...draft, note: note.value.trim() });
      const blob = new Blob([JSON.stringify(report)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'crittercards-moment-' + new Date().toISOString().replaceAll(':', '-') + '.json';
      dialog.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      status.textContent = 'Report download started.';
    } catch {
      status.textContent = 'The download could not start. Try downloading the report again.';
    }
  });

  dialog.querySelector('#moment-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    draft = null;
    if (menu) {
      menu.open = false;
      const focus = frame && !frame.hidden ? frame : menu.querySelector('summary');
      focus?.focus({ preventScroll: true });
    }
  });
  return { record, clear, sync, captureContext };
}
