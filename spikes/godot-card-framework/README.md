# Crittercards Godot preview

The main game and `/godot` render active campaign screens in Godot, including routes, camps, merchants, rewards, and combat. The persistent run bar shows trail progress, health, status, and gold. The browser still provides setup, matchmaking, and the menu. Use **Browser game controls** from the menu for the browser interface.

The preview calls the existing JavaScript combat engine directly in solo and uses the existing room API in co-op. The Node server is authoritative for both clients in a room. The classic web client can play alongside the Godot client using the same room code. Godot solo autosaves are separate from classic solo saves. Mutation unlocks and equipped skins use the same browser collection in both clients.

Tap or click a card to play it. For cards that need a target, select the card and then a living rival, or drag the card onto that rival. Drop cards that play directly onto your familiar. Hover over a card on desktop or press and hold in the compact layout to read the full rules. Blue badges show the energy cost, and X spends all remaining energy. Potions and the companion action appear during combat.

## Build

Install Godot 4.6.1 with matching Web export templates and WebP tools (`cwebp`). The setup script fetches the MIT-licensed [Card Framework](https://github.com/chun92/card-framework) at revision `a74b713863adb27a22965a8e6ed039d0c4016791` and prepares game art from the repository.

```sh
cd spikes/godot-card-framework
./setup.sh
./build-web.sh
cd ../..
node server.mjs
```

Open [the served preview](http://127.0.0.1:4173/godot). Use `GODOT_BIN` to point to an engine outside your path. `GODOT_WEB_TEMPLATE` may point to a local single-threaded release template zip. The build packages the output under `godot-preview/`, with a precompressed WebAssembly file served by Node.

A separate fixed-data native combat scene remains available as a framework smoke test:

```sh
godot --headless --path spikes/godot-card-framework --script smoke.gd
godot --headless --path spikes/godot-card-framework --script tests/check_run_ui.gd
godot --headless --path spikes/godot-card-framework --script tests/smoke_combat_ui.gd
```

The [card art credits](../../godot-preview/licenses/card-art.txt) record the original symbols and their license. Keep the Godot web export in the same PR as changes to native controls.
