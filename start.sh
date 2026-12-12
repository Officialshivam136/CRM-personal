#!/bin/sh
# Container entry point. If a database has been uploaded to /data/incoming, swap it in before the server opens it.
set -e
if [ -f /data/incoming/shivam-crm.db ] && [ -f /data/incoming/.secret ]; then
  mkdir -p /data/previous
  for f in shivam-crm.db shivam-crm.db-wal shivam-crm.db-shm .secret; do
    if [ -e "/data/$f" ]; then mv -f "/data/$f" "/data/previous/$f"; fi
  done
  mv /data/incoming/shivam-crm.db /data/incoming/.secret /data/
  chmod 600 /data/.secret /data/shivam-crm.db
  echo "Imported the uploaded database."
fi
chown -R node:node /data
exec runuser -u node -- node node_modules/tsx/dist/cli.mjs server/index.ts
