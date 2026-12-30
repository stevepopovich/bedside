import test from 'node:test'
import assert from 'node:assert/strict'
import {
  decide,
  minute,
  occupancy,
  valid,
  read,
  bedPresence,
  wholeBed,
} from './core.js'
function bed() {
  let state = { target: 68 },
    now = 0,
    live = { on: false, temp: 20 }
  return (present, n = 1, action) => {
    let out
    for (let i = 0; i < n; i++) {
      now += minute
      out = decide(
        JSON.parse(JSON.stringify(state)),
        present === null ? null : { ...live, present },
        now,
        i === 0 ? action : null,
      )
      state = out.state
      Object.assign(live, out.command)
    }
    return out
  }
}
test('independent sides, cancellation and 10 minute exit', () => {
  const left = bed(),
    right = bed()
  assert.deepEqual(left(true).command, { on: true, temp: 20 })
  assert.equal(right(false).command, null)
  assert.equal(left(false, 10).view.on, true)
  assert.equal(left(true).command, null)
  assert.deepEqual(left(false, 11).command, { on: false })
  assert.equal(left(false).command, null)
})
test('manual off survives a short trip and resets at the next session', () => {
  const tick = bed()
  tick(true)
  tick(true, 1, { on: false })
  assert.equal(tick(true, 120).view.on, false)
  tick(false, 8)
  assert.equal(tick(true).view.on, false)
  tick(false, 11)
  assert.equal(tick(true).view.on, true)
})
test('empty preheat expires exactly once after 30 minutes', () => {
  const tick = bed()
  tick(false, 1, { on: true })
  assert.equal(tick(false, 29).view.on, true)
  assert.deepEqual(tick(false).command, { on: false })
})
test('entering cancels preheat, manual on clears off', () => {
  const tick = bed()
  tick(false, 1, { on: true })
  assert.equal(tick(true, 40).view.on, true)
  tick(true, 1, { on: false })
  assert.equal(tick(true, 1, { on: true }).view.on, true)
  assert.equal(tick(false, 11).view.on, false)
})
test('temperature persists without powering an empty bed', () => {
  const tick = bed()
  assert.equal(tick(false, 1, { target: 72 }).command, null)
  assert.equal(tick(true).command.temp, 22.2)
  tick(true, 1, { target: 65 })
  tick(false, 11)
  assert.equal(tick(true).command.temp, 18.3)
})
test('unavailable readings cannot count toward continuous absence', () => {
  const tick = bed()
  tick(true)
  tick(false, 9)
  assert.equal(tick(null, 5).command, undefined)
  assert.equal(tick(false, 10).view.on, true)
  assert.equal(tick(false).view.on, false)
})
test('missing, unknown, offline, stale and relief are blocked', () => {
  const data = {
    status: { online: true, sensors: { sensor1: { status_text: 'normal' } } },
    zones: [{ id: 'zone_a', on: false }],
  }
  const check = () =>
    read(data, 'zone_a', occupancy(data, 'sensor1', Date.now()))
  assert.equal(check().present, true)
  assert.equal(occupancy(data, 'sensor2', 0), null)
  data.zones[0].thermal_relief = {}
  assert.equal(check(), null)
  delete data.zones[0].thermal_relief
  data.status.online = false
  assert.equal(check(), null)
  data.status.online = true
  data.status.sensors.sensor1.status_text = 'unknown'
  assert.equal(check(), null)
  data.status.sensors.sensor1.status_text = 'left_bed'
  assert.equal(check().present, false)
  data.status.timestamp = Date.now() - 3 * minute
  assert.equal(check(), null)
})
test('request validation', () => {
  for (const a of [
    { id: 'zone_a', target: 120 },
    { id: 'zone_b', on: 'true' },
    { id: 'x', on: true },
    { id: 'zone_a', on: false, target: 65 },
  ])
    assert.equal(valid(a, { min: 50, max: 113 }), false)
})
test('independent pad clocks must advance before use and after a reset', () => {
  const clocks = {}
  const sample = {
    timestamp: 1675752755,
    status_text: 'left_bed',
    is_working: true,
  }
  const data = { status: { online: true, sensors: { sensor1: sample } } }
  const check = (t) => occupancy(data, 'sensor1', t * minute, clocks)
  assert.equal(check(0), null)
  sample.timestamp += 10
  assert.equal(check(1), false)
  assert.equal(check(2), false)
  assert.equal(check(3), null)
  sample.timestamp = 10
  assert.equal(check(4), null)
  sample.timestamp = 30
  sample.status_text = 'normal'
  assert.equal(check(5), true)
  sample.is_working = false
  assert.equal(check(6), null)
})
test('whole-bed occupancy distinguishes unknown from empty', () => {
  const check = (left, right) =>
    bedPresence(
      {
        status: {
          online: true,
          sensors: {
            sensor1: { status_text: left },
            sensor2: { status_text: right },
          },
        },
      },
      0,
      {},
    )
  assert.equal(check('normal', 'left_bed'), true)
  assert.equal(check('left_bed', 'normal'), true)
  assert.equal(check('normal', 'normal'), true)
  assert.equal(check('body_movement', 'unknown'), true)
  assert.equal(check('left_bed', 'unknown'), null)
  assert.equal(check('left_bed', 'left_bed'), false)
})
test('shared session keeps both running until ten uninterrupted empty minutes', () => {
  const saved = {},
    cfg = { targets: { zone_b: 66, zone_a: 71 } }
  const zones = ['zone_b', 'zone_a'].map((id) => ({ id, on: false }))
  const tick = (t, a, b, action) => {
    const sensors = { sensor1: { status_text: a }, sensor2: { status_text: b } }
    const { changes } = wholeBed(
      saved,
      { zones, status: { online: true, sensors } },
      cfg,
      t * minute,
      action,
    )
    for (const change of changes)
      Object.assign(
        zones.find((z) => z.id === change.id),
        change,
      )
    return zones.map((z) => z.on)
  }
  const inBed = 'normal',
    out = 'left_bed',
    on = [true, true],
    off = [false, false]
  assert.deepEqual(tick(0, out, inBed), on)
  assert.deepEqual(tick(1, inBed, inBed), on)
  assert.deepEqual(tick(2, inBed, out, { id: 'zone_b', target: 68 }), on)
  assert.deepEqual(saved.targets, { zone_b: 68, zone_a: 71 })
  for (let t = 3; t < 12; t++) assert.deepEqual(tick(t, out, out), on)
  assert.deepEqual(tick(12, out, inBed), on)
  for (let t = 13; t < 23; t++) assert.deepEqual(tick(t, out, out), on)
  assert.deepEqual(tick(23, out, out), off)
  assert.deepEqual(tick(24, inBed, out), on)
  assert.deepEqual(tick(25, inBed, out, { on: false }), off)
  assert.deepEqual(tick(26, out, inBed), off)
})
