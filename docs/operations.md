# Running Arcanum on a server

Everything runs on one Linux server with Docker: the site, a worker that updates card data every day, PostgreSQL, a proxy that gets HTTPS certificates by itself, and daily backups. It needs about 2 processors, 4 GB of memory and 20 GB of disk.

Run every command from the `deploy` folder.

## First start

1. Point the domain at the server, and open ports 80 and 443 (TCP) and 443 (UDP). Nothing else needs to be reachable except SSH.
2. Copy `.env.example` to `.env`, fill it in, and run `chmod 600 .env`.
3. Start:

   ```sh
   docker compose build
   docker compose up -d --wait
   ```

The first download of card data takes several minutes. Until then, card searches find nothing. `docker compose logs -f worker` shows how it goes.

## Update to a new version

```sh
docker compose exec backup bash /backup.sh once
git pull
docker compose build
docker compose up -d --wait
```

The site is away for a few seconds. Database changes run before it starts. If they fail, the site stays down, and `docker compose logs migrate` says why.

To go back, check out the earlier version, build and start again. Changes to the database are not undone, so if the new version changed it, restore the backup as well.

## Backups

A backup is made at every start and then daily, in `deploy/backups`, and kept for 14 days. It has accounts, decks and collections. Card data is not in it, as the worker downloads that again.

**These files are on the same server, so they do not help if the server is lost.** Turn on the hosting provider's own backups, which copy the whole disk, or copy the folder elsewhere. The privacy policy promises that deleted data is gone from all copies within 30 days, so keep none for longer.

### Restore

This replaces the whole database. Keep the old one until the restored site works.

```sh
docker compose down
docker volume create arcanum-site_db_old
docker run --rm -v arcanum-site_db:/from -v arcanum-site_db_old:/to postgres:18 cp -a /from/. /to/
docker volume rm arcanum-site_db
docker compose up -d --wait db
docker compose run --rm --no-deps backup restore /backups/<file>
docker compose up -d --wait
```

Everyone has to sign in again. Card data downloads again, which takes several minutes; decks open meanwhile, but without their cards.

The restore stops without changing anything if the database is not empty.

## Look after it

- `docker compose ps` shows whether everything is healthy, and `docker compose logs --since 24h` shows errors.
- `docker compose logs backup | grep FAILED` should print nothing.
- `https://<domain>/api/health` answers 200 while the site and database work. Point a free uptime checker at it.
- Let the server install security updates by itself, and get newer base images with `docker compose build --pull` and `docker compose pull db proxy backup`.
- Try a restore on another computer a few times a year.

## Limits

One person can ask for about 2 things per second for a long time, with bursts of 200, and make 3,000 changes per day. Heavy work, such as building a deck, runs one at a time for each person and two at a time in total. The numbers are in `apps/web/src/limits.ts`. They are counted in the memory of one server process, so running several would need a shared count.
