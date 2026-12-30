import { Miniflare, Response, convertV4MiniflareOptions } from 'miniflare'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { mkdirSync } from 'node:fs'

const ACCESS = 'simulated-password-123'
const zones = [
  { id: 'zone_a', on: false, temp: 22.2 },
  { id: 'zone_b', on: false, temp: 18.3 },
]
let calls = 0,
  timestamp = 100,
  empty = true
const writes = []
const mf = new Miniflare(
  convertV4MiniflareOptions({
    workers: [
      {
        name: 'bedside',
        modules: true,
        scriptPath: 'dist/worker.js',
        compatibilityDate: '2026-05-01',
        durableObjects: { BED: { className: 'Bed', useSQLite: true } },
        bindings: { ACCESS, ORION_API_KEY: 'os_fixture' },
        outboundService: async (req) => {
          calls++
          if (req.url.endsWith('/devices'))
            return Response.json({
              devices: [
                { id: 'fixture', temperature_range: { min: 10, max: 45 } },
              ],
            })
          if (req.method === 'PUT') {
            const batch = (await req.json()).zones
            writes.push(batch)
            for (const z of batch)
              Object.assign(
                zones.find((item) => item.id === z.id),
                z,
              )
          }
          timestamp += 15
          return Response.json({
            zones,
            status: {
              online: true,
              zones,
              sensors: {
                sensor1: {
                  timestamp,
                  status_text: empty ? 'left_bed' : 'normal',
                },
                sensor2: { timestamp, status_text: 'left_bed' },
              },
            },
          })
        },
      },
    ],
  }),
)
let browser
try {
  const worker = await mf.getWorker()
  const url = 'https://bed.test/api'
  await worker.scheduled()
  assert.equal((await mf.dispatchFetch(url)).status, 401)
  assert.equal(calls, 0)
  const post = (body) =>
    mf.dispatchFetch(url, {
      method: 'POST',
      headers: {
        Origin: 'https://bed.test',
        Authorization: 'Bearer ' + ACCESS,
      },
      body: JSON.stringify(body),
    })
  assert.equal((await post({ on: true })).status, 400)
  assert.equal(calls, 0)
  browser = await chromium.launch({ channel: 'chrome', headless: true })
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  page.setDefaultTimeout(6000)
  await page.addInitScript(() => {
    let sub
    Object.defineProperty(Notification, 'permission', { get: () => 'granted' })
    const manager = {
      getSubscription: async () => sub,
      subscribe: async ({ applicationServerKey }) => {
        if (applicationServerKey.length !== 65) throw Error()
        sub = {
          endpoint: 'https://fcm.googleapis.com/test',
          unsubscribe: async () => {
            sub = null
          },
        }
        return sub
      },
    }
    Object.defineProperty(navigator, 'serviceWorker', {
      value: {
        register: async () => {},
        ready: Promise.resolve({ pushManager: manager }),
      },
    })
  })
  let enabled = false,
    tests = 0
  await page.route('https://bed.test/**', async (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname
    if (path === '/api/push') {
      const { op } = req.postDataJSON()
      if (op === 'subscribe') {
        enabled = true
        tests++
      }
      if (op === 'remove') enabled = false
      return route.fulfill({
        json: { publicKey: Buffer.alloc(65).toString('base64url'), enabled },
      })
    }
    if (path === '/api') {
      const res = await mf.dispatchFetch(url, {
        method: req.method(),
        headers: req.headers(),
        body: req.postData() ?? undefined,
      })
      return route.fulfill({
        status: res.status,
        contentType: 'application/json',
        body: await res.text(),
      })
    }
    const file = {
      '/': 'index.html',
      '/style.css': 'style.css',
      '/app.js': 'app.js',
    }[path]
    return file ? route.fulfill({ path: 'public/' + file }) : route.abort()
  })
  await page.goto('https://bed.test/')
  await page.locator('input').fill(ACCESS)
  const click = (name) => page.getByRole('button', { name }).click()
  await click('Unlock controls')
  await page.getByText(/Checking both sensors/).waitFor()
  await click('Check again')
  await page.getByText('Enable automation').waitFor()
  await worker.scheduled()
  assert.equal(writes.length, 0)
  empty = false
  await click('Enable automation')
  await page.getByText(/still reports someone/).waitFor()
  await worker.scheduled()
  assert.equal(writes.length, 0)
  empty = true
  await click('Check again')
  await page.getByText('Enable automation').waitFor()
  mkdirSync('screenshots', { recursive: true })
  await page.screenshot({ path: 'screenshots/first-run.png' })
  await click('Enable automation')
  await page.getByText('Bed empty').waitFor()
  assert.equal(writes.length, 0)
  empty = false
  await worker.scheduled()
  assert.deepEqual(writes, [
    [
      { id: 'zone_b', on: true },
      { id: 'zone_a', on: true },
    ],
  ])
  await page.reload()
  await page.getByText('Bed occupied').waitFor()
  await click('Enable notifications')
  await page.getByText('Test sent.', { exact: false }).waitFor()
  await click('Send test alert')
  await page.waitForSelector('#test:enabled')
  assert.equal(tests, 2)
  await click('Disable')
  await page.getByText('Enable notifications').waitFor()
  assert.equal(enabled, false)
  zones[0].on = false
  await worker.scheduled()
  await page.reload()
  await page.getByText('Left side on', { exact: true }).waitFor()
  await page.getByText('All off').waitFor()
  await page.getByText('Enable notifications').waitFor()
  assert.equal(await page.evaluate(() => document.body.scrollWidth), 390)
  await page.screenshot({ path: 'screenshots/mixed.png', fullPage: true })
  console.log('Browser onboarding and scheduled automation passed')
} finally {
  await browser?.close()
  await mf.dispose()
}
