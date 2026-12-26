# Stream Solana transactions

## Watch one or more wallets

`accountInclude` matches a transaction that touches **any** of the listed accounts. Put many
wallets in one filter instead of opening a stream for each.

```ts
import { VeltraGrpc } from '@veltradata/grpc'

const wallets = ['WALLET_ADDRESS_1', 'WALLET_ADDRESS_2']

const client = new VeltraGrpc({
  endpoint: process.env.GRPC_ENDPOINT!,
  token: process.env.GRPC_X_TOKEN,
})

const stream = client.subscribe({
  transactions: { accountInclude: wallets, vote: false, failed: false },
  commitment: 'confirmed',
})

stream.on('transaction', (tx) => {
  console.log(`https://solscan.io/tx/${tx.signature}`, 'slot', tx.slot)
})
stream.on('error', (e) => console.error(e.message))
```

## Transaction filter fields

| Field | Matches | Default |
| --- | --- | --- |
| `accountInclude` | transactions touching **any** of these accounts | `[]` (no restriction) |
| `accountRequired` | transactions touching **all** of these accounts | `[]` |
| `accountExclude` | drops transactions touching any of these accounts | `[]` |
| `signature` | one specific transaction | none |
| `vote` | `true` for vote transactions, `false` for non-vote | `false` |
| `failed` | `true` for failed transactions, `false` for successful | `false` |

Fields combine with AND. This matches one wallet using one program:

```ts
import { VeltraGrpc } from '@veltradata/grpc'

const client = new VeltraGrpc({ endpoint: process.env.GRPC_ENDPOINT! })

const stream = client.subscribe({
  transactions: { accountRequired: ['WALLET_ADDRESS', 'PROGRAM_ID'] },
})
stream.on('transaction', (tx) => console.log(tx.signature))
stream.on('error', (e) => console.error(e.message))
```

`transactions: true` streams every successful non-vote transaction on the network. That is a very
large volume, so filter whenever you can.

## Tell several filters apart

Pass a map of named filters. The names a transaction matched are in `tx.filters`.

```ts
import { VeltraGrpc } from '@veltradata/grpc'

const client = new VeltraGrpc({ endpoint: process.env.GRPC_ENDPOINT! })

const stream = client.subscribe({
  transactions: {
    pumpfun: { accountInclude: ['6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P'] },
    raydium: { accountInclude: ['675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8'] },
  },
})
stream.on('transaction', (tx) => {
  if (tx.filters.includes('pumpfun')) console.log('pump.fun', tx.signature)
  if (tx.filters.includes('raydium')) console.log('raydium', tx.signature)
})
stream.on('error', (e) => console.error(e.message))
```

A filter must not be named after a filter field such as `vote` or `signature`, because the map
would be read as a single filter.

## Read token balance changes (detect buys and sells)

`TransactionUpdate` surfaces `signature`, `slot`, `isVote` and `filters`. Everything else is in
`tx.raw`, the decoded protobuf message. Its field names are snake_case, 64-bit integers are
strings, and byte fields are `Buffer`s.

This prints how much of each token a wallet gained or lost, which is how you spot a swap:

```ts
import { VeltraGrpc } from '@veltradata/grpc'

const WALLET = 'WALLET_ADDRESS'

interface TokenBalance {
  mint: string
  owner: string
  ui_token_amount: { amount: string; decimals: number }
}
interface RawTransaction {
  transaction: {
    meta: { fee: string; pre_token_balances: TokenBalance[]; post_token_balances: TokenBalance[] }
  }
}

function tokenChanges(raw: unknown, owner: string): Map<string, number> {
  const { meta } = (raw as RawTransaction).transaction
  const changes = new Map<string, number>()
  const add = (balances: TokenBalance[], sign: 1 | -1) => {
    for (const b of balances) {
      if (b.owner !== owner) continue
      const amount = Number(b.ui_token_amount.amount) / 10 ** b.ui_token_amount.decimals
      changes.set(b.mint, (changes.get(b.mint) ?? 0) + sign * amount)
    }
  }
  add(meta.post_token_balances, 1)
  add(meta.pre_token_balances, -1)
  return changes
}

const client = new VeltraGrpc({
  endpoint: process.env.GRPC_ENDPOINT!,
  token: process.env.GRPC_X_TOKEN,
})
const stream = client.subscribe({ transactions: { accountInclude: [WALLET] } })

stream.on('transaction', (tx) => {
  for (const [mint, change] of tokenChanges(tx.raw, WALLET)) {
    if (change !== 0) console.log(change > 0 ? 'received' : 'sent', Math.abs(change), mint)
  }
})
stream.on('error', (e) => console.error(e.message))
```

Native SOL is not a token balance. Compare `meta.pre_balances` and `meta.post_balances`, which
are lamport strings in the same order as the transaction's account keys.

## Read account keys and logs

```ts
import { VeltraGrpc } from '@veltradata/grpc'
import bs58 from 'bs58' // npm install bs58

interface RawTransaction {
  transaction: {
    transaction: { message: { account_keys: Buffer[] } }
    meta: { log_messages: string[] }
  }
}

const client = new VeltraGrpc({ endpoint: process.env.GRPC_ENDPOINT! })
const stream = client.subscribe({ transactions: { accountInclude: ['PROGRAM_ID'] } })

stream.on('transaction', (tx) => {
  const { transaction, meta } = (tx.raw as RawTransaction).transaction
  const feePayer = bs58.encode(transaction.message.account_keys[0])
  console.log(tx.signature, 'paid by', feePayer)
  for (const line of meta.log_messages) console.log('  ', line)
})
stream.on('error', (e) => console.error(e.message))
```

`account_keys` holds only the accounts written in the message. Accounts from address lookup
tables are in `meta.loaded_writable_addresses` and `meta.loaded_readonly_addresses`.
