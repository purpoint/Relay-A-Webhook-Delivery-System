#!/bin/sh
set -eu

npm run db:deploy

valkey-server --bind 127.0.0.1 --protected-mode yes --save "" --appendonly no \
  --dir /tmp --pidfile /tmp/relay-valkey.pid --maxmemory 32mb \
  --maxmemory-policy noeviction --daemonize yes

exec node dist/main.js
