# Crittercards · The Hollow Trail

A two-player deckbuilding roguelite set in a dark mythic woodland. Each player brings one cousin or woodland familiar. Beat rival trainers, draft cards, pick level-up perks, and recruit new animals for later runs.

## Play

Run `node server.mjs` with Node 22 or newer, then open [localhost:4173](http://localhost:4173). There are no packages to install.

**Music** in the header toggles the original instrumental soundtrack. Each act has a trail theme and a faster arrangement for its boss fight. All six loops were synthesized for Crittercards without third-party recordings or samples. The setting is saved in your browser. Open the [soundtrack page](soundtrack.html) to play or download individual tracks.

- **Single player.** Choose one character and build their deck. Ally effects apply to your own character, and rivals have reduced health and attack damage.
- **Share a screen.** Pick a character and build a deck for each player, then choose **Begin the trail**. Take turns using the same controls. One person can also play both hands.
- **Play with a room code.** Open the game in two browser tabs or on two devices that can reach the same server. The host creates a room, the guest joins by code, and each player picks a character and confirms a deck. For devices on the same trusted network, start with `HOST=0.0.0.0 node server.mjs` and use the host machine’s LAN address on both devices.

In online rooms, both players can play cards and use companion moves during the same round. Choose **End turn** when you’re done. The rivals act when all surviving players have ended their turns.

The four cousins are playable from the start. Hudson practices poison magic, while Quinn, Alba, and Tito practice different kinds of necromancy.

Each cousin chooses a recruited woodland animal as a companion. Its special ability is free once per turn. Drag targeted cards and companion moves onto the rival you want to hit. Tap untargeted moves to play them. With a keyboard, press Enter on a targeted move, then use Tab and Enter to choose a rival. Each animal’s attacks use its own type and benefit from the cousin’s attack bonuses. In solo play, effects that help an ally help your own character. The companion has no separate health bar. Animal characters remain available on their own.

- **Hudson · Poison Witch · 45 HP.** Venom Ward shields the team and applies 3 Poison to a rival. Poison takes HP before the rival acts and then drops by 1.
- **Quinn · Bone Witch · 34 HP.** Bone Hex conjures a skeletal ward that makes a rival Vulnerable and Frail.
- **Alba · Spirit-Song Witch · 32 HP.** Spirit Chorus calls a spirit to strike for every energy spent. Extra spirits move to the next rival.
- **Tito · Star-Spirit Witch · 28 HP.** The youngest cousin starts with the lowest health. Secret Star costs 3 energy and deals 20 base damage, which Block can absorb. It has a 1-in-3 chance to appear in his opening hand. Otherwise, Tito draws it in round two. He can cast it once per fight.

Cousins get two build choices in their early drafts. Alba’s Rhythm cards bank energy for repeated hits, and Echo cards exploit Mark before another hit consumes it. Tito’s Starlight cards can trade next-turn energy for immediate damage, and Aegis cards pair Block with conditional healing.

Ember the fox and Pip the hare are available from the start, too. After a win, each player can invite one animal from the rivals they defeated, even if they recruited it before. The choice is separate from the card draft. First-time recruits use the animal’s career unlock requirement. At the Toll Gate, for example, Bramble’s Burrow Guard protects the team, while Latch’s Pocket Pilfer steals enemy Block. The collection shows each animal’s role and recruitment requirement. Recruits stay available in that browser for future runs, as playable familiars or as companions for cousins. Each animal has a signature card, a role, and its own starting health. Level-up perks include attack damage, health, starting Block, extra cards, starting energy, and healing.

Each rival has one mutation roll. Gold appears 1 in 30, Diamond 1 in 50, Rainbow 1 in 100, Shiny 1 in 200, and Glitched 1 in 500. Shiny animals have inverted colors, and Glitched animals have metal plates and glowing cyan and magenta circuits. Those rates stay the same across runs, and saving keeps the rolls for that run. Recruit a mutated rival to collect that animal’s skin. In co-op, either player can recruit it to unlock the animal and its skin for both players. The first skin for an animal equips automatically, and **Menu → Mutation index** lets you switch back to Standard or choose another collected skin. Skins are cosmetic and stored in this browser.

Everyone starts with 15 cards. Twelve are shared, including Claw Strike, Hold Fast, and Stand Together. Three slots are specific to the character, including two copies of most signatures or one Secret Star and two specialty cards for Tito. Each character draws five cards per round, with extra draws from Keen Senses. The library has twenty unlocked cards and nine earned from rival encounters. An energy card joins the draft options after every fourth level.

The [main game](/) uses Godot for active campaign screens and combat. [Classic combat](/classic) uses the same saves and co-op rooms. See the [Godot setup and build notes](spikes/godot-card-framework/README.md).

Charlotte’s [shop portrait](assets/charlotte.webp) was generated for Crittercards with OpenAI ImageGen and resized to a 384 × 384 WebP for the merchant screen.

The daily leaderboard verifies each result by replaying its actions. The all-time board keeps each player's best verified score across dates. Set `CRITTERCARDS_LEADERBOARD_FILE` to a file in an existing writable persistent directory to keep both boards across restarts. On Render, use a path on a mounted persistent disk, such as `/var/data/crittercards-leaderboard.json`.


Solo trail goals track your personal best, clearing Act I, three trial wins in a single run, and a full clear. Progress stays in your browser. A solo animal can aim its own special move once per round for free. After a solo run, **Run again with this team** returns you to setup with the familiar and companion preselected. The next run uses a fresh seed.

Rallying Howl adds Strength, which boosts every attack for the rest of the fight. Expose applies Vulnerable, which makes the next hit deal 50% more damage. Brittle Hex applies Frail, which reduces the target’s next Block gain by 3. Ironhide and Cindermaw can apply Frail to your familiars.

Every animal has one type. Ember beats Grove, Grove beats Tide, Tide beats Stone, and Stone beats Ember. Attacks deal 50% more damage against the type they beat and 25% less against the type that beats them. Other matchups deal normal damage. The multiplier applies before Vulnerable and Block, and enemy attacks use the same rules.

Fixed costs range from 0 to 3 energy. Quick Jab and Quick Brace cost 0 and give you 2 damage or 2 Block. Briar Lunge costs 2 for 13 damage, while Root Barricade costs 2 for 11 Block for you and 10 for your partner. Crownfall spends 3 for 24 damage and 5 Block for your partner. X-cost cards spend all remaining energy and repeat once per energy spent. Wild Flurry deals four base damage per hit and moves to another rival if its target falls. Thorn Circle grants both familiars Block per energy spent.

New campaigns have three acts of 10 levels each. Continuing an older save moves it onto the shorter trail and preserves any encounter already in progress. The Daily Challenge has five fights. Defeat the Ash Regent in **The Hollow Trail**, the Mire Matron in **The Drowned Canopy**, and the Thorn Sovereign in **The Thorn Court**. After each of the first two bosses, every player chooses a run-long act boss perk. The pack recovers to full health and carries its decks, upgrades, perks, and gold into the next act.

Each level offers at least two fights. Hard fights appear at levels 3, 6, and 10 of each act in a new campaign. Standard routes pay 8 gold per rival for the first seven levels and 4 afterward. Hard routes pay three times as much. The map shows each enemy’s health and the total gold available. Each player can draft or skip a card after every fight. Trials include a featured card. Every three regular battle wins in the 30-level campaign grant a level-up and perk. Hard fights and bosses count as Elites and grant their own level-up. The XP bar fills as you defeat rivals in an Elite fight. Claim the Elite reward to level up, gain 3 max HP, and choose a perk. Fang can be picked four times per run, and Keen Senses and Renewal can each be picked twice. Each Renewal perk heals 2 HP after a regular fight or Trial and 3 HP after an Elite. During combat, read intents, cover your partner, and follow up on your partner’s latest target for a Bond Strike.

Trials open at levels 5 and 9 of each act in a new campaign. At the **Briar Infirmary**, a healer restores its partner’s HP and halves incoming attack damage to it. Poison bypasses that ward. At the **Floodgate**, the lightly shielded rival surges after the pack’s second attack or at the end of round one, whichever comes first. Each damaging card or companion strike counts once, even if it hits several times. If any familiar fully blocks their hit, both rivals lose Block and become Vulnerable. The bracing rival skips its guard action. If both attacks target the surging rival, at least one familiar survives, and no hit is fully blocked, recoil deals 35% of each living rival’s max HP through Block. Defeating the surging rival within two attacks cancels the surge outright. At the **War Grove**, rivals build Strength over the fight. The map shows the featured draft card for each trial. Each player can take it, take another offered card, or skip the draft.

Win the level 3 Hard fight in the first act to choose an extra run-long perk per familiar. Briar Ambush adds 5 base damage to your first attack hit each fight. Trail Ward starts every fight with 8 extra Block. In co-op, Bond Ward grants both familiars 5 Block per player who chose it on the first Bond Strike each fight.

Levels without a campfire offer a **? Mystery** route. It opens a hard fight half the time and gives a card, potion, or rare mutated recruit the other half. A mutated recruit appears on about 1 in 200 Mystery routes and unlocks its animal and skin for everyone in co-op. A reward skips combat on regular levels. On boss levels, the reward comes before the required standard boss fight. An ambush on a boss level starts the hard boss fight.

The Ash Regent uses Eclipse to damage the team and apply Vulnerable, Shadow Ward to gain Block and heal, and Crown Curse to attack one familiar and apply Frail and Vulnerable. Watch the intent shown above each turn.

Optional merchants at levels 4, 8, 12, 16, and 19 of each act sell cards from different inventories and remove unwanted cards for 30 gold each. Card prices rise deeper into the campaign. Gold is shared and each purchase goes into one player’s deck for the current run. After visiting a merchant or finishing a camp rest, choose a fight on the same level or **Continue without fighting** to move on without battle rewards. Each act boss is required. In room play, Player 1 chooses routes and each player manages their own deck.

Each player can carry **three potions**. A defeated rival has a 10% chance to drop one for the active player if their pouch has room. Merchants sell Moss Remedy, Barkskin Brew, and Briar Tonic. Open **Potions** during your turn to use one without spending energy. Potions and the pouch carry through saves and acts.

Optional camps appear at levels 3, 7, 11, 15, and 19 of each act. Each familiar can recover 40% of its maximum health, rounded up, upgrade one card, or remove one card for 30 gold for this run. Each card can be upgraded once. Decks must keep at least five cards and one attack. A camp can be visited once, and each player chooses separately in co-op.

Room state lives in one server process and expires after six hours of inactivity. Where room recovery is enabled, Player 1 can save a **Private room recovery code** from the menu after the latest move. If the server restarts, Player 1 can use **Restore with a private recovery code** from the reconnect screen. Player 2 can keep the original tab open and choose **Retry connection** after the host restores. A recovery code expires six hours after the room activity recorded in its signed snapshot. If a code is expired or has a missing, invalid, or future timestamp, use a newer code or start a new room. Keep the recovery code private. Collection progress stays in its original browser.

Use **Save game** during a run and **Continue saved game** on the opening screen to resume on the same browser. One manual save is kept, and saving again replaces it. A purchase, deck removal, camp choice, or reward confirmed from that checkpoint updates it. A saved room game resumes as shared-screen play, with both players controlled on that browser.

## Headless Dev Box

During a campaign, open **Menu → Flag this moment** after a move you want to revisit. Add what you expected to happen and download the report. It stays on your device until you share the file.

To review a report, open **Menu → Dev Box** and enter the shared Dev Box password. Choose **Battle replay → Open a flagged moment**, select the file, and step forward to replay the recorded action. A report taken before any recorded move shows the current position. Friends can use the same password in their own browsers.

To check a report from the command line, run `node scripts/replay-moment.mjs report.json`. To keep an agreed outcome as a regression test, save the report as `test/fixtures/moment-<description>.json`. The regular `node --test` run replays each such file and checks its outcome.

Run from the repository root. The CLI uses the same setup as the in-game Dev Box and prints JSON game state to stdout. It defaults to the 30-level campaign and seed 42. Pass settings as one quoted URL query string. Use `URLSearchParams` to encode names when generating commands from a script.

```sh
node scripts/dev-box.mjs --list
node scripts/dev-box.mjs 'scene=character'
node scripts/dev-box.mjs 'scene=route&level=4'
node scripts/dev-box.mjs 'scene=boss&level=11&round=2&seed=42'
node scripts/dev-box.mjs 'opponent=The%20Ash%20Regent&fighter=fox&hp=12&energy=3&block=4'
node scripts/dev-box.mjs 'scene=combat&level=4&campaign=full'
```

The browser Dev Box’s **Character selection** button opens the normal single-player picker with your current collection. The CLI’s `scene=character` reports the roster available to a fresh profile. Pass one of its IDs as `fighter` with a run scene to start playing.

`--list` shows opponents and special levels for the selected campaign. A boss jump lands on the first boss at or after the requested level. Practice also accepts `opponent=bot`. A fresh jump starts with the fighter's starter deck. To reproduce a battle with an existing run's deck and effects, save the Dev Box's copied battle code to a text file.

```sh
node scripts/dev-box.mjs --battle-code opening.txt --actions actions.json
```

Set `gold` to a nonnegative integer to fund a fresh campaign jump. Gold defaults to 0. For example, save `[{"player":0,"type":"buyPotion","potionId":"guardBrew"}]` as `shop-actions.json` and run:

```sh
node scripts/dev-box.mjs 'scene=merchant&level=4&gold=30' --actions shop-actions.json
```

The resulting state includes Barkskin Brew and 16 remaining gold.

Use `--actions` with either a jump or a battle code. The file contains a JSON array of engine actions, such as `[{"player":0,"type":"endTurn"}]` for a solo battle. For a practice duel, include actions for both seats. Illegal actions report their position in the file and exit with a nonzero status. Node scripts can import the setup functions from `dev-box.mjs` and drive `applyAction` from `game.mjs` directly.

## Tests

Run `node --test` from the repository root. The tests drive game actions directly in Node.

## Roadmap

See the [Crittercards roadmap](ROADMAP.md) for workstream ownership, milestones, issue acceptance criteria, and the local verification queue.

## Artwork

The trail banner and the 34 portraits are bundled in [assets/](assets/). They were made with built-in ImageGen and exported as WebP. The banner brief called for a moon gate, an ember fox, and a moon hare in a dark spruce forest. The portrait brief used four-by-two contact sheets of identifiable species with gouache texture, woodcut lines, and subtle ember, moonlight, or shadow effects.

### Card combination check

Run `node scripts/check-card-combos.mjs` to exercise ordered card pairs and chains of two energy cards followed by an attack. The check uses neutral targets, armor, low health, and finishing blows. It highlights bonus damage, net energy, and energy gain without exhausting a card so strong interactions can be reviewed in actual runs.
