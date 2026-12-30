import { deploymentOrigin } from './origin.js'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const { ORION_API_KEY, ACCESS, CONFIG } = JSON.parse(
  fs.readFileSync('.private/secrets.json'),
)
const file = '.private/orion-week-original.json'
async function schedules(body) {
  const r = await fetch('https://api.orionsleep.com/v1/schedules', {
    method: body ? 'PUT' : 'GET',
    redirect: 'error',
    headers: {
      Authorization: 'Bearer ' + ORION_API_KEY,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (!r.ok)
    throw Error('Orion HTTP ' + r.status + ' ' + (await r.json()).error.code)
  return (await r.json()).schedules
}
const current = await schedules()
const list = Object.values(current)
assert.equal(list.length, 2)
for (const s of list) {
  assert.equal(s.week.length, 7)
  assert.equal(new Set(s.week.map((d) => d.day)).size, 7)
  console.log(
    'Weekly days enabled',
    s.week.filter((d) => d.enabled).length,
    'night enabled',
    s.nights.map((n) => n.enabled),
  )
}
const mode = process.argv[2]
if (mode === 'backup') {
  fs.writeFileSync(file, JSON.stringify(current, null, 2), {
    flag: 'wx',
    mode: 0o600,
  })
  assert.deepEqual(JSON.parse(fs.readFileSync(file)), current)
  console.log('Both schedules backed up and verified')
}
if (mode === 'disable' || mode === 'restore') {
  const backup = JSON.parse(fs.readFileSync(file))
  const device = await (
    await fetch('https://api.orionsleep.com/v1/devices', {
      headers: { Authorization: 'Bearer ' + ORION_API_KEY },
      redirect: 'error',
    })
  ).json()
  const bed = device.devices.find((d) => d.id === JSON.parse(CONFIG).device)
  assert.ok(
    list.every(
      (s) =>
        bed.zones.some((z) => z.user?.id === s.user_id) && backup[s.user_id],
    ),
  )
  if (mode === 'disable') {
    const result = await (
      await fetch(deploymentOrigin() + '/api', {
        headers: { Authorization: 'Bearer ' + ACCESS },
        redirect: 'error',
      })
    ).json()
    if (
      !result.zones ||
      Date.now() - result.at > 90000 ||
      Object.values(result.zones).some((z) => z.unavailable)
    )
      throw Error('Waiting for fresh cloud readings')
  }
  for (const s of list) {
    const week = backup[s.user_id].week.map(({ day, enabled }) => ({
      day,
      enabled: mode === 'restore' ? enabled : false,
    }))
    if (
      week.some(
        (d) => s.week.find((w) => w.day === d.day).enabled !== d.enabled,
      )
    )
      await schedules({
        week,
        ...(s.user_id === device.user_id ? {} : { user_id: s.user_id }),
      })
  }
  const after = await schedules()
  for (const s of list) {
    const state = after[s.user_id]
    console.log(
      'Weekly days enabled',
      state.week.filter((d) => d.enabled).length,
      'night enabled',
      state.nights.map((n) => n.enabled),
    )
    for (const day of state.week)
      assert.equal(
        day.enabled,
        mode === 'restore'
          ? backup[s.user_id].week.find((d) => d.day === day.day).enabled
          : false,
      )
  }
}
