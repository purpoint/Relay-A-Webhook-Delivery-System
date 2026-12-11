#!/bin/sh
set -eu

npm run db:deploy

# Alpine's service config is private to its Valkey user. Relay runs as node.
set --
if [ -f /usr/lib/valkey/modules/lua.so ]; then
  set -- --loadmodule /usr/lib/valkey/modules/lua.so
fi

valkey-server "$@" --bind 127.0.0.1 --protected-mode yes --save "" --appendonly no \
  --dir /tmp --pidfile /tmp/relay-valkey.pid --maxmemory 32mb \
  --maxmemory-policy noeviction --daemonize yes

remaining=10
until [ "$(valkey-cli --raw PING 2>/dev/null)" = "PONG" ]; do
  if [ "$remaining" -eq 0 ]; then
    echo "Valkey did not start. Relay cannot schedule deliveries." >&2
    exit 1
  fi
  remaining=$((remaining - 1))
  sleep 1
done

if [ "$(valkey-cli --raw EVAL 'return 1' 0)" != "1" ]; then
  echo "Valkey Lua scripting is unavailable. Relay cannot schedule deliveries." >&2
  exit 1
fi

exec node dist/main.js
