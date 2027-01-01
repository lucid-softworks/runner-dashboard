import { matchPool, unsupportedJob } from './routing.mjs'
import { collect } from './progress.mjs'
import { approvalSampler } from './approvals.mjs'
const sampleApprovals = approvalSampler()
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

async function refresh(repo, full) {
  const fusion =
    driver === 'fusion' ? labels : settings({ DRIVER: 'fusion' }).labels
  const pools = {
    arm: driver === 'tart' ? labels : settings({ DRIVER: 'tart' }).labels,
    linux: fusion.filter((l) => l.includes('linux')),
    mac: fusion.filter((l) => !l.includes('linux')),
  }
  const { jobs, ...progress } = await collect({
    repo,
    previous: state[repo] || { jobs: [] },
    actions,
    since: since(),
    issue,
    discover: full,
    async normalize(run, j) {
      const pool = matchPool(repo, j.labels, pools)
      if (!pool) {
        if (
          driver !== 'tart' ||
          !j.labels?.length ||
          !j.labels?.every((l) => /^pulsar-\d+$/.test(l))
        )
          return unsupportedJob(run, j)
      } else if ((driver === 'tart') !== (pool === 'arm')) return
      try {
        await lookup(repo, run)
      } catch (e) {
        issue(repo, e)
      }
      return {
        ...normalize(repo, run, j),
        platform: j.labels[0],
      }
    },
  })
  let restored = false
  for (const j of jobs) {
    const key = 'cache-' + j.id
    if (
      !restored &&
      j.ended &&
      j.cache === 'unknown' &&
      (!metadata[key] || (metadata[key].retry || Infinity) < Date.now())
    ) {
      try {
        restored = true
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
  return {
    ...progress,
    jobs,
    approvals: state[repo]?.approvals,
    cacheHealth: state[repo]?.cacheHealth,
  }
}
let pass = 0
for (;;) {
  await Promise.all(
    repos.map(async (repo) => {
      try {
        state[repo] = await refresh(repo, pass % 12 === 0 || !state[repo]?.ts)
      } catch (e) {
        issue(repo, e)
      }
    }),
  )
  // Make scheduling data available before lower-priority inventory requests.
  if (quota) for (const row of Object.values(state)) row.quota = quota
  save('jobs.json', state)
  for (const [k, v] of Object.entries(metadata))
    if (v.ts < since()) delete metadata[k]
  save('metadata.json', metadata)
  for (const repo of repos)
    if (!quota || quota.remaining > 800)
      await sampleApprovals(
        repo,
        actions,
        (page) =>
          apiPublic(
            'repos/' +
              owner +
              '/' +
              repo +
              '/pulls?state=open&sort=updated&direction=desc&per_page=100&page=' +
              page,
          ),
        [state],
      ).catch((e) => issue(repo, e))
  if (!quota || quota.remaining > 800)
    await sampleCaches(actions, [state]).catch((e) => issue('lumen', e))
  if (quota) for (const row of Object.values(state)) row.quota = quota
  save('jobs.json', state)
  pass++
  await sleep(30000)
}
