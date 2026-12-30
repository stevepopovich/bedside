import { mkdirSync } from 'node:fs'
mkdirSync('screenshots', { recursive: true })
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
const b = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const p = await b.newPage({ viewport: { width: 390, height: 844 } })
  p.setDefaultTimeout(4000)
  await p.goto('http://127.0.0.1:8743/')
  await p.waitForSelector('article')
  await p.screenshot({ path: 'screenshots/bedside.png' })
  assert.equal(await p.locator('article').count(), 2)
  assert.equal(await p.evaluate(() => document.body.scrollWidth), 390)
  const click = async (selector) => {
    await Promise.all([
      p.waitForResponse((r) => r.url().endsWith('/api')),
      p.click(selector),
    ])
    await p.waitForSelector('#cards:not([inert])')
  }
  const orig = await p.locator('strong').first().innerText()
  await click('#zone_bmore')
  assert.notEqual(await p.locator('strong').first().innerText(), orig)
  await click('#zone_bless')
  await click('[data-sit=zone_b]')
  await p.getByText('Off in 10 min').waitFor()
  await click('#power')
  await click('#power')
  await p.getByText('Off in 30 min').waitFor()
  await click('[data-sit=zone_a]')
  await click('#power')
  await p.getByText('Off for this session').waitFor()
  await click('[data-sit=zone_a]')
  for (let i = 0; i < 10; i++) await click('#skip')
  await p.getByText('Auto start ready').waitFor()
  await p.goto('http://127.0.0.1:8743/setup')
  await p.screenshot({ path: 'screenshots/connect.png' })
  console.log('Mobile checks passed')
} finally {
  await b.close()
}
