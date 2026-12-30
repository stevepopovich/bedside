import {
  mkdtempSync,
  readFileSync,
  statSync,
  unlinkSync,
  rmdirSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import http from 'node:http'
import assert from 'node:assert/strict'
const dir = mkdtempSync(join(tmpdir(), 'bedside-'))
process.chdir(dir)
let server
const listen = http.Server.prototype.listen
http.Server.prototype.listen = function () {
  server = this
  server.prependListener('request', (req) => {
    req.headers.host = '127.0.0.1:8743'
  })
  return listen.call(this, 0, '127.0.0.1')
}
const real = globalThis.fetch
let pad = null
globalThis.fetch = async (url, opts) => {
  assert.equal(opts.method, 'GET')
  assert.ok(url.startsWith('https://api.orionsleep.com/v1/devices'))
  const sensor = (n) => ({ status_text: pad === n ? 'normal' : 'left_bed' })
  return Response.json(
    url.endsWith('devices')
      ? { devices: [{ id: 'mock', temperature_range: { min: 10, max: 45 } }] }
      : {
          zones: ['zone_a', 'zone_b'].map((id) => ({
            id,
            on: false,
            temp: 20,
          })),
          status: {
            online: true,
            sensors: { sensor1: sensor(1), sensor2: sensor(2) },
          },
        },
  )
}
await import('./setup.js')
await once(server, 'listening')
try {
  const probe = async (body = {}) =>
    (
      await real('http://127.0.0.1:' + server.address().port + '/probe', {
        method: 'POST',
        headers: {
          Origin: 'http://127.0.0.1:8743',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      })
    ).json()
  assert.match(await probe({ key: 'os_fixture' }), /^Leave/)
  pad = 2
  assert.match(await probe(), /^Still detecting/)
  pad = null
  assert.match(await probe(), /^Verified/)
  const file = '.private/secrets.json'
  const cfg = JSON.parse(JSON.parse(readFileSync(file)).CONFIG)
  assert.deepEqual(cfg.targets, { zone_b: 68, zone_a: 68 })
  assert.equal(statSync(file).mode & 0o777, 0o600)
  unlinkSync(file)
  rmdirSync('.private')
  rmdirSync(dir)
  console.log('Read-only calibration passed')
} finally {
  server.close()
}
