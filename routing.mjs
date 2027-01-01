// A runner must advertise every requested label. Never infer a pool from a prefix.
export function matchPool(repo, labels, pools) {
  if (
    !['browser', 'lumen'].includes(repo) ||
    !Array.isArray(labels) ||
    !labels.length ||
    !labels.every((l) => typeof l === 'string')
  )
    return
  const requested = labels.map((l) => l.toLowerCase())
  return Object.keys(pools).find((pool) =>
    requested.every((l) => pools[pool].some((v) => v.toLowerCase() === l)),
  )
}
export function unsupportedJob(run, job) {
  if (job.status !== 'queued' || !job.labels?.some((l) => /^lucid-/i.test(l)))
    return
  return {
    id: job.id,
    run: run.id,
    labels: job.labels.slice(0, 10).map((l) => l.slice(0, 100)),
    unsupported: true,
  }
}
