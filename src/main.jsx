import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import * as stylex from '@stylexjs/stylex'
import './base.css'
import { combine } from './model.js'
import Fleet from './Fleet.jsx'
import Quota from './Quota.jsx'
import Collector from './Collector.jsx'
import CacheHealth from './CacheHealth.jsx'
import Activity from './Activity.jsx'
import Errors, { incidents } from './Errors.jsx'
import { Jobs, Queue } from './Jobs.jsx'
const styles = stylex.create({
  warning: {
    color: 'var(--gold)',
    backgroundColor: 'color-mix(in srgb, var(--gold) 12%, transparent)',
  },
  brand: { display: 'flex', alignItems: 'center', gap: 12 },
  live: { fontSize: 13, color: 'var(--mint)' },
  summary: {
    display: 'flex',
    gap: 16,
    flexWrap: 'wrap',
    color: 'var(--dim)',
    marginTop: 10,
    fontSize: 13,
  },
})
function Dashboard() {
  const [data, setData] = useState(null),
    [offline, setOffline] = useState(false),
    [now, setNow] = useState(Date.now),
    [filter, setFilter] = useState('All')
  useEffect(() => {
    let alive = true,
      timer
    const update = async () => {
      try {
        const response = await fetch(
          location.pathname.startsWith('/pulsar-ci')
            ? '/pulsar-ci/status'
            : '/status',
          { signal: AbortSignal.timeout(7000) },
        )
        if (!response.ok) throw Error()
        const next = await response.json()
        if (!Array.isArray(next.hosts)) throw Error()
        if (alive) {
          setData(next)
          setOffline(false)
        }
      } catch {
        if (alive) setOffline(true)
      }
      if (alive) timer = setTimeout(update, 5000)
    }
    update()
    const tick = setInterval(() => setNow(Date.now()), 1000)
    return () => {
      alive = false
      clearTimeout(timer)
      clearInterval(tick)
    }
  }, [])
  function showErrors(name) {
    setFilter(name)
    const details = document.getElementById('errors')
    details.open = true
    details.querySelector('summary').focus()
    details.scrollIntoView?.({ block: 'start' })
  }
  const hosts = data?.hosts || [],
    { jobs, used, limit, online, fresh } = combine(hosts, now),
    total = hosts.filter((h) => !h.pending).length
  const waiting = jobs
    .filter((j) => !j.ended && j.status === 'queued')
    .sort((a, b) => a.created - b.created || a.id - b.id)
  const unsupported = new Map()
  for (const h of hosts)
    for (const repo of ['lumen', 'browser']) {
      const row = h.github?.[repo]
      if (
        !row ||
        h.pending ||
        now - row.ts >= 120000 ||
        !h.host ||
        now - h.host.ts >= 20000
      )
        continue
      for (const job of row.unsupported || []) {
        if (Number.isSafeInteger(job.id) && Number.isSafeInteger(job.run))
          unsupported.set(repo + '-' + job.id, { ...job, repo })
      }
    }
  const events = incidents(hosts, now)
  return (
    <main>
      <header>
        <div {...stylex.props(styles.brand)}>
          <svg
            width="32"
            height="32"
            viewBox="0 0 32 32"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            aria-hidden="true"
          >
            <rect x="2" y="3" width="28" height="11" rx="3" />
            <rect x="2" y="18" width="28" height="11" rx="3" />
            <path d="M7 8.5h3m-3 15h3M20 8.5h5m-5 15h5" />
          </svg>
          <h1>Runners</h1>
        </div>
        <span
          {...stylex.props(
            styles.live,
            (offline || online !== total) && styles.warning,
          )}
          role="status"
        >
          {offline
            ? data
              ? 'Disconnected · last known state'
              : 'Disconnected · retrying'
            : data
              ? '● ' + online + ' / ' + total + ' hosts online'
              : 'Connecting…'}
        </span>
      </header>
      {data && (
        <>
          <div {...stylex.props(styles.summary)}>
            <span>
              {used} {used === 1 ? 'VM' : 'VMs'} running
            </span>
            <span>{limit} slots enabled</span>
            <span>
              {waiting.length} waiting
              {unsupported.size > 0 &&
                ' · ' + unsupported.size + ' unsupported'}
              {!fresh && ' · partial'}
            </span>
          </div>
          <Quota hosts={hosts} now={now} />
          <Fleet {...{ hosts, events, now, showErrors }} />
          <Collector {...{ hosts, now }} />
          <Queue
            {...{ waiting, fresh, now }}
            unsupported={[...unsupported.values()]}
          />
          <section>
            <details id="errors">
              <summary>
                <strong>Errors</strong>{' '}
                <span className={'badge ' + (events.length ? 'warn' : 'good')}>
                  {events.length} in 24h
                </span>
              </summary>
              <Errors
                key={filter}
                {...{ hosts, events, filter, setFilter, now }}
              />
            </details>
          </section>
          <CacheHealth {...{ hosts, jobs, now }} />
          <Activity {...{ hosts, now }} />
          <div id="jobs">
            <Jobs {...{ jobs, now }} />
          </div>
        </>
      )}
    </main>
  )
}
createRoot(document.getElementById('root')).render(<Dashboard />)
