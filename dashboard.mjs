import { createServer } from 'node:http'
import { readFileSync, mkdirSync } from 'node:fs'
import { fleet, response } from './fleet.mjs'
import { connect } from './stream.mjs'
import { read, save, record } from './observations.mjs'
const page = readFileSync('dist/index.html')
const hosts = fleet(process.env.RUNNER_HOSTS)
mkdirSync('state', { recursive: true, mode: 0o700 })
for (const source of hosts) {
  if (source.pending) continue
  const file =
    'state/' + Buffer.from(source.name).toString('base64url') + '.json'
  let metrics = read(file, null)
  connect(source, ({ host, github, seed }) => {
    metrics ??= seed || { series: [], peaks: {} }
    source.state = { host, github, metrics }
    record(metrics, host, github)
    try {
      save(file, metrics)
    } catch (e) {
      console.error('Cannot persist metrics', e.code)
    }
  })
}
createServer((req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  )
  res.setHeader('X-Content-Type-Options', 'nosniff')
  if (req.method !== 'GET') {
    res.writeHead(405)
    res.end()
    return
  }
  if (req.url === '/pulsar-ci' || req.url.startsWith('/pulsar-ci/'))
    req.url = req.url.slice(10) || '/'
  if (req.url === '/') {
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    res.end(page)
    return
  }
  const result = response(hosts, req.url)
  if (result) {
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify(result))
    return
  }
  res.writeHead(404)
  res.end()
}).listen(18741, '127.0.0.1')
