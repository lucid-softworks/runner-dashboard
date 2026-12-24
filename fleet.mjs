export function fleet(raw) {
  const hosts = JSON.parse(raw)
  if (!Array.isArray(hosts) || !hosts.length || hosts.length > 16)
    throw Error('Configure 1–16 hosts')
  if (new Set(hosts.map((h) => h.name)).size !== hosts.length)
    throw Error('Duplicate host name')
  return hosts.map(({ name, driver, ssh, pending = false }) => {
    if (
      typeof pending !== 'boolean' ||
      typeof name !== 'string' ||
      !name.trim() ||
      name.length > 60 ||
      !['fusion', 'tart'].includes(driver) ||
      typeof ssh !== 'string' ||
      !/^[a-z0-9][a-z0-9_.@-]*$/i.test(ssh)
    )
      throw Error('Invalid host configuration')
    return { name, driver, ssh, pending, state: null }
  })
}
export function response(hosts, path) {
  if (path !== '/status') return null
  return {
    hosts: hosts.map(({ name, driver, pending, state }) => ({
      name,
      driver,
      pending,
      ...state,
    })),
  }
}
