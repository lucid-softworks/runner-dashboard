import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Options, Job, fmt, cap } from './common.jsx'
const s = stylex.create({
  item: {
    display: 'grid',
    gridTemplateColumns: {
      default: '155px minmax(0,1fr) minmax(0,32%)',
      '@media (max-width: 740px)': 'minmax(0,1fr)',
    },
    gap: 14,
    boxShadow: 'inset 0 1px var(--edge)',
    paddingBlock: 16,
    alignItems: 'start',
  },
  filter: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
    marginBlock: 16,
  },
  job: { minWidth: 0 },
  title: {
    display: 'flex',
    gap: 8,
    alignItems: 'center',
    flexWrap: 'wrap',
    marginBottom: 4,
  },
})
const types = { api: 'GitHub API', worker: 'Worker', boot: 'VM boot' }
export function incidents(hosts, now) {
  return hosts
    .flatMap(({ host, name, github }) =>
      (host?.events || [])
        .filter((e) => e.ts >= now - 86400000)
        .map((e) => {
          const jobs = github?.[e.repo]?.jobs || []
          const job = jobs.find((j) => e.runner && j.runner === e.runner)
          const requested = jobs.find(
            (j) => e.requested && j.id === e.requested,
          )
          return { ...e, name, job, requestedJob: requested }
        }),
    )
    .sort((a, b) => b.ts - a.ts)
}
function describe(e) {
  if (e.type === 'api')
    return e.code
      ? 'GitHub returned HTTP ' + e.code
      : e.reason === 'timeout'
        ? 'GitHub request timed out'
        : e.reason === 'fetch'
          ? 'Could not reach GitHub'
          : 'GitHub request failed'
  if (e.type === 'boot') return 'Virtual machine failed to start'
  if (e.reason === 'setup') return 'Worker reported a setup error'
  if (e.reason === 'launch') return 'Fusion failed to start the VM'
  if (e.reason === 'signal') return 'Worker stopped without an exit code'
  return (
    'Worker exited' +
    (e.exit != null ? ' with code ' + e.exit : ' unexpectedly')
  )
}
function context(e) {
  if (e.command)
    return 'tart ' + e.command + ' returned exit code ' + e.commandExit + '.'
  if (e.type === 'api')
    return e.code === '403'
      ? 'Check the GitHub API quota and app permissions.'
      : e.code === '401'
        ? 'Check the GitHub App credentials.'
        : 'Check collector connectivity and GitHub status.'
  if (e.job) return 'GitHub job status · ' + e.job.status.replaceAll('_', ' ')
  return (
    'No further cause recorded. Check the ' +
    (e.source === 'collector' ? 'collector' : 'controller') +
    ' log at this time.'
  )
}
export default function Errors({ events, hosts, filter, setFilter, now }) {
  const [type, setType] = useState('All')
  const [limit, setLimit] = useState(8)
  const shown = events.filter(
    (e) =>
      (filter === 'All' || filter === e.name) &&
      (type === 'All' || type === types[e.type]),
  )
  const stale = hosts
    .filter((h) => !h.pending && (!h.host || now - h.host.ts > 20000))
    .map((h) => h.name)
  return (
    <>
      <div {...stylex.props(s.filter)}>
        <Options
          name="Error host"
          values={['All', ...hosts.map((h) => h.name)]}
          value={filter}
          onChange={setFilter}
        />
        <Options
          name="Error type"
          values={['All', ...Object.values(types)]}
          value={type}
          onChange={(v) => {
            setType(v)
            setLimit(8)
          }}
        />
      </div>
      {stale.length > 0 && (
        <p className="warn">Incomplete telemetry · {stale.join(', ')}</p>
      )}
      {!shown.length && (
        <p className="empty">No recorded errors for this selection.</p>
      )}
      <small>{shown.length} matching · Local time · Newest first</small>
      {shown.slice(0, limit).map((e, i) => (
        <div {...stylex.props(s.item)} key={e.name + e.ts + i}>
          <div>
            <b>
              {e.name}
              {e.slot ? ' · Slot ' + e.slot : ''}
            </b>
            <small>
              {new Date(e.ts).toLocaleString([], {
                month: 'short',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
                hourCycle: 'h23',
              })}
            </small>
          </div>
          <div>
            <div {...stylex.props(s.title)}>
              <span className="badge warn">{types[e.type]}</span>
              <b>{describe(e)}</b>
            </div>
            <p>{context(e)}</p>
            <small>
              {e.source === 'collector' ? 'Collector' : 'Controller'}
              {e.repo ? ' · ' + cap(e.repo) : ''}
              {e.runner ? ' · Runner ' + e.runner : ''}
              {e.since
                ? ' · ' + fmt(e.ts - e.since) + ' after registration'
                : ''}
            </small>
          </div>
          <div {...stylex.props(s.job)}>
            {e.job ? (
              <Job j={e.job} />
            ) : e.requested ? (
              <>
                <small>Queued request · Assignment unconfirmed</small>
                {e.requestedJob ? (
                  <Job j={e.requestedJob} />
                ) : (
                  <>Job {e.requested}</>
                )}
              </>
            ) : (
              <small>
                {e.type === 'api'
                  ? 'Host telemetry'
                  : 'No matching job recorded'}
              </small>
            )}
          </div>
        </div>
      ))}
      {shown.length > limit && (
        <button className="blue" onClick={() => setLimit((n) => n + 8)}>
          Show more ({shown.length - limit} remaining)
        </button>
      )}
    </>
  )
}
