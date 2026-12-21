#!/usr/bin/env bash
# Inspect orderer blocks for the local channel. Count proposals, including
# conflicting retries. Check committed state separately with smoke-test.sh.
set -euo pipefail
source "$(dirname "$0")/_env.sh"
peer_env 1
export ORDERER_CA CHANNEL_NAME CHAINCODE_NAME
python3 - <<'PY'
import base64, collections, functools, json, os, pathlib, subprocess, tempfile


def decode(kind, data):
    return json.loads(subprocess.check_output(
        ['configtxlator', 'proto_decode', '--type', kind], input=data))


@functools.cache
def org(value):
    return decode('msp.SerializedIdentity', base64.b64decode(value))['mspid']


channel = os.environ['CHANNEL_NAME']
head = subprocess.check_output(['peer', 'channel', 'getinfo', '-c', channel])
height = json.loads(head.split(b'Blockchain info: ')[1])['height']
counts = collections.Counter()
with tempfile.TemporaryDirectory() as tmp:
    block = pathlib.Path(tmp) / 'block'
    for number in range(1, height):
        subprocess.run(['peer', 'channel', 'fetch', str(number), str(block), '-c', channel,
                        '-o', '127.0.0.1:7050', '--tls', '--cafile', os.environ['ORDERER_CA']],
                       check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
        data = decode('common.Block', block.read_bytes())
        for tx in data['data']['data']:
            for action in tx['payload']['data'].get('actions', []):
                payload = action['payload']
                spec = payload['chaincode_proposal_payload']['input']['chaincode_spec']
                if spec['chaincode_id']['name'] != os.environ['CHAINCODE_NAME']:
                    continue
                method = base64.b64decode(spec['input']['args'][0]).decode()
                msps = {org(e['endorser']) for e in payload['action']['endorsements']}
                if msps != {'Org1MSP', 'Org2MSP'}:
                    raise SystemExit(f'Unexpected endorsers for {method} in block {number}')
                counts[method] += 1
if not counts['CastBallot']:
    raise SystemExit('No ballot transactions found')
print('Height', height, 'Org1MSP + Org2MSP', dict(counts))
PY
