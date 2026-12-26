# Getting started with @veltradata/grpc

Stream live Solana data from any Yellowstone gRPC (Geyser) endpoint in TypeScript or JavaScript.

## Install

```bash
npm install @veltradata/grpc
```

Requires Node.js 18 or newer. The package is ESM only: use `import`, and set `"type": "module"`
in `package.json` or use the `.mts` / `.mjs` extension. TypeScript types are included.

You also need a Yellowstone gRPC endpoint and, usually, its `x-token`. These come from your RPC
provider or your own validator. This library is a client and does not provide an endpoint.

## Connect and confirm it works

Slots arrive several times a second, so this is the quickest check that the endpoint and token
are right.

```ts
import { VeltraGrpc } from '@veltradata/grpc'

const client = new VeltraGrpc({
  endpoint: process.env.GRPC_ENDPOINT!, // e.g. https://your-endpoint:443
  token: process.env.GRPC_X_TOKEN, // sent as the x-token header
})

const stream = client.subscribe({ slots: true })

stream.on('slot', (s) => console.log(`slot ${s.slot} (${s.status})`))
stream.on('error', (e) => console.error('stream error:', e.message))

process.on('SIGINT', async () => {
  await stream.close()
  process.exit(0)
})
```

```bash
GRPC_ENDPOINT=https://your-endpoint:443 GRPC_X_TOKEN=your-token npx tsx slots.ts
```

`subscribe()` returns immediately and connects in the background. There is no `connect()` to
call. It reconnects and re-sends the subscription by itself until you call `stream.close()`.

Always attach an `error` handler. Node.js throws when an `error` event has no listener, so a
brief network failure would otherwise crash the process.

## Endpoint formats

| Value | Connects to |
| --- | --- |
| `https://host:443` | TLS on port 443 |
| `https://host` or `host` | TLS on port 443 |
| `http://host:10000` | plaintext on port 10000 |
| `http://host` | plaintext on port 80 |
