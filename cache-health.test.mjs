import test from 'node:test'
import assert from 'node:assert/strict'
import { cacheSampler } from './cache-health.mjs'
test('shared inventory keeps only the latest main JIT saves and backs off on failure', async () => {
  const feeds = [{ lumen: {} }, { lumen: {} }],
    sample = cacheSampler()
  let calls = 0
  const entry = {
    ref: 'refs/heads/main',
    key: 'kache-2.1.1-jit-macOS-X64-private',
    created_at: '2026-01-01',
    size_in_bytes: 20,
  }
  const fetch = async (repo, path) => {
    calls++
    assert.equal(repo, 'lumen')
    assert.match(path, /ref=refs%2Fheads%2Fmain/)
    return {
      total_count: 101,
      actions_caches: [
        entry,
        { ...entry, created_at: '2025-01-01' },
        { ...entry, ref: 'refs/pull/1/merge', created_at: '2027-01-01' },
        { ...entry, key: 'kache-2.1.1-release-macOS-ARM64-private' },
      ],
    }
  }
  await sample(fetch, feeds, 1)
  await sample(fetch, feeds, 300000)
  assert.equal(calls, 1)
  await assert.rejects(
    sample(
      async () => {
        throw Error('offline')
      },
      feeds,
      300001,
    ),
  )
  await sample(fetch, feeds, 300002)
  assert.equal(calls, 1)
  for (const f of feeds)
    assert.deepEqual(f.lumen.cacheHealth, {
      ts: 1,
      partial: true,
      X64: { saved: Date.parse('2026-01-01'), bytes: 20 },
    })
})
