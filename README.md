# Arcanum

A Commander deck builder for Magic: The Gathering, built on verified card data and documented research. Early development: there is no usable deck builder yet.

## Run locally

You need Node.js 26 and Docker.

```sh
npm install
cp .env.example .env
npm run db:up        # start PostgreSQL on port 54329
npm run db:migrate
npm run dev          # http://localhost:3000
npm run worker       # background jobs, in a second terminal
```

## Check changes

```sh
npm run lint
npm run typecheck
npm test
npm run test:integration   # needs the database
npm run build
```

After editing `packages/db/src/schema.ts`, run `npm run db:generate`, review the SQL it creates, then migrate.

## Layout

- `apps/web`: site and HTTP API
- `apps/worker`: background jobs
- `packages/core`: rules and calculations, with no I/O
- `packages/db`: schema, migrations and queries
- `research/`: evidence behind rules and recommendations
- `docs/decisions/`: architecture decisions

Arcanum is unofficial Fan Content permitted under the Fan Content Policy. Not approved/endorsed by Wizards. Portions of the materials used are property of Wizards of the Coast. ©Wizards of the Coast LLC.
