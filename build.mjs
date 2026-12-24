import { readFileSync, writeFileSync } from 'node:fs'
const read = (f) => readFileSync(f, 'utf8')
import { macSample } from './memory.mjs'
writeFileSync(
  'guest.sh',
  read('guest.sh.in').replace('# MAC_SAMPLE', () => macSample),
  { mode: 0o755 },
)
