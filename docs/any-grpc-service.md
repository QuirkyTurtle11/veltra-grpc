# Use the reconnecting core with any gRPC service

`ResilientStream` is the engine under `VeltraGrpc`, and it knows nothing about Solana. Give it a
proto file and any **bidirectional streaming** method, and you get reconnect, backoff, pings,
failover and subscription recovery. Unary and one-way streaming methods are not supported.

```ts
import { fileURLToPath } from 'node:url'
import { ResilientStream } from '@veltradata/grpc'

const stream = new ResilientStream({
  endpoints: ['https://primary:443', 'https://backup:443'],
  connection: {
    protoPath: fileURLToPath(new URL('./prices.proto', import.meta.url)), // absolute path
    service: 'market.v1.Prices', // package and service name from the proto
    method: 'Subscribe', // exactly as written in the proto
    authMetadata: { authorization: `Bearer ${process.env.API_TOKEN}` },
  },
  onOpen: (send) => send({ symbols: ['SOL', 'BTC'] }), // runs on every connect
  ping: { message: () => ({ ping: {} }), intervalMs: 20000 }, // omit if there is no ping message
  reconnect: { maxAttempts: 0 },
}).start()

stream.on('data', (message) => console.log(message))
stream.on('reconnect', ({ attempt, delayMs }) => console.warn(`retry ${attempt} in ${delayMs}ms`))
stream.on('error', (e) => console.error(e.message))
```

For the proto:

```proto
syntax = "proto3";
package market.v1;

service Prices {
  rpc Subscribe(stream SubscribeRequest) returns (stream PriceUpdate);
}
message Ping {}
message SubscribeRequest {
  repeated string symbols = 1;
  Ping ping = 2;
}
message PriceUpdate {
  string symbol = 1;
  double price = 2;
}
```

Unlike `VeltraGrpc`, you must call `.start()` yourself.

## Change the request while connected

`stream.write(message)` sends another message on the open stream. Keep the latest request in a
variable, so a reconnect re-sends the new one rather than the original:

```ts
import { ResilientStream } from '@veltradata/grpc'

let request = { symbols: ['SOL'] }

const stream = new ResilientStream({
  endpoints: ['https://host:443'],
  connection: { protoPath: '/app/prices.proto', service: 'market.v1.Prices', method: 'Subscribe' },
  onOpen: (send) => send(request),
}).start()
stream.on('error', (e) => console.error(e.message))

export function setSymbols(symbols: string[]) {
  request = { symbols }
  stream.write(request) // ignored while disconnected; onOpen sends it on reconnect
}
```

## How messages are decoded

Field names stay as written in the proto, 64-bit integers and enums become strings, bytes become
`Buffer`, and unset fields get their defaults.
