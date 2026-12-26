# API reference

Everything is a named export of `@veltradata/grpc`.

## new VeltraGrpc(config)

| Option | Type | Default | Meaning |
| --- | --- | --- | --- |
| `endpoint` | `string` | none | endpoint URL. Required unless `endpoints` is set |
| `endpoints` | `string[]` | none | several endpoints to fail over between. Used instead of `endpoint` when both are set |
| `token` | `string` | none | sent as `x-token` |
| `pingIntervalMs` | `number` | `20000` | time between pings. `0` turns them off |
| `reconnect` | `ReconnectOptions` | see below | retry behaviour |
| `logger` | `Logger` | silent | for example `console` |

Throws if neither `endpoint` nor `endpoints` is given.

### ReconnectOptions

| Option | Default | Meaning |
| --- | --- | --- |
| `enabled` | `true` | `false` emits `close` after the first drop |
| `initialDelayMs` | `1000` | first retry delay |
| `maxDelayMs` | `30000` | longest delay, before jitter |
| `factor` | `2` | growth per attempt |
| `jitter` | `0.2` | up to this fraction added at random |
| `maxAttempts` | `0` | failures in a row before giving up. `0` never gives up |

## client.subscribe(options): GeyserStream

Opens a stream and returns it immediately. Include only what you need.

| Option | Type |
| --- | --- |
| `transactions` | `true`, a `TransactionFilter`, or `{ name: TransactionFilter }` |
| `accounts` | an `AccountFilter`, or `{ name: AccountFilter }` |
| `slots` | `true`, a `SlotFilter`, or `{ name: SlotFilter }` |
| `blocks` | a `BlockFilter`, or `{ name: BlockFilter }` |
| `blocksMeta` | `true` |
| `commitment` | `'processed'`, `'confirmed'` (default) or `'finalized'` |

```ts
import { VeltraGrpc } from '@veltradata/grpc'

const client = new VeltraGrpc({ endpoint: process.env.GRPC_ENDPOINT! })
const stream = client.subscribe({
  transactions: { accountInclude: ['WALLET_ADDRESS'] },
  accounts: { account: ['ACCOUNT_ADDRESS'] },
  slots: true,
  commitment: 'confirmed',
})
stream.on('transaction', (tx) => console.log('tx', tx.signature))
stream.on('account', (a) => console.log('account', a.pubkey, a.lamports))
stream.on('slot', (s) => console.log('slot', s.slot))
stream.on('error', (e) => console.error(e.message))
```

## GeyserStream

`on`, `once` and `off` are typed per event. `close(): Promise<void>` stops the stream for good.

| Event | Payload |
| --- | --- |
| `transaction` | `{ signature, slot, isVote, filters, raw }` |
| `account` | `{ pubkey, owner, slot, lamports, executable, isStartup, data, filters, raw }` |
| `slot` | `{ slot, parent?, status, filters }` |
| `block` | `{ slot, blockhash, filters, raw }` |
| `blockMeta` | `{ raw, filters }` |
| `data` | every raw message, pings included |
| `connect` | none. Stream opened and subscription sent |
| `disconnect` | `{ error? }` |
| `reconnect` | `{ attempt, delayMs }` |
| `error` | `Error`, with a gRPC status in `code` when the server sent one |
| `close` | none. Gave up reconnecting |

## new ConnectionPool(config)

Takes every `VeltraGrpc` option plus `size` (default `4`).

- `subscribe(options)` opens a stream on the next client in rotation
- `closeAll()` closes every stream opened through the pool
- `openCount` is the number of streams opened since the last `closeAll()`

## new ResilientStream(config)

The generic core. See the guide on using it with any gRPC service. Methods: `start()`,
`write(message)` and `close()`.

## buildSubscribeRequest(options)

Returns the protobuf `SubscribeRequest` that `subscribe(options)` sends. Useful in tests.

## Not supported

Entry streams, account data slices, account `memcmp` and `datasize` filters, replay from a past
slot, and Yellowstone's unary methods such as `GetLatestBlockhash`.
