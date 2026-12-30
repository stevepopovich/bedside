import { discover } from './onboarding.js'
import { DurableObject } from 'cloudflare:workers'
import { manage, notify } from './push.js'
import { observe, sides, wholeBed, valid, orion } from './core.js'
const reply = (value, status = 200) =>
  Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } })
const bed = (env) => env.BED.getByName('bed-v1')
const alerts = (env) => env.BED.getByName('alerts-v1')
async function tick(env, action, ctx) {
  const result = await bed(env).run(action, true)
  if (result?.event) {
    const { event, ...view } = result
    const delivery = alerts(env)
      .deliver(event)
      .catch(() => console.warn('Push delivery unavailable'))
    if (ctx) ctx.waitUntil(delivery)
    else await delivery
    return view
  }
  return result
}
function configured(env) {
  return (
    env.ORION_API_KEY &&
    env.ACCESS?.length >= 16 &&
    env.ACCESS !== env.ORION_API_KEY &&
    !env.ACCESS.startsWith('os_') &&
    env.ACCESS.trim() === env.ACCESS
  )
}
export default {
  async scheduled(_, env) {
    if (configured(env)) await tick(env, null)
  },
  async fetch(req, env, ctx) {
    const url = new URL(req.url)
    const push = url.pathname === '/api/push'
    if (!push && url.pathname !== '/api') {
      const res = await env.ASSETS.fetch(req)
      const headers = new Headers(res.headers)
      headers.set('Referrer-Policy', 'no-referrer')
      headers.set(
        'Content-Security-Policy',
        "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
      )
      return new Response(res.body, { status: res.status, headers })
    }
    if (!configured(env))
      return reply(
        {
          error:
            'In Cloudflare, set ORION_API_KEY and a separate ACCESS password of at least 16 characters. Save and redeploy.',
        },
        503,
      )
    const token = req.headers.get('Authorization')
    if (!token || token !== 'Bearer ' + env.ACCESS) return reply({}, 401)
    if (!push && req.method === 'GET')
      return reply(await bed(env).run(null, false))
    if (req.method !== 'POST' || req.headers.get('Origin') !== url.origin)
      return reply({}, 403)
    const a = await req.json().catch(() => null)
    if (!a || typeof a !== 'object') return reply({}, 400)
    const result = push
      ? await alerts(env).preferences(a, url.origin)
      : await tick(env, a, ctx)
    return result?.invalid ? reply({}, 400) : reply(result)
  },
}
export class Bed extends DurableObject {
  async preferences(action, origin) {
    return this.ctx.blockConcurrencyWhile(() =>
      manage(this.ctx.storage, action, origin),
    )
  }
  async deliver(event) {
    return this.ctx.blockConcurrencyWhile(() => notify(this.ctx.storage, event))
  }
  // Serialize phone actions with the minute tick so an old read cannot undo a manual override.
  async run(action, tick) {
    return this.ctx.blockConcurrencyWhile(async () => {
      const store = this.ctx.storage
      const cfg = this.env.CONFIG
        ? JSON.parse(this.env.CONFIG)
        : await store.get('configured')
      if (!cfg) {
        if (tick && !action) return null
        if (action && typeof action.activate !== 'string')
          return { invalid: true }
        return discover(store, this.env.ORION_API_KEY, action?.activate)
      }
      if (action && !valid(action, cfg)) return { invalid: true }
      const key = cfg.device + ':whole'
      const saved = (await store.get(key)) ?? {}
      if (!tick && saved.at && Date.now() - saved.at < 90000)
        return saved.result
      const path = '/' + encodeURIComponent(cfg.device)
      const call = (suffix = '', body) =>
        orion(this.env.ORION_API_KEY, path + suffix, body)
      let failure
      const data = await call().catch((e) => {
        failure = /^Orion HTTP [0-9]+$/.test(e.message)
          ? e.message
          : 'Orion unreachable'
        return null
      })
      const now = Date.now()
      const { result, changes, event } = wholeBed(saved, data, cfg, now, action)
      result.lastScheduledCheck =
        tick && !action ? now : (saved.lastScheduledCheck ?? null)
      if (failure) result.error = failure
      else if (!data?.status?.online) result.error = 'Bed offline'
      else if (result.zones.zone_a.unavailable)
        result.error = 'Waiting for fresh sensor readings'
      if (!tick) {
        // Preserve clock samples on startup without advancing automation from a page view.
        const original = (await store.get(key)) ?? {}
        await store.put(key, { ...original, clocks: saved.clocks ?? {} })
        for (const id of sides)
          if (!result.zones[id].unavailable)
            result.zones[id].on = data.zones.find((z) => z.id === id).on
      }
      if (tick) {
        saved.lastScheduledCheck = result.lastScheduledCheck
        saved.at = 0
        await store.put(key, saved)
        if (changes.length) {
          try {
            const response = await call('/zones', { zones: changes })
            for (const change of changes) {
              const actual = response.zones?.find((z) => z.id === change.id)
              if (
                !actual ||
                (change.on != null && actual.on !== change.on) ||
                (change.temp != null &&
                  !(Math.abs(actual.temp - change.temp) < 0.1))
              )
                result.zones[change.id].unavailable = true
              else if (change.on != null)
                Object.assign(event, observe(saved, [actual]))
            }
          } catch {
            for (const { id } of changes) result.zones[id].unavailable = true
          }
        }
        await store.put(key, { ...saved, at: now, result })
        if (Object.keys(event).length) return { ...result, event }
      }
      return result
    })
  }
}
