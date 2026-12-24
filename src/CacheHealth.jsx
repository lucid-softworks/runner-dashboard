import * as stylex from '@stylexjs/stylex'
import { gib, fmt } from './common.jsx'

const styles = stylex.create({
  grid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 360px), 1fr))',
    gap: 12,
  },
  pool: {
    border: '1px solid var(--edge)',
    borderRadius: 12,
    padding: 14,
    display: 'grid',
    gap: 8,
    fontVariantNumeric: 'tabular-nums',
  },
  row: {
    display: 'flex',
    alignItems: 'center',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 6,
  },
})
const names = {
  ARM64: /^test \((lucid-macos-arm64|pulsar-macos)\)$/,
  X64: /^test \((lucid-macos-x64|quasar-macos|intel-macos)\)$/,
}
export default function CacheHealth({ hosts, jobs, now }) {
  const snapshot = hosts
    .map((h) => h.github?.lumen?.cacheHealth)
    .filter((s) => Number.isSafeInteger(s?.ts))
    .sort((a, b) => b.ts - a.ts)[0]
  if (!snapshot) return null
  const stale = now - snapshot.ts > 600000
  return (
    <section aria-label="Lumen JIT cache">
      <div className="bar">
        <h2>Lumen JIT cache</h2>
        <span className={'badge ' + (stale ? 'warn' : 'blue')}>
          {stale ? 'Stale · ' : ''}Checked {fmt(Math.max(0, now - snapshot.ts))}{' '}
          ago
        </span>
      </div>
      <div {...stylex.props(styles.grid)}>
        {Object.entries(names).map(([arch, pattern]) => {
          const sample = jobs.filter(
            (j) =>
              j.repo === 'lumen' &&
              pattern.test(j.name) &&
              j.ended >= now - 86400000 &&
              ['hit', 'miss'].includes(j.cache),
          )
          const hits = sample.filter((j) => j.cache === 'hit').length
          const archive = snapshot[arch]
          if (arch === 'X64' && !sample.length) return null
          return (
            <div key={arch} {...stylex.props(styles.pool)}>
              <div {...stylex.props(styles.row)}>
                <strong>
                  {arch === 'ARM64' ? 'Apple Silicon' : 'Intel'} · macOS
                </strong>
                <span className={'badge ' + (archive ? 'good' : 'warn')}>
                  {archive
                    ? gib(archive.bytes / 1048576)
                    : snapshot.partial
                      ? 'Unknown'
                      : 'No archive'}
                </span>
              </div>
              <small>
                {archive
                  ? 'Last save on main · ' +
                    fmt(Math.max(0, now - archive.saved)) +
                    ' ago'
                  : snapshot.partial
                    ? 'No match in the latest 100 caches'
                    : 'No JIT snapshot found on main'}
              </small>
              <div {...stylex.props(styles.row)}>
                <small>Restore hits · 24h</small>
                <strong>
                  {sample.length
                    ? Math.round((100 * hits) / sample.length) +
                      '% (' +
                      hits +
                      '/' +
                      sample.length +
                      ')'
                    : 'No readings'}
                </strong>
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}
