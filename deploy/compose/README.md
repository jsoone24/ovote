# Run ovote with Docker Compose

The default stack runs the Fastify API and the nginx web client with an in-memory bulletin board. Docker Compose does not start Fabric. For a Fabric deployment, start the [test network](../fabric/README.md) separately.

## Quick start

Use Docker Compose 2.24.4 or later. From the repository root, create a local configuration. Keep an existing `.env` if you already have one.

```sh
cd deploy/compose
test -f .env || cp .env.example .env
```

For a local demo, set `OVOTE_CHAIN_DRIVER=memory` and use a test address for `OVOTE_ADMIN_BOOTSTRAP_EMAIL`. The base Compose file passes empty SMTP strings when mail settings are missing. The API rejects those values. Save the following as `compose.local.yaml` in this directory to omit both settings and bind the demo to localhost.

```yaml
services:
  api:
    environment:
      OVOTE_SMTP_URL: !reset null
      OVOTE_SMTP_FROM: !reset null
    ports: !override ["127.0.0.1:3000:3000"]
  web:
    ports: !override ["127.0.0.1:5173:80"]
```

Run these commands in the same shell.

```sh
export COMPOSE_FILE=docker-compose.yaml:compose.local.yaml
docker compose config --quiet
docker compose up --build -d
docker compose logs -f api
```

When the API is listening, open [the web client](http://localhost:5173). Sign in with the bootstrap email and read the code in the API logs. Check [API health](http://localhost:3000/health) for `"chain":"memory"`. Use this setup only with test accounts. Keep login codes and logs private.

## Tear down

Press Ctrl+C to stop following logs. In the same shell, run `docker compose down` to stop the stack and keep the SQLite volume. The in-memory bulletin board disappears when the API stops. Use `docker compose down -v` only to erase the volume as well, including its database and locally generated key.

## Fabric mode

For a local Fabric test with the same console mailer, keep the local override above. For SMTP delivery, omit that override and configure a valid `OVOTE_SMTP_URL` and `OVOTE_SMTP_FROM` instead.

When `OVOTE_CHAIN_DRIVER=fabric` is set, the API needs:

- the Fabric gateway environment variables (`OVOTE_FABRIC_CHANNEL`,
  `OVOTE_FABRIC_CHAINCODE`, `OVOTE_FABRIC_MSP_ID`,
  `OVOTE_FABRIC_PEER_ENDPOINT`, `OVOTE_FABRIC_PEER_HOSTNAME_OVERRIDE`,
  `OVOTE_FABRIC_TLS_ROOT_CERT`, `OVOTE_FABRIC_SIGNCERT`,
  `OVOTE_FABRIC_KEYSTORE_DIR`) — all passed through from the host `.env`
- the cryptogen/fabric-ca output bind-mounted inside the container at
  `/fabric` (set `OVOTE_FABRIC_CRYPTO_HOST_DIR` to the host directory that
  contains the `peerOrganizations/...` tree)

Apply the fabric overlay file on top of the main compose stack:

```bash
export OVOTE_CHAIN_DRIVER=fabric
export OVOTE_FABRIC_CRYPTO_HOST_DIR=$(pwd)/../fabric/crypto-config
docker compose \
  -f docker-compose.yaml \
  -f compose.local.yaml \
  -f docker-compose.fabric.yaml \
  up --build
```

See the [Fabric guide](../fabric/README.md) for notes on the `ovote.role` certificate
attribute the API identity needs.
