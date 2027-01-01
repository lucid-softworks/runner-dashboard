import { useState } from 'react'
import { clock, Job, Table, Options, fmt, cap, gib } from './common.jsx'
import { summarize, category, hour } from './model.js'
export function Queue({ waiting, now, fresh, unsupported = [] }) {
  return (
    <section id="queue">
      <div className="bar">
        <h2>Queue</h2>
        <span className="badge blue">
          {waiting.length} waiting
          {unsupported.length > 0 &&
            ' · ' + unsupported.length + ' unsupported'}
          {!fresh && ' · partial'}
        </span>
      </div>
      {unsupported.length > 0 && (
        <div role="status">
          <span className="badge warn">Unsupported runner labels</span>
          <p>No configured pool matches all requested labels.</p>
          {unsupported.map((j) => (
            <p key={j.repo + j.id} className="unsupported">
              <a
                href={
                  'https://github.com/lucid-softworks/' +
                  j.repo +
                  '/actions/runs/' +
                  j.run +
                  '/job/' +
                  j.id
                }
              >
                {cap(j.repo)} job #{j.id}
              </a>{' '}
              · <code>{j.labels.join(', ')}</code>
            </p>
          ))}
        </div>
      )}
      {waiting.length ? (
        <>
          <Table
            heads={['Job', 'Host', 'Waiting', 'Est. start', 'Est. finish']}
            rows={waiting.map((j) => [
              <Job j={j} />,
              j.source,
              fmt(now - j.created),
              ...['start', 'finish'].map((k) =>
                j.eta?.[k] != null
                  ? '~' + clock(Math.max(now, j.base + j.eta[k]))
                  : '—',
              ),
            ])}
          />
          <small>
            Local times assume oldest first, 30s setup and seven-day median
            runtime by project and workload, falling back to the project median.
            GitHub can change the order.
          </small>
        </>
      ) : (
        <p className="empty">
          {unsupported.length
            ? 'No runnable jobs waiting'
            : fresh
              ? 'Queue clear'
              : 'No known waiting jobs · incomplete coverage'}
        </p>
      )}
    </section>
  )
}
export function Jobs({ jobs, now }) {
  const [range, setRange] = useState('24h'),
    [filter, setFilter] = useState('All'),
    [index, setIndex] = useState(0)
  const done = jobs
    .filter(
      (j) =>
        j.ended >= now - { '1h': 1, '24h': 24, '7d': 168 }[range] * hour &&
        (filter === 'All' || j.repo === filter.toLowerCase()),
    )
    .sort((a, b) => b.ended - a.ended)
  const all = summarize(done),
    pages = Math.max(1, Math.ceil(done.length / 8)),
    page = Math.min(index, pages - 1)
  const rows = ['All jobs', ...new Set(done.map(category))].map((name, i) => {
    const s = i ? summarize(done.filter((j) => category(j) === name)) : all
    return [
      name + ' · ' + s.n,
      ...[s.wait, s.run, s.total].map((t) => (
        <>
          {fmt(t.mean)}
          <small>{fmt(t.median)}</small>
        </>
      )),
      s.known ? (
        <>
          <span className="blue">{s.rate}%</span>
          <small>
            {s.hits} / {s.known}
          </small>
        </>
      ) : (
        '—'
      ),
    ]
  })
  return (
    <>
      <section>
        <div className="bar">
          <h2>Job performance</h2>
          <div className="controls">
            <Options
              name="Project"
              values={['All', 'Lumen', 'Browser']}
              value={filter}
              onChange={(v) => {
                setFilter(v)
                setIndex(0)
              }}
            />
            <Options
              name="Job range"
              values={['1h', '24h', '7d']}
              value={range}
              onChange={(v) => {
                setRange(v)
                setIndex(0)
              }}
            />
          </div>
        </div>
        <Table
          heads={['Workload', 'Wait', 'Runtime', 'Total', 'Cache hits']}
          rows={rows}
        />
        <small id="sample">
          Mean on top, median below · {all.n} of {done.length} completed jobs
          with valid success or failure timings · Cache rate uses reported hits
          and misses.
        </small>
      </section>
      <section>
        <div className="bar">
          <h2>Recent jobs</h2>
          <div className="controls">
            <button disabled={!page} onClick={() => setIndex(page - 1)}>
              Previous
            </button>
            <span>
              {page + 1} / {pages}
            </span>
            <button
              disabled={page === pages - 1}
              onClick={() => setIndex(page + 1)}
            >
              Next
            </button>
          </div>
        </div>
        {done.length ? (
          <Table
            heads={[
              'Job',
              'Host',
              'Ended',
              'Wait',
              'Run',
              'Peak RAM',
              'Cache',
              'Result',
            ]}
            rows={done
              .slice(page * 8, page * 8 + 8)
              .map((j) => [
                <Job j={j} />,
                j.source,
                fmt(Math.max(0, now - j.ended)) + ' ago',
                fmt(j.started - j.created),
                fmt(j.started ? j.ended - j.started : null),
                gib(j.peak),
                ['hit', 'miss'].includes(j.cache) ? cap(j.cache) : '—',
                <span
                  className={
                    j.status === 'success'
                      ? 'good'
                      : j.status === 'failure'
                        ? 'bad'
                        : 'note'
                  }
                >
                  {cap(j.status)}
                </span>,
              ])}
          />
        ) : (
          <p className="empty">No completed jobs in this window</p>
        )}
      </section>
    </>
  )
}
