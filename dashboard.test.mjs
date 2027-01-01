import test from 'node:test'
import assert from 'node:assert/strict'
import { mount } from './ui-fixture.mjs'
import { estimate, summarize, activity, category } from './src/model.js'
import { parseEvents } from './events.mjs'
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

const draw = () => mount([{ ...data, name: 'Pulsar', driver: 'tart' }])
let ui = await draw()
assert.match(ui.text(), /Running test.*Compiling.*2.00 GiB/)
assert.equal(ui.get('[role=tab]'), null)
assert.match(ui.text(), /1 waiting.*Waiting build/)
assert.doesNotMatch(ui.get('#queue').textContent, /Running test/)
ui.window.close()
data.github.browser.jobs.pop()
ui = await draw()
assert.match(ui.text(), /0 waiting.*Queue clear/)
ui.window.close()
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

ui = await draw()
assert.doesNotMatch(ui.text(), /NaN|Infinity/)
assert.match(ui.text(), /2 of 5/)
for (const v of ['1m 0s', '1m 30s', '2m 30s']) assert.ok(ui.text().includes(v))
await ui.click('[aria-label=Project] button:last-child')
assert.match(ui.text(), /1 of 4/)
assert.match(ui.text(), /30s/)
ui.window.close()
import { record } from './observations.mjs'
import { cacheResult } from './signals.mjs'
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

ui = await draw()
assert.equal(ui.get('img'), null)
assert.match(ui.text(), /#42/)
assert.match(ui.text(), /2.38 GiB/)
await ui.click('#jobs section:last-child button:last-child')
assert.match(ui.text(), /2 \/ 2/)

const plot = ui.get('[role=slider]')
assert.equal(plot.querySelector('[title]'), null)
plot.getBoundingClientRect = () => ({ left: 0, width: 600 })
plot.dispatchEvent(
  new ui.window.MouseEvent('pointermove', { clientX: 599, bubbles: true }),
)
await new Promise((r) => setTimeout(r, 20))
assert.match(
  ui.get('[role=tooltip]').textContent,
  /25%.*1 waiting.*Warning.*Samples2/,
)
function press(key) {
  plot.dispatchEvent(
    new ui.window.KeyboardEvent('keydown', { key, bubbles: true }),
  )
}
press('Home')
await new Promise((r) => setTimeout(r, 20))
assert.match(ui.get('[role=tooltip]').textContent, /No data/)
press('Escape')
await new Promise((r) => setTimeout(r, 20))
assert.equal(ui.get('[role=tooltip]'), null)
await ui.click('[aria-label="Activity range"] button:last-child')
assert.equal(ui.get('[role=slider]').getAttribute('aria-valuemax'), '143')
ui.window.close()
const stamp = new Date(now - 5000).toISOString()
const events = parseEvents(
  [
    stamp + ' slot 1 browser queued job 42 runner 2',
    "subprocess.CalledProcessError: Command '['./tart', 'exec', '-i', 'lucid-disposable-1', 'secret']' returned non-zero exit status 27.",
    stamp + ' slot 1 VM worker exited 1',
    stamp + ' slot 2 lumen intel-macos runner 81',
    stamp + ' VM worker exited 2 setup error',
    stamp + ' lumen GitHub API error returned 403 secret',
    new Date(now - 90000000).toISOString() + ' fetch failed',
  ],
  now,
  'ci',
)
assert.equal(events.length, 3)
assert.doesNotMatch(JSON.stringify(events), /secret/)
assert.equal(events[0].commandExit, 27)
assert.equal(events[1].runner, 81)
data.host.events = events
ui = await draw()
assert.equal(ui.get('#errors').open, false)
await ui.click('.fleetGrid section button')
assert.equal(ui.get('#errors').open, true)
assert.match(
  ui.text(),
  /Worker exited with code 1.*tart exec returned exit code 27.*Runner 2.*Running test/,
)
assert.match(ui.text(), /Slot 2.*setup error/)
assert.match(ui.text(), /HTTP 403/)
await ui.click('[aria-label="Error type"] button:nth-child(2)')
assert.doesNotMatch(ui.text(), /Worker exited/)
ui.window.close()

test('pooled and legacy Intel jobs share timing history', () => {
  for (const label of ['lucid-macos-x64', 'quasar-macos', 'intel-macos'])
    assert.equal(category({ name: 'test (' + label + ')' }), 'Intel tests')
  assert.equal(category({ name: 'test (lucid-macos-arm64)' }), 'Tests')
})

test('show the newest shared API reading once and mark stale data', async () => {
  const ts = Date.now()
  const q = {
    limit: 5000,
    used: 4210,
    remaining: 790,
    ts: ts - 180000,
    reset: ts + 600000,
    backoff: ts + 600000,
  }
  const host = {
    ...data,
    name: 'Quasar',
    driver: 'fusion',
    github: {
      lumen: { ...data.github.lumen, quota: q },
      browser: {
        ...data.github.browser,
        quota: { ...q, ts: q.ts - 1000, used: 10, remaining: 4990 },
      },
    },
  }
  const view = await mount([host, { ...host, name: 'Pulsar', driver: 'tart' }])
  try {
    const row = view.get('[aria-label="GitHub API quota"]')
    assert.equal(
      view.window.document.querySelectorAll('[aria-label="GitHub API quota"]')
        .length,
      1,
    )
    assert.match(row.textContent, /4,210 \/ 5,000 used/)
    assert.match(row.textContent, /790 remaining/)
    assert.match(row.textContent, /Resets in/)
    assert.match(row.textContent, /Collection paused/)
    assert.match(row.textContent, /Last reading/)
  } finally {
    view.window.close()
  }
})

test('JIT cache health separates pools and ignores unknown, duplicate and expired restores', async () => {
  const sample = ['hit', 'miss', 'unknown', 'hit'].map((cache, i) => ({
    ...running,
    name: 'test (lucid-macos-x64)',
    repo: 'lumen',
    id: 100 + i,
    ended: now - (i === 3 ? 90000000 : 1000),
    status: 'success',
    cache,
  }))
  const host = {
    ...data,
    github: {
      ...data.github,
      lumen: {
        ts: now,
        jobs: sample,
        cacheHealth: {
          ts: now - 700000,
          ARM64: { saved: now - 3600000, bytes: 2147483648 },
        },
      },
    },
  }
  const view = await mount([
    { ...host, name: 'A' },
    { ...host, name: 'B' },
  ])
  try {
    const panel = view.get('[aria-label="Lumen JIT cache"]').textContent
    assert.match(panel, /Stale/)
    assert.match(panel, /2.00 GiB/)
    assert.match(panel, /No archive/)
    assert.match(panel, /50% \(1\/2\)/)
    assert.match(panel, /No readings/)
  } finally {
    view.window.close()
  }
})

test('stalled feeds flag the last known count without hiding healthy jobs or duplicating approvals', async () => {
  const host = {
    ...data,
    github: {
      browser: { ts: now - 86400000, jobs: [queued] },
      lumen: {
        ts: now,
        jobs: [{ ...queued, id: 42, repo: 'lumen', name: 'Healthy queue' }],
        approvals: {
          ts: now,
          items: [{ pr: 123, count: 6, created: now - 3600000 }],
        },
      },
    },
  }
  const view = await mount([
    { ...host, name: 'Pulsar' },
    { ...host, name: 'Quasar' },
  ])
  try {
    assert.match(view.text(), /Browser collector stalled/)
    assert.match(view.text(), /1 waiting then/)
    assert.match(view.get('#queue').textContent, /Healthy queue/)
    assert.doesNotMatch(view.get('#queue').textContent, /Waiting build/)
    assert.equal(
      view.window.document.querySelectorAll('a[href$="/pull/123/checks"]')
        .length,
      1,
    )
    assert.match(view.text(), /6 workflows/)
  } finally {
    view.window.close()
  }
})
test('an incomplete scan never reports an empty queue as clear', async () => {
  const view = await mount([
    {
      ...data,
      name: 'Pulsar',
      github: {
        ...data.github,
        browser: { ts: now, jobs: [], partial: true, unchecked: 80 },
      },
    },
  ])
  try {
    assert.match(view.text(), /80 workflow runs still to check/)
    assert.doesNotMatch(view.text(), /Queue clear/)
  } finally {
    view.window.close()
  }
})

test('unsupported requests link to the job once without reporting a clear queue', async () => {
  const host = {
    ...data,
    github: {
      ...data.github,
      browser: {
        ts: now,
        jobs: [],
        unsupported: [{ id: 333, run: 123, labels: ['lucid-typo'] }],
      },
    },
  }
  const view = await mount([
    { ...host, name: 'Pulsar' },
    { ...host, name: 'Quasar' },
  ])
  try {
    assert.match(view.get('#queue').textContent, /Unsupported runner labels/)
    assert.match(view.get('#queue').textContent, /lucid-typo/)
    assert.doesNotMatch(view.get('#queue').textContent, /Queue clear/)
    assert.equal(
      view.window.document.querySelectorAll(
        'a[href="https://github.com/lucid-softworks/browser/actions/runs/123/job/333"]',
      ).length,
      1,
    )
  } finally {
    view.window.close()
  }
})
