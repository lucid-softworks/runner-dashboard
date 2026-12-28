import test from 'node:test'
import assert from 'node:assert/strict'
import { approvalSampler } from './approvals.mjs'
test('only current open fork heads count, once across both hosts, with no job demand', async () => {
  const sample = approvalSampler()
  const run = {
    event: 'pull_request',
    conclusion: 'action_required',
    head_sha: 'abc',
    head_repository: { full_name: 'fork/project' },
    created_at: '2026-12-24',
  }
  const pr = {
    number: 3,
    state: 'open',
    head: { sha: 'abc', repo: run.head_repository },
  }
  const feeds = [{ lumen: { jobs: [] } }, { lumen: { jobs: [] } }]
  let calls = 0
  const actions = async () => {
    calls++
    return {
      workflow_runs: [run, run, { ...run, head_sha: 'old' }],
      total_count: 3,
    }
  }
  const pulls = async () => [
    pr,
    { ...pr, number: 4, state: 'closed' },
    { ...pr, number: 5, head: { ...pr.head, sha: 'new' } },
  ]
  for (const t of [1, 30000]) await sample('lumen', actions, pulls, feeds, t)
  assert.equal(calls, 1)
  for (const f of feeds) {
    assert.deepEqual(f.lumen.approvals.items, [
      { pr: 3, count: 2, created: Date.parse('2026-12-24') },
    ])
    assert.deepEqual(f.lumen.jobs, [])
  }
})
