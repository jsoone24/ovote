#!/usr/bin/env bash
# Deletes only the disposable local network. Run in the original checkout.
set -euo pipefail
source "$(dirname "$0")/_env.sh"
cd "$ROOT"
if [[ ${1:-} != --wipe-test-state || ! -d crypto-config ]]; then
  echo 'From the original rehearsal checkout, pass --wipe-test-state to delete the test ledger and keys.' >&2
  exit 1
fi
for name in ovote-cc-1 ovote-cc-2; do
  if docker inspect "$name" >/dev/null 2>&1; then
    [[ $(docker inspect -f '{{index .Config.Labels "ovote.rehearsal"}}' "$name") == 1 ]]
    [[ $(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/ovote"}}{{.Source}}{{end}}{{end}}' "$name") == "$ROOT/bin/ovote-cc" ]]
    docker rm -fv "$name"
  fi
done
docker compose -f "$COMPOSE_FILE" down -v
rm -rf -- crypto-config channel-artifacts
rm -f -- bin/ovote-cc
