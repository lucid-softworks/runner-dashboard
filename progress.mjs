// Keep head-of-line demand fresh while rotating through the rest of the backlog.
// Persist the scan order, including runs with no eligible jobs, across restarts.
export function batch(runs, scans) {
  const active = [...runs.values()].filter((r) => r.status !== 'completed')
  const oldest = (a, b) =>
    Date.parse(a.created_at) - Date.parse(b.created_at) || a.id - b.id
  const byScan = (a, b) =>
    (scans[a.id] || 0) - (scans[b.id] || 0) || oldest(a, b)
  const first = active
    .filter((r) => r.status === 'queued')
    .sort(oldest)
    .slice(0, 2)
  const running = active
    .filter((r) => r.status === 'in_progress')
    .sort(byScan)
    .slice(0, 2)
  const picked = [
    ...new Set([...first, ...running, ...active.sort(byScan)]),
  ].slice(0, 8)
  const history = [...runs.values()]
    .filter(
      (r) =>
        r.status === 'completed' &&
        (!scans[r.id] || scans[r.id] < Date.parse(r.updated_at)),
    )
    .sort(byScan)
  return [...picked, ...history.slice(0, Math.min(2, 10 - picked.length))]
}

export async function collect({
  repo,
  previous,
  actions,
  since,
  normalize,
  issue,
  discover,
  now = Date.now(),
}) {
  if (!['browser', 'lumen'].includes(repo)) throw Error('Unexpected repository')
  const runs = new Map()
  const scans = { ...previous.scans }
  const rows = new Map(
    [...previous.jobs, ...(previous.unsupported || [])]
      .filter((j) => j.ended >= since || !j.ended)
      .map((j) => [j.id, j]),
  )
  async function load(filter) {
    for (let page = 1; page <= 10; page++) {
      const { workflow_runs: list } = await actions(
        repo,
        'runs?per_page=100&page=' + page + '&' + filter,
      )
      for (const run of list)
        if (
          run.conclusion !== 'skipped' &&
          run.conclusion !== 'action_required'
        )
          runs.set(run.id, run)
      if (list.length < 100) return
    }
  }
  for (const status of ['queued', 'in_progress']) await load('status=' + status)
  let partial = false,
    checked = 0
  const missing = new Set()
  for (const j of rows.values())
    if (!j.ended && !runs.has(j.run)) {
      missing.add(j.run)
      rows.delete(j.id)
    }
  // Reconcile disappeared runs separately. Never leave their old jobs dispatchable.
  const pending = [
    ...new Set([...(previous.pendingRuns || []), ...missing]),
  ].filter((id) => !runs.has(id))
  async function inspect(run) {
    const fresh = []
    for (let page = 1; page <= 10; page++) {
      const { jobs } = await actions(
        repo,
        'runs/' + run.id + '/jobs?per_page=100&page=' + page,
      )
      for (const job of jobs) {
        if (job.conclusion === 'skipped') continue
        const row = await normalize(run, job)
        if (row && (!row.ended || row.ended >= since))
          fresh.push({ ...row, checked: Date.now() })
      }
      if (jobs.length < 100) break
    }
    for (const [id, j] of rows)
      if (j.run === run.id && !j.ended) rows.delete(id)
    for (const row of fresh) rows.set(row.id, row)
    scans[run.id] = Date.now()
    if (run.status !== 'completed') checked++
  }
  const attempt = async (run) => {
    try {
      await inspect(run)
    } catch (e) {
      partial = true
      issue(repo, e)
    }
  }
  const active = [...runs.values()]
  // A rerun can keep its run ID but replace every job. Recheck before dispatch.
  for (const run of active)
    if (Date.parse(run.updated_at) > scans[run.id]) {
      delete scans[run.id]
      for (const [id, j] of rows)
        if (j.run === run.id && !j.ended) rows.delete(id)
    }
  for (const run of batch(runs, scans)) await attempt(run)
  for (const id of pending.splice(0, 2)) {
    try {
      await inspect(await actions(repo, 'runs/' + id))
    } catch (e) {
      if (!/returned 404/.test(e.message)) pending.push(id)
      issue(repo, e)
    }
  }
  if (discover) {
    try {
      await load(
        'created=' +
          encodeURIComponent('>=' + new Date(now - 1200000).toISOString()),
      )
      for (const run of batch(runs, scans))
        if (run.status === 'completed') await attempt(run)
    } catch (e) {
      issue(repo, e)
    }
  }
  for (const id in scans) if (scans[id] < since) delete scans[id]
  const unchecked = active.filter((r) => !scans[r.id]).length
  // Never present yesterday's job as current while rotating through the backlog.
  for (const [id, j] of rows) if (!j.ended && !scans[j.run]) rows.delete(id)
  return {
    jobs: [...rows.values()].filter((j) => !j.unsupported),
    unsupported: [...rows.values()].filter((j) => j.unsupported),
    scans,
    pendingRuns: pending,
    unchecked,
    partial: partial || unchecked > 0,
    ts: active.length && !checked ? previous.ts || 0 : Date.now(),
  }
}
