#!/usr/bin/env bash
# Without arguments, check both peers. Optionally compare an election and tally.
set -euo pipefail
source "$(dirname "$0")/_env.sh"
check=$(mktemp -d)
trap 'rm -rf -- "$check"' EXIT
if [[ $# != 0 && ( $# != 2 || ! $1 =~ ^[a-f0-9-]{36}$ || ! $2 =~ ^[0-9]+$ ) ]]; then
  echo 'Usage: smoke-test.sh [agenda-uuid expected-voters]' >&2
  exit 1
fi
for org in 1 2; do
  peer_env "$org"
  peer channel getinfo -c "$CHANNEL_NAME" >"$check/head$org"
  peer chaincode query -C "$CHANNEL_NAME" -n "$CHAINCODE_NAME" -c '{"Args":["ListAgendas"]}' >"$check/list$org"
  if [[ $# == 2 ]]; then
    for method in ListBallots GetResult; do
      peer chaincode query -C "$CHANNEL_NAME" -n "$CHAINCODE_NAME" \
        -c "{\"Args\":[\"$method\",\"$1\"]}" >"$check/$method$org"
    done
  fi
done
cmp "$check/head1" "$check/head2"
cmp "$check/list1" "$check/list2"
cat "$check/head1"
if [[ $# == 2 ]]; then
  cmp "$check/ListBallots1" "$check/ListBallots2"
  cmp "$check/GetResult1" "$check/GetResult2"
  python3 - "$check" "$1" "$2" <<'PY'
import json, sys, pathlib
root, agenda, n = pathlib.Path(sys.argv[1]), sys.argv[2], int(sys.argv[3])
box = json.loads((root / 'ListBallots1').read_bytes())
result = json.loads((root / 'GetResult1').read_bytes())
if len(box) != n or len({b['id'] for b in box}) != n or any(b['agendaId'] != agenda for b in box):
    sys.exit('Ballot count, ID or agenda mismatch')
if result['agendaId'] != agenda or sum(r['count'] for r in result['results']) != n:
    sys.exit('Tally mismatch')
print(agenda, n, 'unique ballots on both peers', result['results'])
PY
fi
