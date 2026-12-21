# Source only in the local rehearsal shell.
root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
export OVOTE_CHAIN_DRIVER=fabric OVOTE_FABRIC_PEER_ENDPOINT=127.0.0.1:7051
export OVOTE_FABRIC_PEER_HOSTNAME_OVERRIDE=peer0.org1.ovote.local
export OVOTE_FABRIC_TLS_ROOT_CERT="$root/crypto-config/peerOrganizations/org1.ovote.local/peers/peer0.org1.ovote.local/tls/ca.crt"
export OVOTE_FABRIC_SIGNCERT="$root/crypto-config/relay/cert.pem" OVOTE_FABRIC_KEYSTORE_DIR="$root/crypto-config/relay/keystore"
export OVOTE_FABRIC_MSP_ID=Org1MSP OVOTE_FABRIC_CHANNEL=ovote-channel OVOTE_FABRIC_CHAINCODE=ovote
export OVOTE_FABRIC_REHEARSAL=1
