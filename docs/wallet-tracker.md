# Complete example: a production wallet tracker

One program that uses the whole library: it follows several wallets, tells them apart, survives
disconnects without missing or repeating a transaction, fails over between endpoints, restarts a
stalled stream, and shuts down cleanly. Copy it and replace `save()`.

```bash
npm install @veltradata/grpc
GRPC_ENDPOINTS=https://primary:443,https://backup:443 GRPC_X_TOKEN=your-token \
SOLANA_RPC_URL=https://your-rpc WALLETS=WALLET_1,WALLET_2 npx tsx tracker.ts
```

```ts
// tracker.ts
import { VeltraGrpc, type GeyserStream } from '@veltradata/grpc'

const list = (name: string) => (process.env[name] ?? '').split(',').filter(Boolean)
const wallets = list('WALLETS')
const endpoints = list('GRPC_ENDPOINTS')
const rpcUrl = process.env.SOLANA_RPC_URL
if (!wallets.length || !endpoints.length || !rpcUrl) {
  throw new Error('Set WALLETS, GRPC_ENDPOINTS and SOLANA_RPC_URL')
}

interface Trade {
  wallet: string
  signature: string
  slot: number
}

// --- Processing: a bounded queue, so slow storage never blocks the stream ---

const queue: Trade[] = []
let draining = false

async function save(trades: Trade[]) {
  console.log('saving', trades) // replace with your database insert
}

async function drain() {
  if (draining) return
  draining = true
  while (queue.length) {
    const batch = queue.slice(0, 100)
    try {
      await save(batch)
      queue.splice(0, batch.length)
    } catch (e) {
      console.error('save failed, retrying in 1s:', e)
      await new Promise((resolve) => setTimeout(resolve, 1000))
    }
  }
  draining = false
}

const seen = new Set<string>()
const lastSignature = new Map<string, string>()

function handle(trade: Trade) {
  const key = `${trade.wallet}:${trade.signature}`
  if (seen.has(key)) return // already handled, live or by backfill
  if (queue.length >= 10_000) {
    console.error('queue full, dropping', trade.signature)
    return
  }
  seen.add(key)
  if (seen.size > 50_000) seen.delete(seen.values().next().value!)
  lastSignature.set(trade.wallet, trade.signature)
  queue.push(trade)
  void drain()
}

// --- Backfill: the stream does not replay what was sent while disconnected ---

async function backfill(wallet: string, until: string) {
  const res = await fetch(rpcUrl!, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'getSignaturesForAddress',
      params: [wallet, { until, limit: 1000, commitment: 'confirmed' }],
    }),
  })
  const { result, error } = (await res.json()) as {
    result?: Array<{ signature: string; slot: number; err: unknown }>
    error?: { message: string }
  }
  if (!result) throw new Error(error?.message ?? `RPC answered ${res.status}`)
  for (const t of result.reverse()) {
    if (!t.err) handle({ wallet, signature: t.signature, slot: t.slot })
  }
}

// --- Streaming ---

const client = new VeltraGrpc({
  endpoints, // moves to the next one after each failure
  token: process.env.GRPC_X_TOKEN,
  reconnect: { initialDelayMs: 500, maxDelayMs: 15_000, factor: 2, jitter: 0.2 },
})

let stream: GeyserStream
let lastMessageAt = Date.now()

function start() {
  lastMessageAt = Date.now()
  stream = client.subscribe({
    // One named filter per wallet: tx.filters then says which wallet matched.
    transactions: Object.fromEntries(wallets.map((w) => [w, { accountInclude: [w] }])),
    slots: true, // constant traffic, used below to notice a stall
    commitment: 'confirmed',
  })

  stream.on('connect', () => {
    console.log('connected')
    for (const [wallet, signature] of lastSignature) {
      backfill(wallet, signature).catch((e) => console.error('backfill failed:', e.message))
    }
  })
  stream.on('slot', () => (lastMessageAt = Date.now()))
  stream.on('transaction', (tx) => {
    for (const wallet of tx.filters) handle({ wallet, signature: tx.signature, slot: tx.slot })
  })
  stream.on('disconnect', ({ error }) => console.warn('disconnected:', error?.message ?? 'ended'))
  stream.on('reconnect', ({ attempt, delayMs }) => console.warn(`retry ${attempt} in ${delayMs}ms`))
  stream.on('error', (e) => {
    const code = (e as Error & { code?: number }).code
    console.error('stream error', code, e.message)
    if (code === 16) process.exit(1) // UNAUTHENTICATED: retrying cannot fix a bad token
  })
}

const watchdog = setInterval(async () => {
  if (Date.now() - lastMessageAt < 60_000) return
  console.error('no messages for 60s, restarting the stream')
  lastMessageAt = Date.now()
  await stream.close()
  start()
}, 5_000)

async function shutdown() {
  clearInterval(watchdog)
  await stream.close() // stop new work, then finish what is queued
  while (queue.length || draining) await new Promise((resolve) => setTimeout(resolve, 100))
  process.exit(0)
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)

start()
```

## How it works

| Need | How it is met |
| --- | --- |
| Reconnect and re-subscribe | automatic, no code needed |
| Failover | several `endpoints`, tried in order |
| Know which wallet matched | one named filter per wallet, read from `tx.filters` |
| No missed transactions | `getSignaturesForAddress` from the last signature on every `connect` |
| No duplicates | the `seen` set, shared by the stream and the backfill |
| Slow database | a bounded queue, saved in batches and retried |
| Stalled server | the slot stream doubles as a heartbeat |
| Clean shutdown | `stream.close()`, then the queue is emptied |

State is kept in memory. To survive a restart too, store `lastSignature` in your database. For
hundreds of wallets, use one filter with a long `accountInclude` list, since providers limit the
number of named filters.
