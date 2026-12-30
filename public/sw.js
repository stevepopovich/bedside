self.addEventListener('push', (event) => {
  const { id, body } = event.data.json()
  event.waitUntil(
    self.registration.showNotification('Bedside', {
      body,
      tag: id,
      icon: '/moon.svg',
    }),
  )
})
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      })
      if (windows.length) return windows[0].focus()
      return self.clients.openWindow('/')
    })(),
  )
})
