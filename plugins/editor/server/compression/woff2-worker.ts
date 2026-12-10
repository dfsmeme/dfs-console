import { readFile, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'

type Compress = (input: Uint8Array) => Promise<Uint8Array>

const require = createRequire(import.meta.url)
const { compress } = require('wawoff2') as { compress: Compress }
const [src, out] = process.argv.slice(2)

if (!src || !out) {
  process.stderr.write('Usage: node woff2-worker.ts <font> <output>\n')
  process.exit(2)
}

try {
  await writeFile(out, await compress(await readFile(src)))
} catch (error) {
  process.stderr.write(`WOFF2 conversion failed: ${(error as Error).message}\n`)
  process.exit(1)
}
