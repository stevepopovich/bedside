export function deploymentOrigin() {
  const value = process.env.BEDSIDE_URL
  if (!value) throw Error('Set BEDSIDE_URL to your own HTTPS Worker origin.')
  const url = new URL(value)
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  )
    throw Error('Expected a plain HTTPS origin.')
  return url.origin
}
