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
const pushes = []
let expired = false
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
          if (req.url.startsWith('https://fcm.googleapis.com/')) {
            pushes.push([
              req.headers.get('content-encoding'),
              req.headers.get('authorization')?.startsWith('vapid '),
              (await req.arrayBuffer()).byteLength,
            ])
            return new Response(null, { status: expired ? 410 : 201 })
          }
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
  const push = async (op, subscription) =>
    mf.dispatchFetch(url + '/push', {
      method: 'POST',
      headers: {
        Origin: 'https://bed.test',
        Authorization: 'Bearer test-access-key-123',
      },
      body: JSON.stringify({ op, subscription }),
    })
  const key = (await (await push('key')).json()).publicKey
  assert.equal(key.length, 87)
  assert.equal((await (await push('key')).json()).publicKey, key)
  const pair = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveBits'],
  )
  const sub = {
    endpoint: 'https://fcm.googleapis.com/fcm/send/test',
    keys: {
      p256dh: Buffer.from(
        await crypto.subtle.exportKey('raw', pair.publicKey),
      ).toString('base64url'),
      auth: Buffer.alloc(16, 9).toString('base64url'),
    },
  }
  assert.equal(
    (await push('subscribe', { ...sub, endpoint: 'https://example.org/' }))
      .status,
    400,
  )
  assert.deepEqual(await (await push('subscribe', sub)).json(), { ok: true })
  assert.deepEqual(pushes, [['aes128gcm', true, 4096]])
  await worker.scheduled()
  assert.equal(pushes.length, 2)
  await worker.scheduled()
  assert.equal(pushes.length, 2)
  assert.deepEqual(writes, [
    [
      { id: 'zone_b', on: true },
      { id: 'zone_a', on: true },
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
  sensors.sensor2.status_text = 'normal'
  zones[0].temp = 20
  zones[0].on = false
  await worker.scheduled()
  assert.equal(writes.length, 3)
  const mixed = await (await api()).json()
  assert.equal(mixed.zones.zone_b.paused, true)
  assert.equal(mixed.zones.zone_a.on, true)
  assert.equal(mixed.zones.zone_b.target, 68)
  assert.equal(pushes.length, 5)
  await api({ id: 'zone_b', target: 70 })
  assert.deepEqual(writes.at(-1), [{ id: 'zone_b', temp: 21.1 }])
  await worker.scheduled()
  assert.equal(pushes.length, 5)
  assert.equal(zones[0].on, false)
  expired = true
  zones[0].on = true
  await worker.scheduled()
  assert.equal(pushes.length, 6)
  assert.equal((await (await push('status', sub)).json()).enabled, false)
  console.log('Cloudflare runtime tests passed')
} finally {
  await mf.dispose()
}
