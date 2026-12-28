const hour = 3600000
function category(j) {
  if (
    /test-intel|test \((?:(?:intel|quasar)-macos|lucid-macos-x64)/i.test(j.name)
  )
    return 'Intel tests'
  if (/package/i.test(j.name)) return 'Packaging'
  if (/build-intel/i.test(j.name)) return 'Intel build'
  return 'Tests'
}
function valid(j) {
  return (
    ['success', 'failure'].includes(j.status) &&
    [j.created, j.started, j.ended].every(Number.isFinite) &&
    j.created <= j.started &&
    j.started <= j.ended
  )
}
function median(values) {
  const a = values.slice().sort((a, b) => a - b),
    i = Math.floor(a.length / 2)
  return a.length ? (a[i] + a[Math.floor((a.length - 1) / 2)]) / 2 : null
}
function summarize(jobs) {
  const rows = jobs.filter(valid)
  const timing = (fn) => {
    const values = rows.map(fn)
    return {
      mean: values.length
        ? values.reduce((a, b) => a + b, 0) / values.length
        : null,
      median: median(values),
    }
  }
  const completed = jobs.filter((j) =>
    ['success', 'failure'].includes(j.status),
  )
  const hits = completed.filter((j) => j.cache === 'hit').length
  const known = hits + completed.filter((j) => j.cache === 'miss').length
  return {
    n: rows.length,
    wait: timing((j) => j.started - j.created),
    run: timing((j) => j.ended - j.started),
    total: timing((j) => j.ended - j.created),
    known,
    hits,
    rate: known ? Math.round((100 * hits) / known) : null,
  }
}
function estimate(jobs, host, now) {
  const results = new Map(),
    capacity = host.capacity
  if (!capacity?.limit || !host.svc || now - host.ts > 20000) return results
  const history = jobs.filter(
    (j) => valid(j) && j.status === 'success' && j.ended >= now - 168 * hour,
  )
  const length = (j) => {
    const peers = history.filter(
      (p) =>
        p.repo === j.repo &&
        p.platform === j.platform &&
        category(p) === category(j),
    )
    const pool = peers.length ? peers : history.filter((p) => p.repo === j.repo)
    return median(pool.map((p) => p.ended - p.started))
  }
  const running = jobs.filter((j) => j.status === 'in_progress' && !j.ended)
  const waiting = jobs
    .filter((j) => j.status === 'queued' && !j.ended)
    .sort((a, b) => a.created - b.created || a.id - b.id)
  const slots = running.map((j) =>
    Math.max(15000, (length(j) || 180000) - (now - j.started)),
  )
  if (slots.length > capacity.limit)
    slots.sort((a, b) => a - b).splice(0, slots.length - capacity.limit)
  while (slots.length < capacity.limit) slots.push(0)
  if (
    capacity.limit === 1 &&
    host.pressure === 'Normal' &&
    host.disk >= 55 &&
    capacity.blockedUntil > now
  )
    slots.push(
      Math.max(
        capacity.blockedUntil - now,
        running.length > 1
          ? Math.min(
              ...running.map((j) =>
                Math.max(15000, (length(j) || 180000) - (now - j.started)),
              ),
            )
          : 0,
      ),
    )
  for (const j of waiting) {
    const runtime = length(j)
    const slot = slots.indexOf(Math.min(...slots))
    const start = slots[slot] + 30000
    results.set(j.id, {
      start,
      finish: runtime === null ? null : start + runtime,
    })
    if (runtime === null) break
    slots[slot] = start + runtime
  }
  return results
}
function activity(series, now, span = 24) {
  const end = Math.floor(now / 60000)
  const step = span === 1 ? 1 : 10,
    size = (span * 60) / step
  const bins = Array.from({ length: size }, (_, i) => ({
    time: (end - size * step + 1 + step * i) * 60000,
    n: 0,
    used: 0,
    depth: null,
    pressure: 0,
  }))
  for (const [minute, used, n, depth, pressure] of series) {
    const b = bins[Math.floor((minute - end + size * step - 1) / step)]
    if (!b) continue
    b.n += n
    b.used += used
    if (depth != null) b.depth = Math.max(b.depth || 0, depth)
    b.pressure = Math.max(b.pressure, pressure)
  }
  return bins.map((b) => ({
    ...b,
    util: b.n ? Math.round((50 * b.used) / b.n) : null,
  }))
}

// Only deduplicate across sources. Each GitHub job has a unique numeric ID.
function combine(hosts, now) {
  const latest = new Map()
  let online = 0,
    used = 0,
    limit = 0,
    fresh = true
  for (const { host, github = {}, metrics, name, pending } of hosts) {
    if (pending) continue
    const up = host && now - host.ts < 20000
    const complete =
      up &&
      ['browser', 'lumen'].every(
        (k) => now - github[k]?.ts < 120000 && !github[k]?.partial,
      )
    if (!complete) fresh = false
    if (up) {
      online++
      used += host.vms.length
      if (host.svc) limit += host.capacity?.limit || 0
    }
    const local = Object.values(github).flatMap((r) => r.jobs)
    const base = Math.max(...Object.values(github).map((r) => r.ts))
    for (const job of local) {
      const synced = up && now - github[job.repo]?.ts < 120000
      if (!job.ended && !synced) continue
      const key = job.repo + '-' + job.id
      const prior = latest.get(key)
      const ts = github[job.repo].ts
      if (
        prior &&
        ((prior.ended && !job.ended) ||
          (!!prior.ended === !!job.ended && prior.ts >= ts))
      )
        continue
      latest.set(key, {
        ...job,
        source: name,
        ts,
        base,
        eligible: synced,
        peak: metrics?.peaks?.[job.repo + '-' + job.runner]?.[0],
      })
    }
  }
  for (const { host, name } of hosts) {
    const local = [...latest.values()].filter(
      (j) => j.source === name && j.eligible,
    )
    if (!local.length) continue
    const eta = estimate(local, host, local[0].base)
    for (const j of local) j.eta = eta.get(j.id)
  }
  return { jobs: [...latest.values()], online, used, limit, fresh }
}
export { hour, category, summarize, estimate, activity, combine }
