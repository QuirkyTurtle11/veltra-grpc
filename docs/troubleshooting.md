# Troubleshooting

## Connected, but no data arrives

1. Subscribe to `slots: true`. If slots arrive, the connection is fine and your filter is
   matching nothing.
2. `connect` fires before the server has checked your token. Listen for `error` too.
3. `failed` and `vote` are `false` by default, so failed and vote transactions are left out.
4. `accountRequired` needs **all** of its accounts in one transaction. For any of them, use
   `accountInclude`.
5. Pass `logger: console` to see connections and retries.

## Error codes

| Code | Name | Usual cause |
| --- | --- | --- |
| 3 | INVALID_ARGUMENT | the provider rejected the filter, for example too many addresses |
| 7 | PERMISSION_DENIED | the plan does not include this stream |
| 8 | RESOURCE_EXHAUSTED | too many streams, or a rate limit |
| 12 | UNIMPLEMENTED | not a Yellowstone endpoint, often a normal RPC URL |
| 14 | UNAVAILABLE | wrong host or port, or the server is down |
| 16 | UNAUTHENTICATED | missing or wrong `token` |

```ts
import { VeltraGrpc } from '@veltradata/grpc'

const client = new VeltraGrpc({ endpoint: process.env.GRPC_ENDPOINT!, logger: console })
const stream = client.subscribe({ slots: true })
stream.on('error', (e) => {
  console.error('gRPC code', (e as Error & { code?: number }).code, e.message)
})
```

## The process crashes with an unhandled 'error' event

Add `stream.on('error', ...)`. Node.js throws when an `error` event has no listener.

## require() of ES Module not supported

The package is ESM only. Use `import`, or `await import('@veltradata/grpc')` from CommonJS.

## The process does not exit

An open stream keeps Node.js running. Call `await stream.close()`, or `await pool.closeAll()`.

## Transactions are missing after a network drop

Updates sent while disconnected are not replayed. Fetch them over RPC, as shown in the guide on
reconnection, errors and missed data.
