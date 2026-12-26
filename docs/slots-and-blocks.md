# Stream slots and blocks

## Slots

```ts
import { VeltraGrpc } from '@veltradata/grpc'

const client = new VeltraGrpc({ endpoint: process.env.GRPC_ENDPOINT! })
const stream = client.subscribe({ slots: true })

stream.on('slot', (s) => console.log(s.slot, s.status, 'parent', s.parent))
stream.on('error', (e) => console.error(e.message))
```

`status` is `PROCESSED`, `CONFIRMED` or `FINALIZED`. With `slots: true` one slot can arrive once
per status. To receive only the subscription's commitment level, filter by it:

```ts
import { VeltraGrpc } from '@veltradata/grpc'

const client = new VeltraGrpc({ endpoint: process.env.GRPC_ENDPOINT! })
const stream = client.subscribe({
  slots: { filterByCommitment: true },
  commitment: 'finalized',
})
stream.on('slot', (s) => console.log('finalized', s.slot))
stream.on('error', (e) => console.error(e.message))
```

## Block metadata

`blocksMeta` is the light option: blockhash, time and transaction count, without transactions.

```ts
import { VeltraGrpc } from '@veltradata/grpc'

interface BlockMeta {
  slot: string
  blockhash: string
  block_time: { timestamp: string } | null
  executed_transaction_count: string
}

const client = new VeltraGrpc({ endpoint: process.env.GRPC_ENDPOINT! })
const stream = client.subscribe({ blocksMeta: true })

stream.on('blockMeta', ({ raw }) => {
  const b = raw as BlockMeta
  console.log(b.slot, b.blockhash, b.executed_transaction_count, 'transactions')
})
stream.on('error', (e) => console.error(e.message))
```

## Full blocks

```ts
import { VeltraGrpc } from '@veltradata/grpc'

const client = new VeltraGrpc({ endpoint: process.env.GRPC_ENDPOINT! })
const stream = client.subscribe({
  blocks: { includeTransactions: true, accountInclude: ['PROGRAM_ID'] },
})

stream.on('block', (b) => {
  const { transactions } = b.raw as { transactions: unknown[] }
  console.log('block', b.slot, b.blockhash, transactions.length, 'matching transactions')
})
stream.on('error', (e) => console.error(e.message))
```

Block filter fields: `accountInclude`, `includeTransactions` (default `true`), `includeAccounts`
(default `false`) and `includeEntries` (default `false`). Some providers disable full blocks or
charge extra for them. For a few accounts, a transaction stream is cheaper.

## Which commitment to use

| Commitment | Speed | Can it be rolled back? | Use for |
| --- | --- | --- | --- |
| `processed` | fastest | yes | trading signals where speed matters most |
| `confirmed` (default) | slightly later | very unlikely | most applications |
| `finalized` | many seconds later | no | accounting and payments |
