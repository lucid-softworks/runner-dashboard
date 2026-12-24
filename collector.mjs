import { cacheSampler } from './cache-health.mjs'
const sampleCaches = cacheSampler()
import { sampleQuota } from './quota.mjs'
let quota
import { createPrivateKey, sign } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'

const owner = 'lucid-softworks'
const repos = ['lumen', 'browser']
import { settings } from './drivers.mjs'
const { driver, labels } = settings(process.env)
const issuer = readFileSync('../app-id', 'utf8').trim()
const key = createPrivateKey(readFileSync('../app.pem'))
const tokens = new Map()

function jwt() {
  const encode = (value) =>
    Buffer.from(JSON.stringify(value)).toString('base64url')
  const now = Math.floor(Date.now() / 1000)
  const data =
    encode({ alg: 'RS256', typ: 'JWT' }) +
    '.' +
    encode({ iss: issuer, iat: now - 60, exp: now + 480 })
  return (
    data +
    '.' +
    sign('RSA-SHA256', Buffer.from(data), key).toString('base64url')
  )
}

async function api(token, path, method = 'GET', body) {
  const response = await fetch('https://api.github.com/' + path, {
    method,
    redirect: 'error',
    signal: AbortSignal.timeout(20000),
    headers: {
      Authorization: 'Bearer ' + token,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'lucid-pulsar-ci',
      'Content-Type': 'application/json',
    },
    body: body && JSON.stringify(body),
  })
  if (path.includes('/actions/')) quota = sampleQuota(response.headers) ?? quota
  if (!response.ok)
    throw Error(method + ' ' + path + ' returned ' + response.status)
  return response.status === 204 ? null : response.json()
}

async function token(repo) {
  const cached = tokens.get(repo)
  if (cached && Date.parse(cached.expires_at) > Date.now() + 120000)
    return cached.token
  const installation = await api(
    jwt(),
    'repos/' + owner + '/' + repo + '/installation',
  )
  if (installation.account.login !== owner)
    throw Error('Unexpected installation owner')
  const grant = await api(
    jwt(),
    'app/installations/' + installation.id + '/access_tokens',
    'POST',
    {
      repositories: [repo],
      permissions: { actions: 'read' },
    },
  )
  tokens.set(repo, grant)
  return grant.token
}

function actions(repo, path, method, body) {
  return token(repo).then((t) =>
    api(t, 'repos/' + owner + '/' + repo + '/actions/' + path, method, body),
  )
}

import { read, save } from './observations.mjs'
import { cacheResult, normalize } from './signals.mjs'
const state = read('jobs.json', {})
const metadata = read('metadata.json', {})
const since = () =>
  Math.max(Date.now() - 7 * 86400000, Date.parse('2026-12-22T15:59:00Z'))
const issue = (repo, e) =>
  console.error(
    new Date().toISOString(),
    repo,
    'GitHub API error',
    e.message.match(/returned \d+/)?.[0] || 'unavailable',
  )

async function restore(repo, id) {
  const res = await fetch(
    'https://api.github.com/repos/' +
      owner +
      '/' +
      repo +
      '/actions/jobs/' +
      id +
      '/logs',
    {
      headers: { Authorization: 'Bearer ' + (await token(repo)) },
      signal: AbortSignal.timeout(10000),
      redirect: 'manual',
    },
  )
  if (res.status !== 302) throw Error('returned ' + res.status)
  const url = new URL(res.headers.get('location'))
  if (
    url.protocol !== 'https:' ||
    !url.hostname.endsWith('.blob.core.windows.net')
  )
    throw Error('unrecognized download host')
  const response = await fetch(url, {
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
    headers: { Range: 'bytes=0-131071' },
  })
  if (!response.ok) throw Error('returned ' + response.status)
  let data = ''
  for await (const chunk of response.body) {
    data += Buffer.from(chunk).toString()
    if (data.length >= 131072) break
  }
  return cacheResult(data)
}
const pulls = new Map()
async function lookup(repo, run) {
  if (run.event !== 'pull_request' || run.pull_requests?.length) return
  const key = 'pr-' + repo + '-' + run.id
  if (!metadata[key]?.number) {
    // Cache the public PR list so forked heads do not need more app permissions.
    if (!pulls.has(repo) || Date.now() - pulls.get(repo).ts > 180000) {
      const list = await apiPublic(
        'repos/' +
          owner +
          '/' +
          repo +
          '/pulls?state=all&sort=updated&direction=desc&per_page=100',
      )
      pulls.set(repo, { ts: Date.now(), list })
    }
    const list = pulls.get(repo).list
    const pr =
      list.find((p) => p.head?.sha === run.head_sha) ||
      list.find(
        (p) =>
          p.head?.ref === run.head_branch &&
          p.head?.repo?.full_name === run.head_repository?.full_name &&
          p.created_at <= run.created_at &&
          (!p.closed_at || p.closed_at >= run.created_at),
      )
    if (pr)
      metadata[key] = { ts: Date.now(), number: pr.number, title: pr.title }
  }
  const value = metadata[key]
  if (value?.number) {
    run.pull_requests = [{ number: value.number }]
    run.display_title = value.title || run.display_title
  }
}
async function apiPublic(path) {
  const response = await fetch('https://api.github.com/' + path, {
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
  })
  if (!response.ok) throw Error('returned ' + response.status)
  return response.json()
}
const known = new Map()
async function refresh(repo, full) {
  const files =
    repo === 'lumen'
      ? driver === 'fusion'
        ? ['jit.yml', 'nightly.yml', 'release.yml']
        : ['jit.yml']
      : driver === 'fusion'
        ? ['desktop.yml', 'ci.yml']
        : ['desktop.yml']
  const byId = new Map(
    (state[repo]?.jobs || [])
      .filter((j) => j.ended >= since())
      .map((j) => [j.id, j]),
  )
  const runs = new Map()
  async function load(filter) {
    for (const file of files)
      for (let page = 1; page <= 10; page++) {
        const { workflow_runs: batch } = await actions(
          repo,
          'workflows/' +
            file +
            '/runs?per_page=100&page=' +
            page +
            '&' +
            filter,
        )
        for (const run of batch)
          if (
            run.conclusion !== 'skipped' &&
            Date.parse(run.updated_at) >= since()
          )
            runs.set(run.id, run)
        if (batch.length < 100) break
      }
  }
  const from = full
    ? since()
    : Math.max(since(), (state[repo]?.ts || 0) - 600000)
  await load(
    'created=' + encodeURIComponent('>=' + new Date(from).toISOString()),
  )
  if (!full) {
    for (const status of ['queued', 'in_progress'])
      await load('status=' + status)
    for (const job of state[repo]?.jobs || []) {
      if (!job.ended && !runs.has(job.run))
        runs.set(job.run, await actions(repo, 'runs/' + job.run))
    }
  }
  for (const run of runs.values()) {
    const key = repo + '-' + run.id + '-' + run.run_attempt
    const prior = known.get(key)
    if (prior && prior === run.updated_at && run.status === 'completed')
      continue
    const { jobs } = await actions(
      repo,
      'runs/' + run.id + '/jobs?per_page=100',
    )
    const matches = jobs.filter(
      (j) =>
        j.labels.some(
          (l) =>
            labels.includes(l) || (driver === 'tart' && /^pulsar-\d+$/.test(l)),
        ) && j.conclusion !== 'skipped',
    )
    if (matches.length) {
      try {
        await lookup(repo, run)
      } catch (e) {
        issue(repo, e)
      }
      for (const j of matches) {
        const row = normalize(repo, run, j)
        row.platform = j.labels.find((l) => labels.includes(l))
        if (!row.ended || row.ended >= since()) byId.set(j.id, row)
      }
    }
    if (run.status === 'completed') known.set(key, run.updated_at)
  }
  if (known.size > 2000) known.clear()
  const jobs = [...byId.values()]
  for (const j of jobs) {
    const key = 'cache-' + j.id
    if (
      j.ended &&
      j.cache === 'unknown' &&
      (!metadata[key] || (metadata[key].retry || Infinity) < Date.now())
    ) {
      try {
        metadata[key] = { ts: Date.now(), value: await restore(repo, j.id) }
      } catch (e) {
        issue(repo, e)
        metadata[key] = {
          ts: Date.now(),
          value: 'unknown',
          retry: Date.now() + 900000,
        }
      }
    }
    if (metadata[key]) j.cache = metadata[key].value
    if (!j.pr && metadata['pr-' + repo + '-' + j.run]?.number)
      j.pr = metadata['pr-' + repo + '-' + j.run].number
  }
  return { ts: Date.now(), jobs, cacheHealth: state[repo]?.cacheHealth }
}
let pass = 0
for (;;) {
  await Promise.all(
    repos.map(async (repo) => {
      try {
        state[repo] = await refresh(repo, pass % 60 === 0 || !state[repo]?.ts)
      } catch (e) {
        issue(repo, e)
      }
    }),
  )
  for (const [k, v] of Object.entries(metadata))
    if (v.ts < since()) delete metadata[k]
  save('metadata.json', metadata)
  if (!quota || quota.remaining > 800)
    await sampleCaches(actions, [state]).catch((e) => issue('lumen', e))
  if (quota) for (const row of Object.values(state)) row.quota = quota
  save('jobs.json', state)
  pass++
  await sleep(30000)
}
