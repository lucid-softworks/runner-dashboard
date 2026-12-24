import { readFileSync, writeFileSync } from 'node:fs'
const read = (f) => readFileSync(f, 'utf8')
writeFileSync(
  'index.html',
  read('template.html').replace(
    '/*CODE*/',
    () => read('model.js') + '\n' + read('app.js'),
  ),
)
