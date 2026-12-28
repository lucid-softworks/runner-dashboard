// Approval requests are completed workflow runs, never runnable queue entries.
export function approvalSampler() {
  const next = new Map()
  return async function sample(
    repo,
    actions,
    openPulls,
    feeds,
    now = Date.now(),
  ) {
    if (now < (next.get(repo) || 0)) return
    next.set(repo, now + 300000)
    const { workflow_runs: runs, total_count } = await actions(
      repo,
      'runs?event=pull_request&status=action_required&per_page=100',
    )
    const waiting = runs.filter(
      (r) => r.conclusion === 'action_required' && r.event === 'pull_request',
    )
    const byPR = new Map()
    let partial = total_count > runs.length
    if (waiting.length) {
      for (let page = 1; page <= 3; page++) {
        const pulls = await openPulls(page)
        for (const pr of pulls) {
          const matching = waiting.filter(
            (r) =>
              pr.state === 'open' &&
              pr.head?.sha === r.head_sha &&
              pr.head?.repo?.full_name &&
              pr.head.repo.full_name === r.head_repository?.full_name,
          )
          if (matching.length)
            byPR.set(pr.number, {
              pr: pr.number,
              count: matching.length,
              created: Math.min(
                ...matching.map((r) => Date.parse(r.created_at)),
              ),
            })
        }
        if (pulls.length < 100) break
        if (page === 3) partial = true
      }
    }
    const approvals = {
      ts: now,
      partial,
      items: [...byPR.values()].sort((a, b) => a.created - b.created),
    }
    for (const feed of feeds) if (feed[repo]) feed[repo].approvals = approvals
  }
}
