# Arcanum

A Commander deck builder for Magic: The Gathering, built on verified card data and documented research. Early development: on your own computer you can build, check, import and export decks, see their weak spots, and have the empty slots filled with a first draft. There is no public site yet.

## Run locally

You need Node.js 26 and Docker.

```sh
npm install
cp .env.example .env
npm run db:up        # start PostgreSQL on port 54329
npm run db:migrate
npm run catalog -- import   # download card data from Scryfall (about 60 MB)
npm run dev          # http://localhost:3000
npm run worker       # background jobs, in a second terminal
```

## Check changes

```sh
npm run lint
npm run typecheck
npm test
npm run test:integration   # needs the database
npm run test:e2e           # browser tests; needs Google Chrome and the database
npm run build
```

Integration and browser tests create and use separate databases whose names end in `_test`. GitHub runs all of these checks on every push.

## Card data

`npm run catalog -- import` loads the latest cards, rulings, card tags and combos, and publishes them only if every check passes. Combos come from [Commander Spellbook](https://commanderspellbook.com) and are loaded at most once a week. The previous catalog is kept, so `npm run catalog -- rollback` can return to it. `npm run catalog -- status` lists recent imports.

While `npm run worker` is running, it checks for new cards when it starts and once a day. If an update fails, it tries again and the current cards stay in use.

## Check a deck

With card data imported, check any plain-text decklist against the Commander rules:

```sh
npm run check-deck -- examples/decks/legal.txt
npm run check-deck -- my-deck.txt --commander "Krenko, Mob Boss"
```

## Save decks and lock cards

Run `npm run dev` and open http://localhost:3000 to create and edit decks. No account is needed there. To try signing in with Google or Discord, follow the notes in `.env.example`.

To see which cards you own, open Collection and import a ManaBox CSV, another CSV with card names, or a plain list. If Arcanum does not recognize the columns in a CSV, you can choose them yourself. You see a preview before anything is saved. Your collection stays in your own database.

Decks export as plain text, CSV or a full backup. Only the backup keeps locks and exclusions; open it from "New deck" to restore it.

The same decks can be changed from the terminal:

```sh
npm run deck -- create "My deck" --file examples/decks/legal.txt
npm run deck -- lock "My deck" "Skullclamp"
npm run deck -- remove "My deck" "Skullclamp"   # refused, because it is locked
npm run deck -- history "My deck"
npm run deck                                    # lists every command
```

## Search cards

With `npm run dev` running, search the catalog at `/api/cards/search`:

```
http://localhost:3000/api/cards/search?commander=true&type=goblin&identity=R
```

Filters: `name`, `type` (whole words), `text` (a phrase), `identity` (such as `WU`, or `C` for colorless), `minManaValue`, `maxManaValue`, `commander=true`, `includeNotLegal=true` and `page`.

## Change the database

After editing `packages/db/src/schema.ts`, run `npm run db:generate`, review the SQL it creates, then migrate.

## Layout

- `apps/web`: site and HTTP API
- `apps/worker`: background jobs
- `packages/core`: rules and calculations, with no I/O
- `packages/db`: schema, migrations and queries
- `research/`: evidence behind rules and recommendations
- `docs/decisions/`: architecture decisions

Arcanum is unofficial Fan Content permitted under the Fan Content Policy. Not approved/endorsed by Wizards. Portions of the materials used are property of Wizards of the Coast. ©Wizards of the Coast LLC.

## Run it on a server

See [docs/operations.md](docs/operations.md) for starting, updating, backups and restoring.
