import { readFileSync, writeFileSync } from 'node:fs'
const read = (f) => readFileSync(f, 'utf8')
writeFileSync(
  'index.html',
  read('template.html').replace(
    '/*CODE*/',
    () => read('model.js') + '\n' + read('app.js'),
  ),
)
import { macSample } from './memory.mjs'
writeFileSync(
  'guest.sh',
  read('guest.sh.in').replace('# MAC_SAMPLE', () => macSample),
  { mode: 0o755 },
)
