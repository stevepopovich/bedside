import { sides, orion, bedPresence, fahrenheit } from './core.js'

const wait = (message) => ({ setup: true, message })

// Only an authenticated browser can initiate discovery. Timers cannot activate a bed.
export async function discover(store, key, confirmation) {
  try {
    const { devices } = await orion(key)
    if (devices?.length !== 1 || !devices[0].id)
      return wait('Connect exactly one Orion bed to this account, then retry.')
    const { id, temperature_range: range } = devices[0]
    const data = await orion(key, '/' + encodeURIComponent(id))
    if (!data.status?.online)
      return wait('Bring the Orion hub online and try again.')
    const zones = sides.map((id) => data.zones?.find((z) => z.id === id))
    if (!zones.every(Boolean)) return wait('Bedside requires a two-zone bed.')
    if (zones.some((z) => z.on !== false || z.thermal_relief))
      return wait(
        'Turn both sides off in Orion and end thermal relief. Leave the hub plugged in.',
      )
    const min = Math.ceil(range?.min * 1.8 + 32),
      max = Math.floor(range?.max * 1.8 + 32)
    if (
      !Number.isFinite(min) ||
      !Number.isFinite(max) ||
      min < 50 ||
      max > 113 ||
      zones.some(
        (z) =>
          !Number.isFinite(z.temp) ||
          fahrenheit(z.temp) < min ||
          fahrenheit(z.temp) > max,
      )
    )
      return wait('Check both target temperatures in Orion and try again.')
    const prior = await store.get('pending')
    const clocks = prior?.id === id ? prior.clocks : {}
    const present = bedPresence(data, Date.now(), clocks)
    const targets = Object.fromEntries(
      zones.map((z) => [z.id, fahrenheit(z.temp)]),
    )
    const config = { device: id, min, max, targets }
    const unchanged = JSON.stringify(prior?.config) === JSON.stringify(config)
    const ticket =
      unchanged && prior.ticket ? prior.ticket : crypto.randomUUID()
    await store.put('pending', {
      id,
      clocks,
      config,
      ticket: present === false ? ticket : null,
    })
    if (present === null)
      return wait(
        'Checking both sensors. Leave the bed empty while we wait for fresh readings.',
      )
    if (present)
      return wait(
        'The bed still reports someone in it. Leave it empty for a minute.',
      )
    if (confirmation && confirmation === prior?.ticket && unchanged) {
      await store.put({ configured: config, [id + ':whole']: { clocks } })
      await store.delete('pending')
      return { activated: true }
    }
    return {
      setup: true,
      targets,
      ticket,
      message:
        'Both sensors report empty. Check the starting temperatures below.',
    }
  } catch (e) {
    return wait(
      /^Orion HTTP (401|403)$/.test(e.message)
        ? 'Check ORION_API_KEY in your Cloudflare Worker secrets and redeploy.'
        : 'Could not read Orion. Check your connection and retry.',
    )
  }
}
