import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const elements = {}
const document = {
  getElementById: (id) => (elements[id] ??= {}),
  querySelectorAll: () => [],
}
const script = readFileSync('index.html', 'utf8')
  .split('<script>')[1]
  .split('</script>')[0]
  .split('const prefix')[0]
const draw = new Function(
  'document',
  'fixture',
  script + '; data={hosts:[{...fixture,name:"Pulsar",driver:"tart"}]};render()',
)
const now = Date.now()
const running = {
  repo: 'browser',
  status: 'in_progress',
  name: 'Running test',
  runner: 2,
  id: 10,
  step: 'Compiling',
  created: now - 90000,
  started: now - 60000,
  sha: 'abc',
}
const queued = {
  ...running,
  id: 11,
  runner: 0,
  status: 'queued',
  started: null,
  name: 'Waiting build',
}
const data = {
  host: {
    ts: now,
    svc: true,
    vms: [
      {
        name: 'lucid-disposable-1',
        cpu: 4,
        memory: 4,
        peak: 2432,
        usage: { rss: 2048, swap: 0, level: 1 },
      },
    ],
    history: [10, 12],
    swap: 0,
    capacity: { limit: 2, slots: { 1: { repo: 'browser', runner: 2 } } },
  },
  github: {
    browser: { ts: now, jobs: [running, queued] },
    lumen: { ts: now, jobs: [] },
  },
}
draw(document, data)
assert.match(elements.machines.innerHTML, /Running test/)
assert.match(elements.machines.innerHTML, /Compiling/)
assert.match(elements.machines.innerHTML, /2.00 GiB/)
assert.match(elements.queue.innerHTML, /Waiting build/)
assert.doesNotMatch(elements.queue.innerHTML, /Running test/)
assert.equal(elements.waiting.textContent, '1 waiting')
data.github.browser.jobs.pop()
draw(document, data)
assert.match(elements.queue.innerHTML, /Queue clear/)
assert.equal(elements.waiting.textContent, '0 waiting')
console.log(
  'Active VM details, memory, waiting-only queue and empty state passed',
)
assert.doesNotMatch(elements.timings.innerHTML, /NaN|Infinity/)
const finished = {
  ...running,
  status: 'success',
  created: now - 120000,
  started: now - 90000,
  ended: now,
}
data.github.browser.jobs = [
  finished,
  { ...finished, id: 101, status: 'cancelled' },
  { ...finished, id: 102, started: null },
  { ...finished, id: 103, started: now - 180000 },
]
data.github.lumen.jobs = [{ ...finished, repo: 'lumen', created: now - 180000 }]
draw(document, data)
assert.match(elements.sample.textContent, /2 of 5/)
assert.match(elements.timings.innerHTML, /td>1m 0s/)
assert.match(elements.timings.innerHTML, /td>1m 30s/)
assert.match(elements.timings.innerHTML, /td>2m 30s/)
new Function(
  'document',
  'fixture',
  script +
    ';data={hosts:[{...fixture,name:"Pulsar",driver:"tart"}]};opts.filter="browser";render()',
)(document, data)
assert.match(elements.sample.textContent, /1 of 4/)
assert.match(elements.timings.innerHTML, /td>30s/)
console.log('Timing averages, filters and exclusions passed')
import { record } from './observations.mjs'
import { cacheResult } from './signals.mjs'
const { estimate, summarize, activity } = new Function(
  readFileSync('model.js', 'utf8') + '; return {estimate,summarize,activity}',
)()
const db = { series: [], peaks: {} }
data.host.vms[0].registration = 'browser-2'
data.host.pressure = 'Warning'
data.github.browser.jobs = [queued, running]
record(db, data.host, data.github)
data.host.vms = []
record(db, data.host, data.github)
assert.equal(db.peaks['browser-2'][0], 2432)
assert.equal(activity(db.series, now, 1).at(-1).util, 25)
assert.equal(activity(db.series, now).at(-1).pressure, 2)
assert.equal(activity(db.series, now).at(-1).depth, 1)
assert.equal(activity(db.series, now)[0].util, null)
const c = data.host.capacity
c.limit = 1
const batch = [finished, running, queued, { ...queued, id: 12 }]
assert.deepEqual(estimate(batch, data.host, now).get(11), {
  start: 60000,
  finish: 150000,
})
data.host.pressure = 'Normal'
data.host.disk = 100
c.blockedUntil = now + 10000
assert.equal(estimate(batch, data.host, now).get(11).start, 40000)
c.limit = 2
assert.equal(estimate(batch, data.host, now).get(11).start, 30000)
c.limit = 0
assert.equal(estimate(batch, data.host, now).size, 0)
assert.equal(
  cacheResult('2026-12-22T12:00:00Z Cache restored successfully'),
  'hit',
)
assert.equal(cacheResult('Cache not found for input keys: abc'), 'miss')
assert.equal(cacheResult('Downloading cache'), 'unknown')
assert.equal(
  summarize([
    finished,
    { ...finished, cache: 'hit' },
    { ...finished, cache: 'miss' },
  ]).rate,
  50,
)
data.metrics = db
data.github.browser.jobs = Array.from({ length: 10 }, (_, i) => ({
  ...finished,
  id: i,
  title: '<img onerror="x">',
  pr: 42,
}))
draw(document, data)
assert.doesNotMatch(elements.jobs.innerHTML, /<img/)
assert.match(elements.jobs.innerHTML, /#42/)
assert.match(elements.jobs.innerHTML, /2.38 GiB/)
elements.next.onclick()
assert.equal(elements.page.textContent, '2 / 2')
console.log(
  'Activity, peaks, ETA, pressure, cache, safe PR labels and pagination passed',
)
