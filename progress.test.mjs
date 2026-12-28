import test from 'node:test'
import assert from 'node:assert/strict'
import { collect } from './progress.mjs'
const created_at = '2026-12-27T06:00:00Z'
const runs = Array.from({ length: 112 }, (_, i) => ({
  id: 112 - i,
  created_at,
  path: '.github/workflows/desktop.yml',
  status: 'queued',
}))
function fixture() {
  const calls = []
  const options = {
    repo: 'browser',
    previous: { jobs: [] },
    since: 0,
    files: ['desktop.yml'],
    issue() {},
    normalize: (_, j) => j,
    async actions(_, path) {
      if (path.includes('status=in_progress')) return { workflow_runs: [] }
      if (path.includes('status=queued'))
        return {
          workflow_runs: path.includes('&page=1&')
            ? runs.slice(0, 100)
            : runs.slice(100),
        }
      const id = Number(path.split('/')[1])
      calls.push(id)
      return { jobs: [{ run: id, id, status: 'queued' }] }
    },
  }
  return { calls, options }
}
test('oldest demand stays fresh as large queues rotate across restarts', async () => {
  const { calls, options } = fixture()
  for (let i = 0; i < 20; i++) {
    calls.length = 0
    options.previous = JSON.parse(JSON.stringify(await collect(options)))
    assert.deepEqual(calls.slice(0, 2), [1, 2])
    assert.equal(calls.length, 8)
  }
  assert.equal(options.previous.jobs.length, 112)
  assert.equal(options.previous.unchecked, 0)
})
test('a budget failure keeps checked work, drops disappeared demand and retries later', async () => {
  const { options } = fixture()
  options.previous = { jobs: [{ id: 200, run: 200, status: 'queued' }] }
  const fetch = options.actions
  options.actions = async (r, p) => {
    if (/^runs\/[3-9]|^runs\/200/.test(p)) throw Error('quota reserve')
    return fetch(r, p)
  }
  const result = await collect(options)
  assert.deepEqual(
    result.jobs.map((j) => j.id),
    [1, 2],
  )
  assert.equal(result.partial, true)
  assert.deepEqual(result.pendingRuns, [200])
  assert.equal(result.unchecked, 110)
})
test('a completely failed scan leaves the last good timestamp intact', async () => {
  const { options } = fixture()
  options.previous = { ts: 100, jobs: [] }
  const fetch = options.actions
  options.actions = async (r, p) => {
    if (p.includes('/jobs?')) throw Error('unavailable')
    return fetch(r, p)
  }
  const result = await collect(options)
  assert.equal(result.ts, 100)
  assert.equal(result.partial, true)
  assert.equal(result.jobs.length, 0)
})
