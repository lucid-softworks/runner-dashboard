import * as stylex from '@stylexjs/stylex'
import { fmt } from './common.jsx'
const styles = stylex.create({
  note: {
    color: 'var(--gold)',
    fontSize: 14,
    lineHeight: 1.5,
    marginBlock: 6,
    overflowWrap: 'anywhere',
  },
  list: { display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 10 },
  item: {
    display: 'grid',
    gap: 4,
    paddingBlock: 10,
    paddingInline: 14,
    borderRadius: 10,
    border: '1px solid var(--edge)',
    fontVariantNumeric: 'tabular-nums',
  },
})
export default function Collector({ hosts, now }) {
  const alerts = [],
    requests = []
  for (const repo of ['lumen', 'browser']) {
    const name = repo === 'lumen' ? 'Lumen' : 'Browser'
    const feeds = hosts
      .filter((h) => !h.pending)
      .map((h) => ({ name: h.name, row: h.github?.[repo] }))
    const stale = feeds.filter((f) => !(now - f.row?.ts < 120000))
    if (stale.length) {
      const latest = Math.max(...stale.map((f) => f.row?.ts || 0))
      const waiting = new Set(
        stale.flatMap((f) =>
          (f.row?.jobs || [])
            .filter((j) => !j.ended && j.status === 'queued')
            .map((j) => j.id),
        ),
      ).size
      alerts.push(
        name +
          ' collector stalled on ' +
          stale.map((f) => f.name).join(', ') +
          '. ' +
          (latest
            ? 'Last update ' +
              fmt(now - latest) +
              ' ago · ' +
              waiting +
              ' waiting then.'
            : 'No snapshot yet.'),
      )
    }
    const current = feeds.filter((f) => now - f.row?.ts < 120000)
    const left = Math.max(0, ...current.map((f) => f.row.unchecked || 0))
    if (left)
      alerts.push(
        name + ' queue is partial · ' + left + ' workflow runs still to check.',
      )
    else if (current.some((f) => f.row.partial))
      alerts.push(
        name + ' queue is partial · some jobs could not be refreshed.',
      )
    const approvals = feeds
      .map((f) => f.row?.approvals)
      .filter(Boolean)
      .sort((a, b) => b.ts - a.ts)[0]
    if (!approvals) continue
    if (now - approvals.ts > 600000)
      alerts.push(
        name + ' approvals last checked ' + fmt(now - approvals.ts) + ' ago.',
      )
    if (approvals.partial)
      alerts.push(name + ' approval list may be incomplete.')
    for (const item of approvals.items)
      if (Number.isSafeInteger(item.pr)) requests.push({ ...item, repo, name })
  }
  if (!requests.length && !alerts.length) return null
  return (
    <section aria-label="Collector status">
      {alerts.length > 0 && (
        <div role="status">
          {alerts.map((a) => (
            <div key={a} {...stylex.props(styles.note)}>
              {a}
            </div>
          ))}
        </div>
      )}
      {requests.length > 0 && (
        <>
          <div className="bar">
            <h2>Awaiting approval</h2>
            <span className="badge warn">
              {requests.length} {requests.length === 1 ? 'PR' : 'PRs'}
            </span>
          </div>
          <small>
            GitHub requires maintainer approval before these workflows can join
            the queue.
          </small>
          <div {...stylex.props(styles.list)}>
            {requests
              .sort((a, b) => a.created - b.created)
              .map((r) => (
                <a
                  key={r.repo + r.pr}
                  {...stylex.props(styles.item)}
                  href={
                    'https://github.com/lucid-softworks/' +
                    r.repo +
                    '/pull/' +
                    r.pr +
                    '/checks'
                  }
                >
                  {r.name} #{r.pr}
                  <small>
                    {r.count} {r.count === 1 ? 'workflow' : 'workflows'} ·{' '}
                    {fmt(now - r.created)}
                  </small>
                </a>
              ))}
          </div>
        </>
      )}
    </section>
  )
}
