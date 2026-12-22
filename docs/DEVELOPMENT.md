# Development environment

Run commands from the repository root on macOS or Linux. Install [mise](https://mise.jdx.dev/) first. On macOS with Homebrew, run `brew install mise`.

## One-time setup

Review [`.mise.toml`](../.mise.toml) before running its tasks. It pins Node.js 24.15.0 and Go 1.26.2. Corepack reads the pnpm 10.33.1 pin from [package.json](../package.json).

```sh
mise trust
mise run bootstrap
mise run doctor
mise exec -- pnpm install --frozen-lockfile
mise exec -- pnpm -r --if-present build
```

The bootstrap task installs the runtimes and creates local Corepack shims. Install the workspace dependencies separately as shown above. If `doctor` cannot find pnpm, rerun `mise run bootstrap` and check that `.cache/bin` contains the shims.

## Daily commands

| Task | Command |
|---|---|
| Start the API in watch mode | `mise run api:dev` |
| Start the web client | `mise run web:dev` |
| Check TypeScript types | `mise exec -- pnpm -r --if-present typecheck` |
| Run workspace tests | `mise exec -- pnpm -r --if-present test` |
| Run Go tests from the chaincode module | `mise run chaincode:test` |

## Start the API and web client

After the one-time setup, use two terminals in the repository root.
Leave `OVOTE_SMTP_URL` unset for this local rehearsal.

```sh
mise exec -- env OVOTE_ADMIN_BOOTSTRAP_EMAIL=admin@example.test pnpm --filter @ovote/api run dev
```

In a second terminal at the repository root, check the API and start the web client.

```sh
curl -fsS http://127.0.0.1:3000/health
mise run web:dev
```

The health check should return `{"status":"ok","chain":"memory"}`. Open [the web client](http://localhost:5173), enter `admin@example.test` and use the six-digit code printed in the API terminal. Keep those logs private. Restarting the API clears the in-memory bulletin board.

See the [local demo](../README.md#quick-start) for an isolated rehearsal, or the
[Compose](../deploy/compose/README.md) and [Fabric](../deploy/fabric/README.md) guides
for container setup.

## Where files go

mise manages runtime installations under its data directory, normally `~/.local/share/mise/installs`. The project keeps Go caches in `.cache/go`, the pnpm store in `.cache/pnpm/store` and shims in `.cache/bin`. Other projects may use the same Node and Go installations.

Use `mise exec -- <command>` to run a command with the project tools without editing your shell profile. For automatic activation in zsh, follow the [mise activation guide](https://mise.jdx.dev/getting-started.html).
