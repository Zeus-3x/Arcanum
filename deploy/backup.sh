#!/usr/bin/env bash
# Saves what players made: accounts, decks and collections. Card data is left out, as it can be downloaded again.
#   backup.sh once            make one backup now
#   backup.sh daily           make one now and then every day
#   backup.sh restore <file>  put a backup into an empty database
set -euo pipefail

folder=/backups
# Deleted accounts must be gone within the time that the privacy policy promises.
keep_days=14
card_data=(catalog_snapshots cards printings rulings rulings_updates card_tags card_tags_updates combos combos_updates)

once() {
  local file="$folder/arcanum-$(date -u +%Y-%m-%dT%H%M%SZ).dump" options=()
  for table in "${card_data[@]}"; do options+=("--exclude-table-data=public.$table"); done
  # Sessions are left out too: after a restore, everyone signs in again.
  options+=(--exclude-table-data=public.sessions --exclude-schema=pgboss)
  umask 077
  pg_dump --format=custom "${options[@]}" --file="$file.part"
  # Reads the whole file, so a broken one is noticed now and not when it is needed.
  pg_restore --file=/dev/null "$file.part"
  mv "$file.part" "$file"
  find "$folder" -name 'arcanum-*.dump*' -mtime "+$keep_days" -delete
  echo "Saved $file ($(stat -c %s "$file") bytes)"
}

case "${1:-}" in
  once) once ;;
  daily)
    # Stops at once when asked, instead of after the sleep.
    trap 'exit 0' TERM INT
    while true; do
      if once; then wait=86400; else echo "BACKUP FAILED. Trying again in an hour." >&2; wait=3600; fi
      sleep "$wait" & wait $!
    done
    ;;
  restore)
    file=${2:?Name the backup file}
    if [ "$(psql -Atc "select count(*) from information_schema.tables where table_schema = 'public'")" != 0 ]; then
      echo "The database is not empty, so nothing was changed." >&2
      exit 1
    fi
    pg_restore --exit-on-error --single-transaction --no-owner --dbname="$PGDATABASE" "$file"
    echo "Restored $file"
    ;;
  *) sed -n 's/^#   //p' "$0"; exit 1 ;;
esac
