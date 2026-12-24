import { JSDOM } from 'jsdom'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
export async function mount(hosts) {
  const html = readFileSync('dist/index.html', 'utf8')
  assert.match(html, /cursor:\s*crosshair/)
  const { window } = new JSDOM(html, {
    url: 'https://example.test/pulsar-ci/',
    runScripts: 'outside-only',
    pretendToBeVisual: true,
  })
  const { document } = window
  window.fetch = async (path) => {
    assert.equal(path, '/pulsar-ci/status')
    return { ok: true, json: async () => ({ hosts }) }
  }
  window.eval(document.querySelector('script[type=module]').textContent)
  const get = (s) => document.querySelector(s)
  const click = async (s) => {
    get(s).click()
    await wait(12)
  }
  for (let i = 0; i < 40 && !get('#queue'); i++) await wait(10)
  assert.ok(get('#queue'))
  return {
    window,
    get,
    click,
    text: () => get('main').textContent,
  }
}
