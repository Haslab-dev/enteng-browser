const MULTI_PART_TLDS = new Set([
  'co.id',
  'go.id',
  'ac.id',
  'or.id',
  'web.id',
  'sch.id',
  'my.id',
  'co.uk',
  'org.uk',
  'ac.uk',
  'com.au',
  'net.au',
  'co.jp',
  'ne.jp',
  'or.jp',
  'com.sg',
  'com.my',
  'co.kr',
  'com.br',
  'pages.dev',
  'workers.dev',
  'vercel.app',
  'netlify.app',
  'github.io'
])

export function registrableDomain (hostname: string): string {
  const clean = hostname.toLowerCase().replace(/\.$/, '')
  const parts = clean.split('.').filter(Boolean)
  if (parts.length <= 2) return clean
  const lastTwo = `${parts[parts.length - 2]}.${parts[parts.length - 1]}`
  if (MULTI_PART_TLDS.has(lastTwo) && parts.length >= 3) {
    return `${parts[parts.length - 3]}.${lastTwo}`
  }
  return lastTwo
}
