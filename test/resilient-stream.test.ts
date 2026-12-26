import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import * as grpc from '@grpc/grpc-js'
import * as protoLoader from '@grpc/proto-loader'
import { VeltraGrpc } from '../src/index.js'

const DEAD_ENDPOINT = 'http://127.0.0.1:1'

/** A Geyser server that sends one slot on each connection, then ends the stream. */
async function flakyServer(): Promise<{ endpoint: string; stop: () => void }> {
  const proto = fileURLToPath(new URL('../proto/geyser.proto', import.meta.url))
  const def = protoLoader.loadSync(proto, {
    keepCase: true,
    includeDirs: [fileURLToPath(new URL('../proto', import.meta.url))],
  })
  const root = grpc.loadPackageDefinition(def) as any
  const server = new grpc.Server()
  server.addService(root.geyser.Geyser.service, {
    Subscribe: (call: grpc.ServerDuplexStream<unknown, unknown>) => {
      call.once('data', () => {
        call.write({ filters: ['default'], slot: { slot: '7', status: 'CONFIRMED' } })
        call.end()
      })
    },
  })
  const port = await new Promise<number>((resolve, reject) =>
    server.bindAsync('127.0.0.1:0', grpc.ServerCredentials.createInsecure(), (e, p) =>
      e ? reject(e) : resolve(p)
    )
  )
  return { endpoint: `http://127.0.0.1:${port}`, stop: () => server.forceShutdown() }
}

test('gives up after maxAttempts, with growing delays', async () => {
  const stream = new VeltraGrpc({
    endpoint: DEAD_ENDPOINT,
    reconnect: { initialDelayMs: 10, jitter: 0, maxAttempts: 3 },
  }).subscribe({ slots: true })
  const retries: Array<{ attempt: number; delayMs: number }> = []
  stream.on('error', () => {})
  stream.on('reconnect', (r) => retries.push(r))
  await new Promise<void>((resolve) => stream.once('close', () => resolve()))
  assert.deepEqual(retries, [
    { attempt: 1, delayMs: 10 },
    { attempt: 2, delayMs: 20 },
    { attempt: 3, delayMs: 40 },
  ])
})

test('a received message resets the attempt counter and the subscription is re-sent', async () => {
  const server = await flakyServer()
  const stream = new VeltraGrpc({
    endpoint: server.endpoint,
    reconnect: { initialDelayMs: 10, jitter: 0, maxAttempts: 2 },
  }).subscribe({ slots: true })
  const attempts: number[] = []
  let slots = 0
  stream.on('error', () => {})
  stream.on('reconnect', (r) => attempts.push(r.attempt))
  await new Promise<void>((resolve) =>
    stream.on('slot', () => {
      if (++slots === 4) resolve()
    })
  )
  await stream.close()
  server.stop()
  assert.deepEqual(attempts, [1, 1, 1])
})

test('waiting to reconnect keeps the process alive', async () => {
  const stream = new VeltraGrpc({ endpoint: DEAD_ENDPOINT }).subscribe({ slots: true })
  stream.on('error', () => {})
  await new Promise<void>((resolve) => stream.once('reconnect', () => resolve()))
  await new Promise((resolve) => setImmediate(resolve))
  const timer = (stream as any).core.reconnectTimer as NodeJS.Timeout
  assert.equal(timer.hasRef(), true)
  await stream.close()
})
