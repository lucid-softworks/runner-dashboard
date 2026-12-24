// One inventory request covers both macOS pools. Keep raw cache keys off the feed.
export function inventory({ actions_caches: entries, total_count }, ts) {
  if (!Array.isArray(entries) || !Number.isSafeInteger(total_count))
    throw Error('Invalid cache inventory')
  const result = { ts, partial: total_count > entries.length }
  for (const { key, created_at, size_in_bytes: bytes, ref } of entries) {
    if (ref !== 'refs/heads/main') continue
    const arch = /^kache-[\d.]+-jit-macOS-(ARM64|X64)-/.exec(key)?.[1]
    const saved = Date.parse(created_at)
    if (!arch || !(saved > 0) || !Number.isSafeInteger(bytes) || bytes <= 0)
      continue
    if (!result[arch] || result[arch].saved < saved)
      result[arch] = { saved, bytes }
  }
  return result
}

export function cacheSampler() {
  let next = 0
  return async function sample(actions, feeds, now = Date.now()) {
    if (now < next) return
    next = now + 300000
    const data = await actions(
      'lumen',
      'caches?ref=refs%2Fheads%2Fmain&sort=created_at&direction=desc&per_page=100',
    )
    const snapshot = inventory(data, now)
    for (const feed of feeds) if (feed.lumen) feed.lumen.cacheHealth = snapshot
  }
}
