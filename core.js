export const sides = ['zone_b', 'zone_a'] // Orion labels sides from the foot of the bed.
export const minute = 60000
export const celsius = (f) => Math.round(((f - 32) * 50) / 9) / 10
export const fahrenheit = (c) => Math.round(c * 1.8 + 32)
export async function orion(key, path = '', body) {
  const response = await fetch('https://api.orionsleep.com/v1/devices' + path, {
    method: body ? 'PUT' : 'GET',
    redirect: 'manual',
    signal: AbortSignal.timeout(8000),
    headers: {
      Authorization: 'Bearer ' + key,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (!response.ok) throw new Error('Orion HTTP ' + response.status)
  return response.json()
}
export function occupancy(data, sensor, now, clocks) {
  const s = data.status?.sensors?.[sensor]
  if (data.status?.online !== true || !s || s.is_working === false) return null
  // Each pad runs its own clock. Its absolute date can be years off.
  if (clocks && s.timestamp != null) {
    const value = Number(s.timestamp)
    if (!Number.isFinite(value) || value <= 0) return null
    const prev = clocks[sensor]
    if (!prev || value < prev.value || now - prev.seen > 2 * minute) {
      clocks[sensor] = { value, seen: now, advanced: null }
      return null
    }
    if (value > prev.value) prev.advanced = now
    prev.value = value
    prev.seen = now
    if (prev.advanced == null || now - prev.advanced >= 2 * minute) return null
  }
  for (const source of [s, data.status]) {
    for (const field of [
      'timestamp',
      'updated_at',
      'last_seen',
      'last_updated',
    ]) {
      if (clocks && source === s && field === 'timestamp') continue
      const value = source[field]
      if (value == null) continue
      const n = Number(value)
      const time = Number.isFinite(n)
        ? n < 1e11
          ? n * 1000
          : n
        : Date.parse(value)
      if (
        !Number.isFinite(time) ||
        now - time > 2 * minute ||
        time - now > minute
      )
        return null
    }
  }
  return ['normal', 'body_movement'].includes(s.status_text)
    ? true
    : s.status_text === 'left_bed'
      ? false
      : null
}
export function bedPresence(data, now, clocks) {
  const pads = ['sensor1', 'sensor2'].map((name) =>
    occupancy(data, name, now, clocks),
  )
  // A single fresh positive is enough. Silence on one pad cannot establish vacancy.
  return pads.includes(true)
    ? true
    : pads.every((value) => value === false)
      ? false
      : null
}
export function read(data, id, present) {
  const zone = data.zones?.find((z) => z.id === id)
  const measured = data.status?.zones?.find((z) => z.id === id)?.temp
  if (present === null || typeof zone?.on !== 'boolean' || zone.thermal_relief)
    return null
  return {
    present,
    on: zone.on,
    temp: zone.temp,
    actual: Number.isFinite(measured) ? fahrenheit(measured) : null,
  }
}
export function decide(previous, live, now, action) {
  const s = { ...previous }
  if (!live)
    return {
      state: { ...s, empty: null, last: null },
      view: { unavailable: true, target: s.target },
    }
  if (s.last == null || now - s.last > 2 * minute) s.empty = null
  s.last = now
  if (action?.target != null) s.target = action.target
  if (live.present) {
    s.empty = null
    s.until = null
  } else {
    s.empty ??= now
    if (now - s.empty >= 10 * minute) s.paused = false
  }
  if (action?.on === false) {
    s.paused = live.present || now - s.empty < 10 * minute
    s.until = null
    s.running = false
  } else if (action?.on === true) {
    s.paused = false
    s.until = live.present ? null : now + 30 * minute
    s.running = true
  }
  if (live.present) s.running = !s.paused
  else if (s.until != null) {
    s.running = now < s.until
    if (!s.running) s.until = null
  } else if (now - s.empty >= 10 * minute) s.running = false
  const on = !!s.running
  const temp = celsius(s.target)
  const update = {}
  if (on !== live.on) update.on = on
  if (action?.target != null) update.temp = temp
  const command = Object.keys(update).length ? update : null
  const until =
    s.until ??
    (!live.present && (on || s.paused) ? s.empty + 10 * minute : null)
  return {
    state: s,
    command,
    view: {
      target: s.target,
      on,
      present: live.present,
      actual: live.actual,
      paused: !!s.paused,
      until,
    },
  }
}
export function valid(a, config) {
  if (typeof a?.on === 'boolean') return Object.keys(a).length === 1
  if (!a || !sides.includes(a.id) || Object.keys(a).length !== 2) return false
  return (
    Number.isInteger(a.target) &&
    a.target >= config.min &&
    a.target <= config.max
  )
}

// Keep a separate confirmed snapshot so an unacknowledged command never
// masquerades as someone pressing a button in Orion.
export function observe(saved, zones) {
  const confirmed = (saved.confirmed ??= {})
  const event = {}
  for (const { id, on } of zones) {
    if (typeof on !== 'boolean' || !sides.includes(id)) continue
    if (id in confirmed && confirmed[id] !== on) event[id] = on
    confirmed[id] = on
  }
  return event
}

export function wholeBed(saved, data, cfg, now, action) {
  const present = data ? bedPresence(data, now, (saved.clocks ??= {})) : null
  const live = sides.map((id) => data && read(data, id, present))
  const ready = live.every(
    (z) =>
      z &&
      Number.isFinite(z.temp) &&
      fahrenheit(z.temp) >= cfg.min &&
      fahrenheit(z.temp) <= cfg.max,
  )
  const result = { min: cfg.min, max: cfg.max, at: now, zones: {} }
  const changes = []
  const targets = (saved.targets ??= { ...cfg.targets })
  const sessions = (saved.sessions ??= {})
  const first = !saved.confirmed
  const event = ready ? observe(saved, data.zones) : {}
  for (const [i, id] of sides.entries()) {
    const input = action?.id && action.id !== id ? null : action
    const previous = sessions[id] ?? saved.session ?? {}
    const effective = { ...input }
    if (ready) {
      targets[id] = fahrenheit(live[i].temp)
      // Preserve a running preheat during migration. A first read is silent.
      if (
        effective.on == null &&
        (id in event ||
          (first &&
            live[i].on !== !!previous.running &&
            (live[i].on || previous.running)))
      )
        effective.on = live[i].on
    }
    const { state, view, command } = decide(
      { ...previous, target: targets[id] },
      ready ? live[i] : null,
      now,
      effective,
    )
    const { target, ...timing } = state
    targets[id] = target
    sessions[id] = timing
    result.zones[id] = view
    if (command) changes.push({ id, ...command })
  }
  delete saved.session
  return { result, changes, event }
}
