const $ = (q) => document.querySelector(q)
const form = $('form'),
  notice = $('#notice'),
  cards = $('#cards')
let token = localStorage.getItem('access') || '',
  busy = false,
  data
const sides = { zone_b: 'Left', zone_a: 'Right' }
function setup() {
  cards.replaceChildren()
  $('#account').hidden = false
  $('#stamp').textContent = ''
  notice.textContent = ''
  const panel = document.createElement('article')
  panel.innerHTML =
    '<small>FIRST-TIME SETUP</small><h2>Connect your bed</h2><p role="status"></p>'
  panel.querySelector('p').textContent = data.message
  const button = document.createElement('button')
  if (data.ticket) {
    const targets = document.createElement('header')
    targets.textContent =
      'Left ' + data.targets.zone_b + '°F · Right ' + data.targets.zone_a + '°F'
    const hint = document.createElement('p')
    hint.textContent =
      'Either sensor starts both sides. Shutoff follows 10 empty minutes. Review Orion schedules and alarms to avoid conflicts. Bedside leaves them unchanged.'
    panel.append(targets, hint)
    button.textContent = 'Enable automation'
    button.onclick = () => request({ activate: data.ticket })
  } else {
    button.textContent = 'Check again'
    button.onclick = () => request()
    $('#stamp').textContent = 'Checking again in 15 seconds'
    retry = setTimeout(() => {
      if (!document.hidden && data?.setup) request()
    }, 15000)
  }
  panel.append(button)
  cards.append(panel)
}
let retry
function draw() {
  if (data.setup) return setup()
  const focus = document.activeElement?.id
  cards.replaceChildren()
  notice.textContent = data.demo ? 'Demo · Simulated bed and temperatures' : ''
  const z0 = data.zones.zone_b
  const missing = Object.values(data.zones).some(
    (z) => z.unavailable || z.on !== z0.on,
  )
  const minutes = Math.ceil((z0.until - data.at) / 60000)
  const message = missing
    ? data.error || 'Check connection'
    : z0.paused
      ? 'Off for this session'
      : minutes > 0
        ? 'Off in ' + minutes + ' min'
        : z0.on
          ? 'Both sides on'
          : 'Auto start ready'
  const bar = document.createElement('header')
  bar.className = 'whole'
  bar.innerHTML =
    '<div><h2>' +
    (missing ? 'Bed unavailable' : z0.present ? 'Bed occupied' : 'Bed empty') +
    '</h2><span>' +
    message +
    '</span></div><button id="power" aria-label="Whole bed power" aria-pressed="' +
    !!z0.on +
    '">' +
    (missing ? '—' : z0.on ? '⏻ On' : '⏻ Off') +
    '</button>'
  cards.append(bar)
  $('#power').disabled = missing
  $('#power').onclick = () => request({ on: !z0.on })
  for (const [id, label] of Object.entries(sides)) {
    const z = data.zones[id],
      el = document.createElement('article')
    if (z.on && !missing) el.className = z.target > z.actual ? 'warm' : 'active'
    el.innerHTML =
      '<header><h2>' +
      label +
      ' side</h2><span>Now ' +
      (z.actual == null || missing ? '—' : z.actual + '°F') +
      '</span></header>' +
      '<section><button id="' +
      id +
      'less" aria-label="Lower ' +
      label +
      ' temperature">−</button><strong aria-label="Target ' +
      z.target +
      ' degrees Fahrenheit">' +
      z.target +
      '<sup>°F</sup></strong><button id="' +
      id +
      'more" aria-label="Raise ' +
      label +
      ' temperature">+</button></section>'
    cards.append(el)
    const [minus, plus] = el.querySelectorAll('button')
    minus.onclick = () => request({ id, target: z.target - 1 })
    plus.onclick = () => request({ id, target: z.target + 1 })
    minus.disabled = z.target <= data.min
    plus.disabled = z.target >= data.max
    if (missing) for (const b of [minus, plus]) b.disabled = true
    if (!data.demo) continue
    const toggle = $('[data-sit=' + id + ']')
    toggle.textContent =
      (data.samples[id] ? 'Leave ' : 'Enter ') + label.toLowerCase()
    toggle.onclick = () => request({ id, present: !data.samples[id] })
  }
  $('aside').hidden = !data.demo
  $('#account').hidden = !!data.demo
  $('#stamp').textContent =
    'Checked ' +
    new Date(data.at).toLocaleTimeString([], {
      hour: 'numeric',
      minute: '2-digit',
    }) +
    ' · ' +
    (data.demo ? 'From the foot of the bed' : 'Checks every minute')
  if (focus) document.getElementById(focus)?.focus({ preventScroll: true })
}
function lock() {
  token = ''
  localStorage.removeItem('access')
  cards.replaceChildren()
  data = null
  form.hidden = false
  $('#account').hidden = true
  $('#stamp').textContent = ''
}
async function request(action) {
  if (busy) return
  clearTimeout(retry)
  busy = true
  cards.inert = true
  const current = token
  try {
    const r = await fetch('/api', {
      method: action ? 'POST' : 'GET',
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(action),
      signal: AbortSignal.timeout(22000),
    })
    if (current !== token) return
    if (r.status === 401) {
      notice.textContent = token ? 'Access key not recognized.' : ''
      lock()
      return
    }
    if (r.status === 503) {
      lock()
      notice.textContent = (await r.json()).error
      return
    }
    if (!r.ok) throw Error()
    const next = await r.json()
    if (current !== token) return
    if (next.activated) {
      busy = false
      return await request()
    }
    data = next
    if (token && !data.demo) localStorage.setItem('access', token)
    form.hidden = true
    form.reset()
    draw()
  } catch {
    notice.textContent = 'No connection. Retrying automatically.'
    cards.replaceChildren()
    $('#stamp').textContent = ''
  } finally {
    busy = false
    cards.inert = false
  }
}
form.onsubmit = (e) => {
  e.preventDefault()
  token = $('input').value.trim()
  request()
}
$('#account button').onclick = lock
$('#skip').onclick = () => request({ skip: 1 })
setInterval(() => {
  if (form.hidden && !document.hidden && !data?.setup) request()
}, 30000)
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && form.hidden) request()
})
request()
