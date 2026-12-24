import * as stylex from '@stylexjs/stylex'
const s = stylex.create({
  switcher: {
    display: 'flex',
    alignItems: 'center',
    padding: 3,
    borderRadius: 9,
    backgroundColor: 'color-mix(in srgb, var(--edge) 45%, transparent)',
    gap: 2,
    flexWrap: 'wrap',
  },
  active: { backgroundColor: 'var(--mint)', color: 'var(--surface)' },
})
export function Options({ name, values, value, onChange }) {
  return (
    <div {...stylex.props(s.switcher)} role="group" aria-label={name}>
      {values.map((v) => (
        <button
          key={v}
          aria-pressed={v === value}
          onClick={() => onChange(v)}
          {...stylex.props(v === value && s.active)}
        >
          {v}
        </button>
      ))}
    </div>
  )
}
export function Table({ heads, rows }) {
  return (
    <div className="scroll">
      <table>
        <thead>
          <tr>
            {heads.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, k) => (
                <td key={k}>{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
export const clock = (t) =>
  new Date(t).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
export const gib = (m) =>
  m > 0 ? (m / 1024).toFixed(2) + ' GiB' : m === 0 ? '0 GiB' : '—'
export const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '—')
export function fmt(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '—'
  const n = Math.round(ms / 1000)
  return n >= 3600
    ? Math.floor(n / 3600) + 'h ' + Math.floor((n % 3600) / 60) + 'm'
    : n >= 60
      ? Math.floor(n / 60) + 'm ' + (n % 60) + 's'
      : n + 's'
}
export function Job({ j }) {
  const url =
    'https://github.com/lucid-softworks/' +
    (j.repo === 'lumen' ? 'lumen' : 'browser')
  return (
    <>
      <div className="clip">
        {cap(j.repo)} ·{' '}
        <a
          target="_blank"
          rel="noreferrer"
          href={url + '/actions/runs/' + Number(j.run) + '/job/' + Number(j.id)}
        >
          {j.name} ↗
        </a>
      </div>
      <small className="clip" title={[j.branch, j.title].join(' · ')}>
        {j.pr ? (
          <>
            <a
              target="_blank"
              rel="noreferrer"
              href={url + '/pull/' + Number(j.pr)}
            >
              #{j.pr}
            </a>{' '}
            ·{' '}
          </>
        ) : null}
        {j.platform && j.platform + ' · '}
        {j.branch} · <code>{j.sha}</code> {j.title}
      </small>
    </>
  )
}
