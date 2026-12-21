#!/usr/bin/env bash
# Requires an idle local network and at least one synthetic election.
set -euo pipefail
source "$(dirname "$0")/_env.sh"
cd "$ROOT"
source scripts/relay-env.sh
peer2=peer0.org2.ovote.local
if [[ ${1:-} != --interrupt-local-org2 ||
      $(docker inspect -f '{{index .Config.Labels "com.docker.compose.project.working_dir"}}' "$peer2") != "$ROOT/compose" ||
      $(docker inspect -f '{{.State.Running}}' "$peer2") != true ]]; then
  echo 'Expected the local test network and --interrupt-local-org2' >&2
  exit 1
fi
cd ../../apps/api
test -f dist/services/fabric-chain.js
export TEST_AGENDA_ID=$(node -p 'crypto.randomUUID()')
probe() {
  node --input-type=module - "$1" <<'JS'
import assert from 'node:assert/strict';
import { FabricChain } from './dist/services/fabric-chain.js';
import { loadConfig } from './dist/config.js';
const chain = await FabricChain.connect(loadConfig());
try {
  const agendas = await chain.listAgendas();
  assert.ok(agendas.length);
  const id = process.env.TEST_AGENDA_ID;
  assert.ok(!agendas.some(a => a.id === id));
  const draft = {...agendas[0], id, title: 'Peer recovery check', status: 'draft'};
  if (process.argv[2] === 'offline') {
    await assert.rejects(chain.createAgenda(draft), /endorse|unavailable|peer|connect/i);
    assert.ok(!(await chain.listAgendas()).some(a => a.id === id));
    console.log('Org1 read succeeded. Write without Org2 endorsement failed.');
  } else {
    await chain.createAgenda(draft);
    assert.equal((await chain.getAgenda(id)).status, 'draft');
    console.log('Write confirmed after Org2 restart.');
  }
} finally { await chain.close(); }
JS
}
trap 'docker start "$peer2" >/dev/null' EXIT
docker stop -t 10 "$peer2"
probe offline
docker start "$peer2"
trap - EXIT
sleep 12
probe online
bash "$ROOT/scripts/smoke-test.sh"
