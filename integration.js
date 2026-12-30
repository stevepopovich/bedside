import { Miniflare, Response, convertV4MiniflareOptions } from 'miniflare'
import assert from 'node:assert/strict'
const cfg = {
  device: 'test',
  targets: { zone_b: 65, zone_a: 72 },
  min: 50,
  max: 113,
}
const zones = [
  { id: 'zone_b', temp: 18, on: false },
  { id: 'zone_a', temp: 20, on: false },
]
const sensors = {
  sensor1: { status_text: 'normal' },
  sensor2: { status_text: 'left_bed' },
}
const writes = []
const mf = new Miniflare(
  convertV4MiniflareOptions({
    workers: [
      {
        name: 'orion',
        modules: true,
        scriptPath: 'dist/worker.js',
        compatibilityDate: '2026-05-01',
        durableObjects: { BED: { className: 'Bed', useSQLite: true } },
        bindings: {
          CONFIG: JSON.stringify(cfg),
          ACCESS: 'test-access-key-123',
          ORION_API_KEY: 'fixture',
        },
        outboundService: async (req) => {
          if (req.method === 'PUT') {
            const batch = (await req.json()).zones
            writes.push(batch)
            for (const c of batch)
              Object.assign(
                zones.find((z) => z.id === c.id),
                c,
              )
          }
          return Response.json({
            zones,
            status: { online: true, zones, sensors },
          })
        },
      },
    ],
  }),
)
try {
  const url = 'https://bed.test/api'
  const api = (body, origin = 'https://bed.test') =>
    mf.dispatchFetch(url, {
      method: body ? 'POST' : 'GET',
      headers: { Origin: origin, Authorization: 'Bearer test-access-key-123' },
      body: body && JSON.stringify(body),
    })
  assert.equal((await mf.dispatchFetch(url)).status, 401)
  assert.equal(
    (await api({ id: 'zone_a', on: true }, 'https://other.test')).status,
    403,
  )
  assert.equal((await api({ id: 'zone_a', target: 500 })).status, 400)
  const worker = await mf.getWorker()
  await worker.scheduled()
  assert.deepEqual(writes, [
    [
      { id: 'zone_b', on: true, temp: 18.3 },
      { id: 'zone_a', on: true, temp: 22.2 },
    ],
  ])
  const result = await (await api({ on: false })).json()
  assert.equal(result.zones.zone_b.paused, true)
  await worker.scheduled()
  assert.equal(writes.length, 2)
  assert.deepEqual(
    zones.map((z) => z.on),
    [false, false],
  )
  await api({ on: true })
  assert.equal(zones[1].on, true)
  sensors.sensor1.status_text = 'left_bed'
  sensors.sensor2.status_text = 'unavailable'
  await worker.scheduled()
  assert.equal((await (await api()).json()).zones.zone_a.unavailable, true)
  assert.equal(writes.length, 3)
  console.log('Cloudflare runtime tests passed')
} finally {
  await mf.dispose()
}
