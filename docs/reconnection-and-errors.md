# Reconnection, errors and missed data

## What happens when the connection drops

Reconnection is on by default. After a drop the client:

1. emits `disconnect`, then `error` if there was one
2. moves to the next endpoint if you gave several
3. emits `reconnect` with the attempt number and delay, then waits
4. opens a new stream, re-sends your subscription, and emits `connect`

You never re-subscribe yourself. The delay is `initialDelayMs * factor ^ attempt`, capped at
`maxDelayMs`, plus up to `jitter` (20%) at random. Receiving any message resets it.

`connect` means the stream was opened and the subscription was sent. It does not prove the
server accepted your token. The first update does.

## Handle every lifecycle event

```ts
import { VeltraGrpc } from '@veltradata/grpc'

const client = new VeltraGrpc({
  endpoints: ['https://primary:443', 'https://backup:443'], // failover, in order
  token: process.env.GRPC_X_TOKEN,
  reconnect: { initialDelayMs: 500, maxDelayMs: 15000, maxAttempts: 10 },
})

const stream = client.subscribe({ transactions: { accountInclude: ['WALLET_ADDRESS'] } })

stream.on('connect', () => console.log('stream open'))
stream.on('disconnect', ({ error }) => console.warn('dropped:', error?.message ?? 'server ended'))
stream.on('reconnect', ({ attempt, delayMs }) => console.warn(`retry ${attempt} in ${delayMs}ms`))
stream.on('error', (e) => console.error(e.message))
stream.on('close', () => {
  console.error('gave up after maxAttempts')
  process.exit(1) // let your process manager restart it
})
stream.on('transaction', (tx) => console.log(tx.signature))
```

`maxAttempts: 0`, the default, retries forever and never emits `close`. Calling `stream.close()`
yourself does not emit `close` either. All endpoints share one `token`. If your providers use
different tokens, create one client for each.

## Stop retrying on a bad token

An authentication failure is retried like any other error, so check the gRPC status code and stop.
`16` is UNAUTHENTICATED and `7` is PERMISSION_DENIED.

```ts
import { VeltraGrpc } from '@veltradata/grpc'

const client = new VeltraGrpc({
  endpoint: process.env.GRPC_ENDPOINT!,
  token: process.env.GRPC_X_TOKEN,
})
const stream = client.subscribe({ slots: true })

stream.on('error', async (e) => {
  const code = (e as Error & { code?: number }).code
  if (code === 16 || code === 7) {
    console.error('token rejected:', e.message)
    await stream.close()
    process.exit(1)
  }
  console.error('will retry:', e.message)
})
```

## Fill the gap after a reconnect

The stream resumes from live data. **Updates sent while you were disconnected are not replayed.**
If you must not miss a transaction, remember the last one you processed, fetch what came after it
over RPC on every reconnect, and ignore duplicates.

```ts
import { VeltraGrpc } from '@veltradata/grpc'

const WALLET = 'WALLET_ADDRESS'
const seen = new Set<string>()
let lastSignature: string | undefined

function handle(signature: string) {
  if (seen.has(signature)) return
  seen.add(signature)
  if (seen.size > 10_000) seen.delete(seen.values().next().value!)
  lastSignature = signature
  console.log('processing', signature)
}

async function backfill() {
  if (!lastSignature) return // first connection, nothing to catch up on
  const res = await fetch(process.env.SOLANA_RPC_URL!, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'getSignaturesForAddress',
      params: [WALLET, { until: lastSignature, limit: 1000, commitment: 'confirmed' }],
    }),
  })
  const { result, error } = (await res.json()) as {
    result?: Array<{ signature: string; err: unknown }>
    error?: { message: string }
  }
  if (!result) throw new Error(error?.message ?? 'RPC request failed')
  // RPC returns newest first; process oldest first.
  for (const t of result.reverse()) if (!t.err) handle(t.signature)
}

const client = new VeltraGrpc({
  endpoint: process.env.GRPC_ENDPOINT!,
  token: process.env.GRPC_X_TOKEN,
})
const stream = client.subscribe({ transactions: { accountInclude: [WALLET] } })

stream.on('connect', () => backfill().catch((e) => console.error('backfill failed:', e.message)))
stream.on('transaction', (tx) => handle(tx.signature))
stream.on('error', (e) => console.error(e.message))
```

One request returns at most 1,000 signatures. After a long outage, page backwards with `before`.
