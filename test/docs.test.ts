import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

/** Every TypeScript sample in the README and docs/ must compile against the real source. */
test('docs code samples type-check', () => {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const samples = new Map<string, string>()
  const files = ['README.md', ...readdirSync(`${root}docs`).map((f) => `docs/${f}`)]
  for (const file of files) {
    const blocks = readFileSync(`${root}${file}`, 'utf8').matchAll(/```ts\n([\s\S]*?)```/g)
    let n = 0
    for (const [, code] of blocks) samples.set(`${root}${file}.${++n}.ts`, code)
  }
  assert.ok(samples.size > 20)

  const options: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    strict: true,
    esModuleInterop: true,
    skipLibCheck: true,
    noEmit: true,
    types: ['node'],
    baseUrl: root,
    paths: { '@veltradata/grpc': ['src/index.ts'] },
  }
  const host = ts.createCompilerHost(options)
  const { getSourceFile, fileExists, readFile } = host
  host.fileExists = (f) => samples.has(f) || fileExists(f)
  host.readFile = (f) => samples.get(f) ?? readFile(f)
  host.getSourceFile = (f, target) =>
    samples.has(f) ? ts.createSourceFile(f, samples.get(f)!, target) : getSourceFile(f, target)

  const errors = ts
    .getPreEmitDiagnostics(ts.createProgram([...samples.keys()], options, host))
    .map((d) => `${d.file?.fileName.split('/').pop()}: ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`)
  assert.deepEqual(errors, [])
})
