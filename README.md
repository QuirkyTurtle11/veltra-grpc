# veltra-grpc

A production-ready [Yellowstone gRPC](https://github.com/rpcpool/yellowstone-grpc) client for
Solana. Stream accounts, transactions, slots, and blocks over a **typed, self-healing**
connection: automatic reconnect, subscription recovery, heartbeats, backoff, pooling, and
failover, without ever touching protobuf or grpc-js internals.

```ts
import { VeltraGrpc } from '@veltradata/grpc'

const client = new VeltraGrpc({
  endpoint: process.env.GRPC_ENDPOINT!, // https://your-endpoint:443
  token: process.env.GRPC_X_TOKEN,
})

const stream = client.subscribe({
  transactions: { accountInclude: ['WALLET_OR_PROGRAM_ADDRESS'] },
  commitment: 'confirmed',
})

stream.on('transaction', (tx) => console.log(tx.signature, 'in slot', tx.slot))
stream.on('reconnect', ({ attempt, delayMs }) => console.warn(`retry ${attempt} in ${delayMs}ms`))
stream.on('error', (e) => console.error(e.message)) // always attach this

process.on('SIGINT', async () => {
  await stream.close()
  process.exit(0)
})
```

## Why

The raw Yellowstone stream is a bare gRPC duplex: you decode protobuf yourself, and any
network blip silently drops your subscription. Every serious consumer re-implements the same
plumbing: reconnect loops, ping heartbeats, re-sending the subscribe request, decoding
`bytes` fields to base58. `veltra-grpc` is that plumbing, done once and done right.

## Install

```bash
npm install @veltradata/grpc
```

Requires Node.js 18+.

## Features

- **Typed events**: `transaction`, `account`, `slot`, `block` with decoded base58
  signatures/pubkeys and numeric slots. No protobuf in your code.
- **Automatic reconnect** with exponential backoff + jitter.
- **Subscription recovery**: your subscribe request is re-sent on every reconnect, so the
  stream resumes itself.
- **Heartbeats**: application-level pings keep the stream alive through idle periods, on top
  of tuned TCP/HTTP2 keepalive.
- **Failover**: pass multiple endpoints; the client rotates to the next on failure.
- **Connection pooling**: spread many subscriptions across several channels.
- **Authentication**: `x-token` handled for you.

## Run an example

```bash
git clone https://github.com/QuirkyTurtle11/veltra-grpc && cd veltra-grpc && npm install
GRPC_ENDPOINT=https://your-endpoint:443 GRPC_X_TOKEN=your-token \
  npx tsx examples/subscribe-slots.ts
```

## Guides

- [Getting started](./docs/getting-started.md)
- [Complete example: a wallet tracker](./docs/wallet-tracker.md): every feature in one program
- [Transactions](./docs/transactions.md): wallet filters, token balance changes, logs
- [Accounts](./docs/accounts.md): program accounts, decoding token accounts
- [Slots and blocks](./docs/slots-and-blocks.md)
- [Reconnection, errors and missed data](./docs/reconnection-and-errors.md)
- [Running in production](./docs/production.md): many wallets, backpressure, stalls, shutdown
- [Any gRPC service](./docs/any-grpc-service.md)
- [API reference](./docs/api-reference.md)
- [Troubleshooting](./docs/troubleshooting.md)

## License

MIT
