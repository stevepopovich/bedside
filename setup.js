import http from 'node:http'
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import {
  orion,
  celsius,
  bedPresence,
  sides,
  fahrenheit,
  wholeBed,
  valid,
} from './core.js'
const host = '127.0.0.1:8743',
  origin = 'http://' + host
const demo = { min: 50, max: 113, targets: { zone_b: 65, zone_a: 72 } }
const samples = { zone_b: true, zone_a: false }
const mock = {}
let offset = 0
function preview(a) {
  if (a?.skip === 1) offset += 60000
  if (sides.includes(a?.id) && typeof a.present === 'boolean')
    samples[a.id] = a.present
  const zones = sides.map((id) => ({
    id,
    on: !!mock.sessions?.[id]?.running,
    temp: celsius(mock.targets?.[id] ?? demo.targets[id]),
  }))
  const pad = (id) => ({ status_text: samples[id] ? 'normal' : 'left_bed' })
  const data = {
    zones,
    status: {
      online: true,
      zones: zones.map((z) => ({
        ...z,
        temp: z.id === 'zone_b' ? 20.6 : 23.3,
      })),
      sensors: { sensor1: pad('zone_b'), sensor2: pad('zone_a') },
    },
  }
  const { result } = wholeBed(
    mock,
    data,
    demo,
    Date.now() + offset,
    valid(a, demo) ? a : null,
  )
  mock.confirmed = Object.fromEntries(
    sides.map((id) => [id, result.zones[id].on]),
  )
  return { ...result, demo: true, samples }
}
let session
async function calibrate(a) {
  if (a.key) {
    session = null
    const key = a.key.trim()
    if (!key.startsWith('os_'))
      return 'Use the personal key beginning with os_.'
    const { devices } = await orion(key)
    if (devices?.length !== 1)
      return 'Expected one bed. Check your account before continuing.'
    const { id, temperature_range: r } = devices[0]
    session = {
      key,
      clocks: {},
      cfg: {
        device: id,
        targets: {},
        min: Math.ceil(r.min * 1.8 + 32),
        max: Math.floor(r.max * 1.8 + 32),
      },
    }
    const first = await orion(key, '/' + encodeURIComponent(id))
    bedPresence(first, Date.now(), session.clocks)
    return 'Leave the bed empty and check again in 15 seconds.'
  }
  if (!session) return 'Enter the key again to start a new calibration.'
  const { key, cfg } = session
  const data = await orion(key, '/' + encodeURIComponent(cfg.device))
  if (!data.status?.online) return 'Bed is offline. Check its connection.'
  if (!sides.every((id) => data.zones?.find((z) => z.id === id)?.on === false))
    return 'Switch both zones off in Orion, then check again.'
  const present = bedPresence(data, Date.now(), session.clocks)
  if (present === null)
    return 'Waiting for fresh readings from both sensors. Check again in 15 seconds.'
  if (present)
    return 'Still detecting someone. Leave the bed empty and check again in a minute.'
  for (const id of sides) {
    const t = data.zones.find((z) => z.id === id).temp
    if (
      !Number.isFinite(t) ||
      fahrenheit(t) < cfg.min ||
      fahrenheit(t) > cfg.max
    )
      return 'Set valid target temperatures in Orion, then retry.'
    cfg.targets[id] = fahrenheit(t)
  }
  mkdirSync('.private', { recursive: true, mode: 0o700 })
  const file = '.private/secrets.json'
  const ACCESS = existsSync(file)
    ? JSON.parse(readFileSync(file)).ACCESS
    : randomBytes(32).toString('hex')
  writeFileSync(
    file,
    JSON.stringify({ ACCESS, CONFIG: JSON.stringify(cfg), ORION_API_KEY: key }),
    { mode: 0o600 },
  )
  session = null
  return (
    'Verified both sides. Saved locally. Left ' +
    cfg.targets.zone_b +
    '°F, right ' +
    cfg.targets.zone_a +
    '°F. No commands sent. You can close this page.'
  )
}
let busy = false
http
  .createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Frame-Options', 'DENY')
    if (req.headers.host !== host) {
      res.writeHead(403)
      return res.end()
    }
    const path = req.url.split('?')[0]
    if (
      req.method === 'POST' &&
      (req.headers.origin !== origin ||
        req.headers['content-type'] !== 'application/json')
    ) {
      res.writeHead(403)
      return res.end()
    }
    try {
      if (path === '/api' || (path === '/probe' && req.method === 'POST')) {
        let body = ''
        for await (const chunk of req) {
          body += chunk
          if (body.length > 4096) throw Error()
        }
        const a = JSON.parse(body || '{}')
        res.setHeader('Content-Type', 'application/json')
        if (path === '/api') return res.end(JSON.stringify(preview(a)))
        if (busy) return res.end(JSON.stringify('Check already in progress.'))
        busy = true
        try {
          res.end(JSON.stringify(await calibrate(a)))
        } finally {
          busy = false
        }
        return
      }
      const file = {
        '/': 'public/index.html',
        '/app.js': 'public/app.js',
        '/style.css': 'public/style.css',
        '/setup': 'setup.html',
      }[path]
      if (typeof file !== 'string') {
        res.writeHead(404)
        return res.end()
      }
      res.setHeader(
        'Content-Type',
        (file.endsWith('css')
          ? 'text/css'
          : file.endsWith('js')
            ? 'text/javascript'
            : 'text/html') + '; charset=utf-8',
      )
      res.end(readFileSync(file))
    } catch (e) {
      res.end(
        JSON.stringify(
          /^Orion HTTP \d+$/.test(e.message)
            ? e.message
            : 'Unable to check the bed. Verify your connection and retry.',
        ),
      )
    }
  })
  .listen(8743, '127.0.0.1', () => console.log(origin + '/setup'))
