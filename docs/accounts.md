# Stream Solana account updates

## Watch specific accounts

```ts
import { VeltraGrpc } from '@veltradata/grpc'

const client = new VeltraGrpc({
  endpoint: process.env.GRPC_ENDPOINT!,
  token: process.env.GRPC_X_TOKEN,
})

const stream = client.subscribe({
  accounts: { account: ['ACCOUNT_ADDRESS_1', 'ACCOUNT_ADDRESS_2'] },
})

stream.on('account', (a) => {
  console.log(a.pubkey, a.lamports / 1e9, 'SOL', 'slot', a.slot, `${a.data.length} bytes`)
})
stream.on('error', (e) => console.error(e.message))
```

You receive an update when the account changes, not its current state. Read the starting value
with a normal RPC `getAccountInfo` call, then apply updates from the stream.

## Watch every account a program owns

```ts
import { VeltraGrpc } from '@veltradata/grpc'

const client = new VeltraGrpc({ endpoint: process.env.GRPC_ENDPOINT! })

const stream = client.subscribe({ accounts: { owner: ['PROGRAM_ID'] } })
stream.on('account', (a) => console.log(a.pubkey, 'changed in slot', a.slot))
stream.on('error', (e) => console.error(e.message))
```

`account` and `owner` combine with AND. Filtering by data size or by bytes at an offset (memcmp)
is not supported, so narrow further inside your handler.

## Decode an SPL token account

`a.data` is a `Buffer` with the raw account bytes. The SPL token account layout is fixed: mint at
byte 0, owner at byte 32, and the amount as a little-endian u64 at byte 64.

```ts
import { VeltraGrpc } from '@veltradata/grpc'
import bs58 from 'bs58' // npm install bs58

const client = new VeltraGrpc({ endpoint: process.env.GRPC_ENDPOINT! })
const stream = client.subscribe({ accounts: { account: ['TOKEN_ACCOUNT_ADDRESS'] } })

stream.on('account', (a) => {
  if (a.data.length < 72) return // not a token account, or it was closed
  const mint = bs58.encode(a.data.subarray(0, 32))
  const owner = bs58.encode(a.data.subarray(32, 64))
  const amount = a.data.readBigUInt64LE(64) // base units, before decimals
  console.log({ mint, owner, amount })
})
stream.on('error', (e) => console.error(e.message))
```

## Account update fields

| Field | Type | Meaning |
| --- | --- | --- |
| `pubkey` | `string` | account address, base58 |
| `owner` | `string` | owning program, base58 |
| `lamports` | `number` | balance in lamports |
| `slot` | `number` | slot of the change |
| `data` | `Buffer` | raw account bytes |
| `executable` | `boolean` | whether it is a program |
| `isStartup` | `boolean` | sent while the validator was loading its snapshot |
| `filters` | `string[]` | names of the filters it matched |
| `raw` | `unknown` | decoded protobuf, including `write_version` and `txn_signature` |

Two updates to one account in the same slot can be ordered by `write_version` in `raw.account`.
