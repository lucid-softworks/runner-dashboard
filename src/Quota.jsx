import * as stylex from '@stylexjs/stylex'
import { fmt } from './common.jsx'

const styles = stylex.create({
  row: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 14,
    rowGap: 6,
    fontSize: 13,
    color: 'var(--dim)',
    marginTop: 12,
    paddingBlock: 10,
    borderBlock: '1px solid var(--edge)',
    fontVariantNumeric: 'tabular-nums',
  },
  meter: {
    width: 110,
    height: 6,
    borderRadius: 4,
    overflow: 'hidden',
    backgroundColor: 'var(--edge)',
  },
  fill: { height: '100%', backgroundColor: 'var(--blue)' },
  low: { backgroundColor: 'var(--gold)' },
  group: { display: 'flex', alignItems: 'center', gap: 10 },
})
const count = (value) => value.toLocaleString('en-US')
export default function Quota({ hosts, now }) {
  const quota = hosts
    .flatMap((h) => Object.values(h.github || {}).map((r) => r.quota))
    .filter(
      (q) =>
        q &&
        [q.ts, q.used, q.limit, q.remaining, q.reset].every(
          Number.isSafeInteger,
        ) &&
        q.limit > 0 &&
        q.used >= 0 &&
        q.remaining >= 0 &&
        q.used + q.remaining === q.limit,
    )
    .sort((a, b) => b.ts - a.ts)[0]
  if (!quota) return null
  const { used, limit, remaining, reset, ts, backoff } = quota
  const paused = backoff > now
  const stale = now - ts > 120000 || now >= reset
  const low = remaining <= limit * 0.2 || paused || stale
  return (
    <div
      {...stylex.props(styles.row)}
      role="group"
      aria-label="GitHub API quota"
    >
      <div {...stylex.props(styles.group)}>
        <b>GitHub API</b>
        <div {...stylex.props(styles.meter)} aria-hidden="true">
          <div
            {...stylex.props(styles.fill, low && styles.low)}
            style={{ width: (100 * used) / limit + '%' }}
          />
        </div>
      </div>
      <span>
        {count(used)} / {count(limit)} used
      </span>
      <b className={low ? 'warn' : 'good'}>{count(remaining)} remaining</b>
      <span>
        {reset > now ? 'Resets in ' + fmt(reset - now) : 'Awaiting new quota'}
      </span>
      {paused && (
        <span className="warn">
          Collection paused · retry in {fmt(backoff - now)}
        </span>
      )}
      {stale && <span className="warn">Last reading {fmt(now - ts)} ago</span>}
    </div>
  )
}
