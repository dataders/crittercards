# Crittercards agent rules

## Test card interactions first

- Before changing a card's effects, costs, targeting, or resolution order, write or update a deterministic `node:test` case in the same change.
- Start a seeded battle with `createRun`, run the shortest relevant sequence through `applyAction`, and assert the gameplay outcome. For damage or resource changes, state the expected result independently of the resolver.
- Run the focused test before changing the rules and confirm it fails for the intended reason. After the change, run the focused test and `node --test`.

## Link Render previews for playtests

- For a hosted playtest, wait for the automatic Render deployment for the latest PR commit. Open the preview to verify it works, then add its URL to the PR description as **Playtest preview**.
- Keep the PR open until the playtest is done. Render removes the preview when the PR merges or closes.
