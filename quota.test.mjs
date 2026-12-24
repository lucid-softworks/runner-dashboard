import test from 'node:test'
import assert from 'node:assert/strict'
import { sampleQuota } from './quota.mjs'
test('only expose numeric counters and convert the reset timestamp to milliseconds', () => {
  const h = new Headers({
    'x-ratelimit-resource': 'core',
    'x-ratelimit-used': '123',
    'x-ratelimit-remaining': '4877',
    'x-ratelimit-limit': '5000',
    'x-ratelimit-reset': '1800000000',
    authorization: 'private',
  })
  assert.deepEqual(sampleQuota(h, 1), {
    ts: 1,
    limit: 5000,
    used: 123,
    remaining: 4877,
    reset: 1800000000000,
  })
  h.set('x-ratelimit-resource', 'search')
  assert.equal(sampleQuota(h), undefined)
  h.set('x-ratelimit-resource', 'core')
  h.delete('x-ratelimit-used')
  assert.equal(sampleQuota(h), undefined)
})
