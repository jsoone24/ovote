#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "$0")/_env.sh"
cd "$ROOT"
if [[ -e bin/ovote-cc ]]; then echo "Use a clean rehearsal directory" >&2; exit 1; fi
(cd ../../chaincode/ovote && GOOS=linux CGO_ENABLED=0 go build -o "$ROOT/bin/ovote-cc" .)
chmod 755 bin/ovote-cc
for org in 1 2; do
  peer_env "$org"
  dir="$ROOT/channel-artifacts/cc$org"
  mkdir -p "$dir"
  name="ovote-cc-$org"
  echo '{"type":"ccaas","label":"ovote_'$org'"}' > "$dir/metadata.json"
  echo '{"address":"'$name':9999","dial_timeout":"10s","tls_required":false}' > "$dir/connection.json"
  tar czf "$dir/code.tar.gz" -C "$dir" connection.json
  package="$dir/ovote.tar.gz"
  tar czf "$package" -C "$dir" metadata.json code.tar.gz
  id=$(peer lifecycle chaincode calculatepackageid "$package")
  peer lifecycle chaincode install "$package"
  docker run --label ovote.rehearsal=1 --name "$name" -d --network ovote-fabric --read-only --cap-drop ALL \
    -e OVOTE_REHEARSAL_CCID="$id" -e GOMAXPROCS=2 \
    -v "$ROOT/bin/ovote-cc:/ovote:ro" --entrypoint /ovote hyperledger/fabric-peer:2.5
  peer lifecycle chaincode approveformyorg -o 127.0.0.1:7050 --tls --cafile "$ORDERER_CA" \
    --channelID "$CHANNEL_NAME" --name "$CHAINCODE_NAME" --version "$CHAINCODE_VERSION" \
    --package-id "$id" --sequence "$CHAINCODE_SEQUENCE"
done

peer_env 1
echo "==> checking commit readiness"
peer lifecycle chaincode checkcommitreadiness \
  --channelID "$CHANNEL_NAME" \
  --name "$CHAINCODE_NAME" \
  --version "$CHAINCODE_VERSION" \
  --sequence "$CHAINCODE_SEQUENCE" \
  --output json

echo "==> committing chaincode definition"
peer lifecycle chaincode commit \
  -o 127.0.0.1:7050 \
  --ordererTLSHostnameOverride orderer.ovote.local \
  --tls --cafile "$ORDERER_CA" \
  --channelID "$CHANNEL_NAME" \
  --name "$CHAINCODE_NAME" \
  --version "$CHAINCODE_VERSION" \
  --sequence "$CHAINCODE_SEQUENCE" \
  --peerAddresses 127.0.0.1:7051 \
  --tlsRootCertFiles "$ROOT/crypto-config/peerOrganizations/org1.ovote.local/peers/peer0.org1.ovote.local/tls/ca.crt" \
  --peerAddresses 127.0.0.1:9051 \
  --tlsRootCertFiles "$ROOT/crypto-config/peerOrganizations/org2.ovote.local/peers/peer0.org2.ovote.local/tls/ca.crt"

echo
echo "chaincode ${CHAINCODE_NAME}@${CHAINCODE_VERSION} (seq ${CHAINCODE_SEQUENCE}) committed on ${CHANNEL_NAME}."
