import { deploymentOrigin } from './origin.js'
import { chromium } from 'playwright-core'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const origin = deploymentOrigin()
const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  page.setDefaultTimeout(10000)
  await page.goto(origin)
  assert.equal(new URL(page.url()).origin, origin)
  await page.getByRole('button', { name: 'Unlock controls' }).waitFor()
  const { ACCESS } = JSON.parse(readFileSync('.private/secrets.json'))
  await page.locator('input').fill(ACCESS)
  await page.getByRole('button', { name: 'Unlock controls' }).click()
  await page.waitForSelector('#power')
  assert.equal(await page.locator('article').count(), 2)
  assert.equal(await page.locator('aside').isVisible(), false)
  console.log(await page.locator('#cards').innerText())
  await page.reload()
  await page.waitForSelector('#power')
  await page.getByText('Lock', { exact: true }).click()
  await page.getByRole('button', { name: 'Unlock controls' }).waitFor()
  console.log('Private mobile access, reload and lock passed')
} finally {
  await browser.close()
}
