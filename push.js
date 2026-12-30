import { buildPushPayload } from '@block65/webcrypto-web-push'
import { sides } from './core.js'

async function credentials(store, subject) {
  let keys = await store.get('vapid')
  if (!keys) {
    const pair = await crypto.subtle.generateKey(
      { name: 'ECDSA', namedCurve: 'P-256' },
      true,
      ['sign', 'verify'],
    )
    const raw = await crypto.subtle.exportKey('raw', pair.publicKey)
    const { d } = await crypto.subtle.exportKey('jwk', pair.privateKey)
    keys = {
      subject,
      privateKey: d,
      publicKey: btoa(String.fromCharCode(...new Uint8Array(raw)))
        .replaceAll('+', '-')
        .replaceAll('/', '_')
        .replace(/=+$/, ''),
    }
    await store.put('vapid', keys)
  }
  return keys
}

function supported(endpoint) {
  if (typeof endpoint !== 'string' || endpoint.length > 2048) return false
  try {
    const url = new URL(endpoint)
    return (
      url.protocol === 'https:' &&
      !url.port &&
      !url.username &&
      !url.password &&
      /^(?:fcm\.googleapis\.com|(?:[a-z0-9-]+\.)*push\.apple\.com|(?:[a-z0-9-]+\.)*push\.services\.mozilla\.com|(?:[a-z0-9-]+\.)*notify\.windows\.com)$/.test(
        url.hostname,
      )
    )
  } catch {
    return false
  }
}
export function alertText(event) {
  const [left, right] = sides.map((id) => event[id])
  if (left === right) return 'Both sides turned ' + (left ? 'on' : 'off')
  return [left, right]
    .map((on, i) =>
      on == null
        ? ''
        : (i ? 'Right' : 'Left') + ' side turned ' + (on ? 'on' : 'off'),
    )
    .filter(Boolean)
    .join(' · ')
}
async function send(subscription, keys, message) {
  const payload = await buildPushPayload(
    { data: JSON.stringify(message), options: { ttl: 300 } },
    subscription,
    keys,
  )
  const res = await fetch(subscription.endpoint, {
    ...payload,
    redirect: 'manual',
    signal: AbortSignal.timeout(5000),
  })
  return res.status
}
export async function manage(store, action, origin) {
  if (action.op === 'key')
    return { publicKey: (await credentials(store, origin)).publicKey }
  const { endpoint, keys } = action.subscription ?? {}
  if (!supported(endpoint)) return { invalid: true }
  const phones = (await store.get('phones')) ?? []
  const other = phones.filter((p) => p.endpoint !== endpoint)
  if (action.op === 'remove') {
    await store.put('phones', other)
    return { ok: true }
  }
  if (action.op === 'status') return { enabled: other.length !== phones.length }
  if (
    action.op !== 'subscribe' ||
    other.length >= 12 ||
    !/^B[A-Za-z0-9_-]{86}$/.test(keys?.p256dh) ||
    !/^[-_a-zA-Z0-9]{22}$/.test(keys?.auth)
  )
    return { invalid: true }
  const sub = { endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } }
  try {
    const status = await send(sub, await credentials(store, origin), {
      body: 'Power alerts are enabled on this device.',
      id: crypto.randomUUID(),
    })
    if (status >= 200 && status < 300) {
      await store.put('phones', [...other, sub])
      return { ok: true }
    }
  } catch {}
  return { error: 'Push service did not accept the test. Try again.' }
}
export async function notify(store, event) {
  const phones = (await store.get('phones')) ?? []
  if (!phones.length) return
  const keys = await store.get('vapid')
  const message = { id: crypto.randomUUID(), body: alertText(event) }
  const expired = new Set()
  await Promise.allSettled(
    phones.map(async (sub) => {
      const status = await send(sub, keys, message)
      if (status === 404 || status === 410) expired.add(sub.endpoint)
    }),
  )
  if (expired.size)
    await store.put(
      'phones',
      phones.filter((p) => !expired.has(p.endpoint)),
    )
}
