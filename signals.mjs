export function cacheResult(text) {
  for (const line of text.split('\n')) {
    const entry = line.replace(/^\S+Z\s+/, '').trim()
    if (/^(No cache found\.|Cache not found for input keys:)/i.test(entry))
      return 'miss'
    if (
      /^(Cache restored successfully|Restored from cache key |Cache restored from key:)/i.test(
        entry,
      )
    )
      return 'hit'
  }
  return 'unknown'
}
export function normalize(repo, run, j) {
  const started = Date.parse(j.started_at)
  return {
    repo,
    id: j.id,
    runner: j.runner_id,
    run: run.id,
    sha: run.head_sha.slice(0, 7),
    branch: run.head_branch?.slice(0, 180),
    title: run.display_title?.slice(0, 180),
    pr: run.pull_requests?.[0]?.number,
    event: run.event,
    name: j.name.slice(0, 90),
    status: j.conclusion || j.status,
    created: Date.parse(j.created_at),
    started: j.status === 'queued' || !j.runner_id ? null : started,
    ended: Date.parse(j.completed_at),
    step: j.steps?.find((s) => s.status === 'in_progress')?.name.slice(0, 90),
    cache: j.steps?.some(
      (s) =>
        /^Cache (Rust compilations|macOS dependencies)/.test(s.name) &&
        s.conclusion === 'success',
    )
      ? 'unknown'
      : 'none',
  }
}
