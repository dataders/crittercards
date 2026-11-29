import { readStorage, writeStorage } from './storage.mjs';

const godotPictures = {
  'choose-team': [1134, 374, 'The Godot character picker shows the four cousins, Ember, Pip, and the unrecruited animals collection.'],
  'build-deck': [486, 562, 'The Godot draw pile lists the remaining cards by name, with their counts and effects.'],
  'choose-path': [768, 148, 'The Godot trail offers The Toll Gate, The Briar Detour, and a Mystery route.'],
  'play-turn': [507, 248, 'The Godot combat hand shows three energy, five cards, and the End turn button.'],
  'types-effects': [400, 170, 'Godot shows Ironhide and Ratchet with their portraits, health, and planned damage.'],
  'grow-save': [830, 105, 'The Godot Elite reward screen offers a card, a level perk, and a Hard route perk.'],
};

export function createTutorial({ storageKey, returnFocus, godot = false }) {
  function picture(id, width, height, alt, lazy = true) {
    const source = godot ? `godot/${id}.jpg` : `${id}.webp`;
    const [imageWidth, imageHeight, description] = godot ? godotPictures[id] : [width, height, alt];
    return `<img src="/assets/tutorial/${source}" width="${imageWidth}" height="${imageHeight}" alt="${description}"${lazy ? ' loading="lazy"' : ''}>`;
  }

  document.body.insertAdjacentHTML('beforeend', `
  <dialog id="rules" aria-labelledby="rules-title" aria-describedby="tutorial-progress">
    <div class="lobby-panel tutorial">
      <div class="tutorial-top"><span class="eyebrow">The Hollow Trail</span><span id="tutorial-progress" class="muted" aria-live="polite"></span></div>
      <div class="tutorial-heading">
        <h2 id="rules-title" tabindex="-1">How to play</h2>
        <button class="button button-secondary tutorial-narrator" type="button" data-tutorial-narrate hidden>
          <img src="/assets/hare.webp" alt="" width="32" height="32">
          <span><small>Pip the hare</small><span data-narration-label>Read aloud</span></span>
        </button>
        <p class="tutorial-narration-status muted" role="status" hidden></p>
      </div>
      <div class="tutorial-content" role="region" aria-label="Tutorial lesson" aria-live="polite" tabindex="0">
        <section data-tutorial-step>
          <h3>Choose your team</h3>
          <div class="tutorial-lesson">
            <figure class="tutorial-visual">
              <button class="tutorial-enlarge" type="button" data-enlarge-picture aria-haspopup="dialog" aria-controls="tutorial-picture">
                ${picture('choose-team', 990, 659, 'The character screen shows play modes and portrait cards for the four cousins.', false)}
                <span>Enlarge picture</span>
              </button>
              <figcaption>Choose a play mode, then pick a character.</figcaption>
            </figure>
            <div class="tutorial-copy">
              <p><strong>Quick start.</strong> Pick a character and begin the trail. Choose a fight, select a rival, play your cards, then end your turn.</p>
              <p>Choose <strong>Single player</strong> for one character, or <strong>Share a screen</strong> for two. To play on separate screens, find a public match or share a private room code.</p>
              <p>Pick a cousin or a woodland familiar. Each cousin also chooses a recruited animal companion. Each animal has a special ability it can use for free once per turn, using its own type. Other woodland creatures can be recruited as you play.</p>
            </div>
          </div>
        </section>
        <section data-tutorial-step hidden>
          <h3>Build a deck</h3>
          <div class="tutorial-lesson">
            <figure class="tutorial-visual">
              <button class="tutorial-enlarge" type="button" data-enlarge-picture aria-haspopup="dialog" aria-controls="tutorial-picture">
                ${picture('build-deck', 990, 836, 'The expanded starting deck shows Ember’s signature and shared starter cards.')}
                <span>Enlarge picture</span>
              </button>
              <figcaption>${godot ? 'Tap the draw pile in combat to see the cards still available to draw.' : "Review your shared basics and character cards before starting."}</figcaption>
            </figure>
            <div class="tutorial-copy">
              <p>Each character starts with 15 cards. Everyone shares 12 basics, including Claw Strike and Hold Fast. The other three cards suit your character, including their signature moves.</p>
              <p>${godot ? 'Open <strong>Review starting deck</strong> in single player. Choose <strong>Begin the trail</strong> when you’re ready. In online rooms, both players confirm their decks first.' : "In single player, open <strong>Review starting deck</strong> to see your cards. Choose <strong>Begin the trail</strong> when you’re ready."} You can change your deck during the run through rewards, merchants, and camps.</p>
            </div>
          </div>
        </section>
        <section data-tutorial-step hidden>
          <h3>Choose a path</h3>
          <div class="tutorial-lesson">
            <figure class="tutorial-visual">
              <button class="tutorial-enlarge" type="button" data-enlarge-picture aria-haspopup="dialog" aria-controls="tutorial-picture">
                ${picture('choose-path', 1040, 260, 'Two routes appear side by side with rival portraits and their difficulty.')}
                <span>Enlarge picture</span>
              </button>
              <figcaption>${godot ? "Choose a named fight or take a chance on a Mystery route." : "Pick a route to fight the rivals shown on it."}</figcaption>
            </figure>
            <div class="tutorial-copy">
              <p>Pick a fight on the trail map. Hard fights and bosses count as Elites. Hard fights also pay more gold. Win the level 3 Hard fight to choose an extra perk for the rest of the run.</p>
              <p>Merchants sell cards and potions, and remove unwanted cards for 30 gold. You can carry three potions per player and drink them during combat. At camp, each character can heal 40% of maximum health, upgrade a card, or remove a card for 30 gold. Trials offer new rival tactics and a featured draft card. These stops and routes are optional.</p>
            </div>
          </div>
        </section>
        <section data-tutorial-step hidden>
          <h3>Play a turn</h3>
          <div class="tutorial-lesson">
            <figure class="tutorial-visual">
              <button class="tutorial-enlarge" type="button" data-enlarge-picture aria-haspopup="dialog" aria-controls="tutorial-picture">
                ${picture('play-turn', 1046, 312, 'The battle HUD shows energy and End turn above the hand, with Draw and Discard on either side.')}
                <span>Enlarge picture</span>
              </button>
              <figcaption>Hold Fast is a Block card. Tap it to gain 8 Block.</figcaption>
            </figure>
            <div class="tutorial-copy">
              <p>The rival cards show who you are fighting. Look for <strong>Next move</strong> to see who they’ll hit or how they’ll defend.</p>
              <p>${godot ? 'Drag an attack card onto a rival, or tap the card and then the rival. Tap Block cards and other untargeted moves to play them immediately.' : "Drag a targeted move onto a rival, or tap the move and then the rival. Tap a Block card to play it immediately, or drag it onto your familiar. Tap other untargeted moves to play them. With a keyboard, press Enter on a targeted move, then use Tab and Enter to choose a rival."} A companion’s move is free once per round. When you play solo as an animal, your own ability is also free once per round.</p>
              <p>Each round, draw <strong>5 cards</strong> and usually start with <strong>3 energy</strong>. A card’s number is its cost. An X card spends all remaining energy and repeats once per energy spent. Choose <strong>End turn</strong> when you’re ready.</p>
              <p>In online co-op, both players can play cards at the same time. The rivals act after both players end their turns. Follow up on your partner’s latest target to trigger a Bond Strike once per round.</p>
            </div>
          </div>
        </section>
        <section data-tutorial-step hidden>
          <h3>Types and effects</h3>
          <div class="tutorial-lesson">
            <figure class="tutorial-visual">
              <button class="tutorial-enlarge" type="button" data-enlarge-picture aria-haspopup="dialog" aria-controls="tutorial-picture">
                ${picture('types-effects', 249, 337, 'Ironhide is a Stone rival with 19 HP. Its next move hits you for 10, and it resists your attacks.')}
                <span>Enlarge picture</span>
              </button>
              <figcaption>Check each rival’s next move beside its portrait and HP.</figcaption>
            </figure>
            <div class="tutorial-copy">
              <p><strong>Ember beats Grove · Grove beats Tide · Tide beats Stone · Stone beats Ember.</strong> A strong matchup deals 50% more damage. The reverse matchup deals 25% less.</p>
              <p>${godot ? 'Read each rival’s intent beside its portrait. <strong>Frail</strong> reduces the next Block gain, and <strong>Vulnerable</strong> increases the damage from the next hit.' : "Hover, focus, or tap a next move or effect such as <strong>Frail</strong> for details. For the full list, open <strong>Battle info → Combat terms</strong>."}</p>
            </div>
          </div>
        </section>
        <section data-tutorial-step hidden>
          <h3>Grow and save your run</h3>
          <div class="tutorial-lesson">
            <figure class="tutorial-visual">
              <button class="tutorial-enlarge" type="button" data-enlarge-picture aria-haspopup="dialog" aria-controls="tutorial-picture">
                ${picture('grow-save', 1040, 638, 'The level-up screen shows six perks, optional cards, Skip card, and Claim reward.')}
                <span>Enlarge picture</span>
              </button>
              <figcaption>After an Elite fight, choose a perk even if you skip the card.</figcaption>
            </figure>
            <div class="tutorial-copy">
              <p>After any fight, take a card or select <strong>Skip card</strong>. Trials offer a featured card. Each rival defeated in an Elite fight fills part of your XP bar. Win the fight and claim your reward to level up, gain max HP, and choose a perk. You can also recruit one defeated animal for future runs. Its signature card and companion ability help you decide.</p>
              <p>${godot ? 'Godot autosaves new solo runs. Choose <strong>Continue Godot autosave</strong> to resume one. Use <strong>Save game</strong> for a manual checkpoint, then choose <strong>Continue saved game</strong> on the title screen. Shared-screen play uses manual saves.' : "Choose <strong>Save game</strong> during a run, then <strong>Continue saved game</strong> on the opening screen. Saves stay in this browser. If you save during a solo reward, claiming it updates that save. A saved room game resumes on one shared screen."}</p>
              <p>Clear three acts of 20 levels each. Defeat each act's boss to continue. A full run is designed for 90–120 minutes, ${godot ? 'and solo progress is saved along the way.' : "and you can save your progress along the way."}</p>
            </div>
          </div>
        </section>
      </div>
      <div class="tutorial-actions"><button type="button" class="button button-ghost" data-do="tutorial-close">Skip tutorial</button><button type="button" class="button button-secondary" data-do="combat-lesson">Try combat practice</button><button type="button" class="button button-secondary" data-do="tutorial-back">Back</button><button type="button" class="button button-primary" data-do="tutorial-next">Next</button></div>
    </div>
  </dialog>
  <dialog id="tutorial-picture" aria-labelledby="tutorial-picture-title">
    <div class="tutorial-picture-header">
      <h2 id="tutorial-picture-title"></h2>
      <button class="button button-secondary" type="button" data-picture-zoom aria-controls="tutorial-picture-scroll">Zoom in</button>
      <form method="dialog"><button class="button button-primary" autofocus>Close</button></form>
    </div>
    <div id="tutorial-picture-scroll" class="tutorial-picture-scroll" role="region" aria-label="Tutorial picture" tabindex="0">
      <img alt="">
    </div>
  </dialog>
  `);
  const rules = document.querySelector('#rules');
  const tutorialContent = rules.querySelector('.tutorial-content');
  const tutorialSteps = [...rules.querySelectorAll('[data-tutorial-step]')];
  const tutorialProgress = rules.querySelector('#tutorial-progress');
  const tutorialBack = rules.querySelector('[data-do="tutorial-back"]');
  const tutorialNext = rules.querySelector('[data-do="tutorial-next"]');
  const tutorialNarrator = rules.querySelector('[data-tutorial-narrate]');
  const narrationLabel = tutorialNarrator.querySelector('[data-narration-label]');
  const narrationStatus = rules.querySelector('.tutorial-narration-status');
  const synthesizer = window.speechSynthesis;
  let tutorialUtterance = null;
  let tutorialStep = 0;
  tutorialNarrator.hidden = !synthesizer || typeof window.SpeechSynthesisUtterance !== 'function';
  const tutorialPicture = document.querySelector('#tutorial-picture');
  const pictureTitle = tutorialPicture.querySelector('#tutorial-picture-title');
  const pictureScroll = tutorialPicture.querySelector('#tutorial-picture-scroll');
  const pictureImage = pictureScroll.querySelector('img');
  const pictureZoom = tutorialPicture.querySelector('[data-picture-zoom]');
  let pictureTrigger;

  function setNarrationStatus(text = '') {
    narrationStatus.textContent = text;
    narrationStatus.hidden = !text;
  }

  function stopTutorialNarration() {
    if (!tutorialUtterance) return;
    tutorialUtterance = null;
    narrationLabel.textContent = 'Read aloud';
    synthesizer.cancel();
  }

  tutorialNarrator.addEventListener('click', () => {
    setNarrationStatus();
    if (tutorialUtterance) {
      stopTutorialNarration();
      return;
    }
    const lesson = tutorialSteps[tutorialStep];
    const introduction = tutorialStep === 0 ? 'Hi, I’m Pip the hare. Let’s learn how to play.' : '';
    const text = [
      introduction,
      lesson.querySelector('h3').textContent.trim() + '.',
      ...[...lesson.querySelectorAll('figcaption, .tutorial-copy p')].map((part) => part.textContent.trim()),
    ].filter(Boolean).join(' ');
    const utterance = new window.SpeechSynthesisUtterance(text);
    utterance.lang = document.documentElement.lang || 'en';
    utterance.rate = 0.93;
    utterance.pitch = 1.13;
    const finish = (event) => {
      if (tutorialUtterance !== utterance) return;
      tutorialUtterance = null;
      narrationLabel.textContent = 'Read aloud';
      if (event.type === 'error') setNarrationStatus('Read aloud is unavailable right now.');
    };
    utterance.addEventListener('end', finish);
    utterance.addEventListener('error', finish);
    tutorialUtterance = utterance;
    narrationLabel.textContent = 'Stop reading';
    try { synthesizer.speak(utterance); }
    catch { finish({ type: 'error' }); }
  });

  function showTutorialStep(index) {
    stopTutorialNarration();
    setNarrationStatus();
    tutorialStep = index;
    tutorialSteps.forEach((step, position) => { step.hidden = position !== index; });
    tutorialProgress.textContent = `Step ${index + 1} of ${tutorialSteps.length}`;
    tutorialBack.hidden = index === 0;
    tutorialNext.textContent = index === tutorialSteps.length - 1 ? 'Start playing' : 'Next';
    tutorialContent.scrollTop = 0;
  }

  function openTutorial() {
    showTutorialStep(0);
    if (!rules.open) rules.showModal();
    rules.querySelector('#rules-title').focus({ preventScroll: true });
  }

  rules.addEventListener('close', () => {
    stopTutorialNarration();
    writeStorage(localStorage, storageKey, true);
    returnFocus()?.focus({ preventScroll: true });
  });

  function setPictureZoom(zoomed) {
    pictureScroll.classList.toggle('is-zoomed', zoomed);
    pictureZoom.textContent = zoomed ? 'Fit picture' : 'Zoom in';
    pictureScroll.scrollTo(0, 0);
  }

  rules.addEventListener('click', (event) => {
    const trigger = event.target.closest('[data-enlarge-picture]');
    if (!trigger) {
      const action = event.target.closest('[data-do]')?.dataset.do;
      if (action === 'tutorial-close' || (action === 'tutorial-next' && tutorialStep === tutorialSteps.length - 1)) rules.close();
      else if (action === 'tutorial-next') showTutorialStep(tutorialStep + 1);
      else if (action === 'tutorial-back') {
        showTutorialStep(tutorialStep - 1);
        tutorialNext.focus({ preventScroll: true });
      }
      return;
    }
    pictureTrigger = trigger;
    const thumbnail = trigger.querySelector('img');
    pictureTitle.textContent = tutorialSteps[tutorialStep].querySelector('h3').textContent;
    pictureImage.alt = thumbnail.alt;
    pictureImage.src = thumbnail.src;
    pictureImage.style.setProperty('--picture-width', `${thumbnail.getAttribute('width')}px`);
    setPictureZoom(false);
    tutorialPicture.showModal();
  });

  pictureZoom.addEventListener('click', () => setPictureZoom(!pictureScroll.classList.contains('is-zoomed')));
  tutorialPicture.addEventListener('close', () => pictureTrigger?.focus({ preventScroll: true }));
  window.addEventListener('pagehide', stopTutorialNarration);
  return {
    open: openTutorial,
    seen: () => readStorage(localStorage, storageKey, false),
  };
}
