# Local Fabric voting rehearsal

Use a disposable checkout and a local Docker engine. Two peer organizations
(Org1MSP and Org2MSP) endorse transactions on `ovote-channel`. Each runs one
peer and one Go chaincode service. A single Raft orderer batches transactions
in groups of up to ten with a two-second timeout. All five containers share
one machine. This setup cannot demonstrate independent custody or Raft failover.

## Start from the repository root

Use Linux, Bash, Go 1.23+, Node 24, pnpm 10, Python 3 with `cryptography`,
curl, tar, Docker with Compose v2 and the Fabric 2.5 images. The bootstrap
script downloads the Fabric CLI tools from GitHub into this checkout.

```bash
pnpm install --frozen-lockfile
pnpm build
cd deploy/fabric
bash scripts/bootstrap-binaries.sh
bash scripts/network-up.sh
bash scripts/chaincode-deploy.sh
python3 scripts/issue-test-relay.py
bash scripts/smoke-test.sh
cd ../..
```

The peers use Fabric's external chaincode builder. The chaincode ports stay
inside the Docker network and use plaintext there. The API connects to the
Org1 gateway over TLS on loopback. Keep this network isolated. Do not connect
other containers to it or expose the host ports.

The default cryptogen administrator lacks the required application attributes.
The Python helper uses the disposable Org1 CA to issue a two-day client
certificate with the admin, registrar and trustee roles for the test API.
Never reuse these keys or the helper with a live CA. An independently operated
consortium needs its own enrollment, role separation and trust policies.

## Exercise the API

Run in a dedicated shell. Each test creates an election on the ledger. Test
voter records and OTPs stay in a temporary database and a local mail fixture.
Use only synthetic data. Keep the generated key directories out of archives.

```bash
source deploy/fabric/scripts/relay-env.sh
pnpm --filter @ovote/api exec vitest run src/e2e.test.ts
OVOTE_TEST_RACE=1 pnpm --filter @ovote/api exec vitest run src/e2e.test.ts
OVOTE_TEST_VOTERS=100 OVOTE_TEST_CONCURRENCY=10 \
  pnpm --filter @ovote/api exec vitest run src/e2e.test.ts
```

The race submits the same signed ballot ten times. Expect one success and
nine conflicts. In load mode the test prepares distinct credentials and
encrypted ballots through the real API handlers with Fastify injection.
It uses the 2048-bit test setting for the registrar key. The default is 3072.
Only ballot submission uses HTTP sockets, with a different Linux loopback
address per voter. The API and load generator share a Node process.
Each HTTP response includes gateway commit confirmation on success.

The JSON line shows the election ID, preparation time, HTTP status counts,
successful submissions per second, and latency percentiles in milliseconds.
Wait for the test to finish. It checks ballot IDs, closes voting, submits
two trustees' shares and checks the published result against the known votes.
Use the printed election ID to compare both peers when writes have stopped.

```bash
bash deploy/fabric/scripts/smoke-test.sh "$AGENDA_ID" 100
bash deploy/fabric/scripts/check-endorsements.sh
```

The endorsement check reads the orderer's blocks. Its counts include proposals
invalidated during commit. Only the peer state comparison counts recorded votes.

## Test loss of one peer

On an idle network after at least one election, the following command stops
Org2, checks the read and write paths, restarts Org2 and creates a new draft.
It needs the built API and the same checkout that started Docker.

```bash
bash deploy/fabric/scripts/test-peer-recovery.sh --interrupt-local-org2
```

## Clean up

Exit the rehearsal shell to clear its environment variables. To permanently
delete the local test ledger, containers, test keys and chaincode executable,
run this from the original checkout.

```bash
bash deploy/fabric/scripts/network-down.sh --wipe-test-state
```

The downloaded tools and images remain cached. Use a new directory for a new
network if you need to keep a previous ledger, and stop the old containers first.

## Browser check

With Python Playwright and Chromium installed, run the following in the
rehearsal shell from the repository root while port 5173 is free.

```bash
python3 tests/browser_rehearsal.py --test-fabric
```

The test creates its own election, opens the ballot on a narrow viewport,
drops the successful response, checks the receipt and publishes the tally.
Without the flag, the browser test and ordinary demo use memory storage.
