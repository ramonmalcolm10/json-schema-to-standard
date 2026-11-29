// The whole point is that this is small. A change that makes it not small
// fails here, where it is cheap to notice.
import { gzipSync } from 'node:zlib'

const LIMIT = 2600

const built = await Bun.build({ entrypoints: ['src/index.ts'], minify: true, target: 'browser' })
const code = await built.outputs[0].text()
const size = gzipSync(code, { level: 9 }).length

console.log(`json-schema-to-standard: ${size} B gzipped (limit ${LIMIT} B)`)

if (size > LIMIT) process.exit(1)
