// Only sample authenticated REST requests. Public PR lookups have a separate quota.
export function sampleQuota(headers, ts = Date.now()) {
  if (headers.get('x-ratelimit-resource') !== 'core') return
  const fields = ['limit', 'used', 'remaining', 'reset'].map((key) =>
    headers.get('x-ratelimit-' + key),
  )
  if (!fields.every((v) => /^\d{1,12}$/.test(v))) return
  const [limit, used, remaining, reset] = fields.map(Number)
  if (!limit || used + remaining !== limit || !reset) return
  return { limit, used, remaining, reset: reset * 1000, ts }
}
