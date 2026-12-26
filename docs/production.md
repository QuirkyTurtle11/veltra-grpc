# Running in production

## Many wallets: one filter first, a pool second

One stream with many addresses in `accountInclude` is the cheapest way to watch many wallets.
Providers often limit both streams per token and addresses per filter, so split the list only
when you reach the address limit. `ConnectionPool` spreads those streams across clients.

```ts
import { ConnectionPool } from '@veltradata/grpc'

const wallets: string[] = ['WALLET_ADDRESS_1', 'WALLET_ADDRESS_2']
const PER_STREAM = 500 // check your provider's limit

const pool = new ConnectionPool({
  endpoint: process.env.GRPC_ENDPOINT!,
  token: process.env.GRPC_X_TOKEN,
  size: 4, // clients to rotate between, default 4
})

for (let i = 0; i < wallets.length; i += PER_STREAM) {
  const stream = pool.subscribe({
    transactions: { accountInclude: wallets.slice(i, i + PER_STREAM) },
  })
  stream.on('transaction', (tx) => console.log(tx.signature))
  stream.on('error', (e) => console.error(e.message))
}

process.on('SIGTERM', async () => {
  await pool.closeAll()
  process.exit(0)
})
```

A transaction touching wallets in two streams arrives twice, so deduplicate by signature.

## Keep handlers fast (backpressure)

Handlers run synchronously on the event loop and the stream does not wait for a promise you
return. Slow work such as a database write should go through a bounded queue. Otherwise memory
grows, and the server may disconnect a client that reads too slowly.

```ts
import { VeltraGrpc, type TransactionUpdate } from '@veltradata/grpc'

const MAX_QUEUE = 10_000
const BATCH = 100
const queue: TransactionUpdate[] = []
let draining = false
let dropped = 0

async function saveBatch(batch: TransactionUpdate[]) {
  // Replace with your database insert.
  console.log('saved', batch.length)
}

async function drain() {
  if (draining) return
  draining = true
  try {
    while (queue.length) await saveBatch(queue.splice(0, BATCH))
  } catch (e) {
    console.error('save failed:', e)
  } finally {
    draining = false
  }
}

const client = new VeltraGrpc({ endpoint: process.env.GRPC_ENDPOINT! })
const stream = client.subscribe({ transactions: { accountInclude: ['PROGRAM_ID'] } })

stream.on('transaction', (tx) => {
  if (queue.length >= MAX_QUEUE) {
    dropped++ // alert on this: the consumer is too slow
    return
  }
  queue.push(tx)
  void drain()
})
stream.on('error', (e) => console.error(e.message))
```

## Change a subscription while running

A stream's filters are fixed when it opens. To add or remove wallets, open the new stream, wait
for its first message, then close the old one. The two overlap briefly, so nothing is missed.
Deduplicate by signature.

```ts
import { VeltraGrpc, type GeyserStream } from '@veltradata/grpc'

const client = new VeltraGrpc({ endpoint: process.env.GRPC_ENDPOINT! })
const seen = new Set<string>()
let current: GeyserStream | undefined

function watch(wallets: string[]) {
  const previous = current
  const next = client.subscribe({
    transactions: { accountInclude: wallets },
    slots: true, // guarantees a first message even when the wallets are quiet
  })
  next.on('transaction', (tx) => {
    if (seen.has(tx.signature)) return
    seen.add(tx.signature)
    console.log(tx.signature)
  })
  next.on('error', (e) => console.error(e.message))
  next.once('slot', () => void previous?.close())
  current = next
}

watch(['WALLET_ADDRESS_1'])
setTimeout(() => watch(['WALLET_ADDRESS_1', 'WALLET_ADDRESS_2']), 60_000)
```

## Detect a stalled stream

Pings keep an idle stream open, but a server can stay connected and stop sending. Subscribe to
slots next to your data as a heartbeat: slots are constant, so silence means trouble.

```ts
import { VeltraGrpc } from '@veltradata/grpc'

const client = new VeltraGrpc({ endpoint: process.env.GRPC_ENDPOINT! })

function start() {
  let lastMessage = Date.now()
  const stream = client.subscribe({
    transactions: { accountInclude: ['WALLET_ADDRESS'] },
    slots: true,
  })
  stream.on('slot', () => (lastMessage = Date.now()))
  stream.on('transaction', (tx) => console.log(tx.signature))
  stream.on('error', (e) => console.error(e.message))

  const timer = setInterval(async () => {
    if (Date.now() - lastMessage < 30_000) return
    console.error('no slots for 30s, restarting the stream')
    clearInterval(timer)
    await stream.close()
    start()
  }, 5_000)
}

start()
```

## Logging

The client is silent by default. Pass `console`, or any object with `debug`, `info`, `warn` and
`error` methods such as a pino logger:

```ts
import { VeltraGrpc } from '@veltradata/grpc'

const client = new VeltraGrpc({ endpoint: process.env.GRPC_ENDPOINT!, logger: console })
```
