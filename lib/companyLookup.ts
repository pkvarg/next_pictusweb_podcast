export interface CompanyMatch {
  name: string
  ico: string
  street: string
  postalCode: string
  city: string
}

export type CompanySearchResult =
  { status: 'ok'; companies: CompanyMatch[] } | { status: 'unavailable' }

interface Dated {
  validFrom?: string
  validTo?: string
}

interface RpoAddress extends Dated {
  street?: string
  regNumber?: number
  buildingNumber?: string
  postalCodes?: string[]
  municipality?: { value?: string }
  country?: { code?: string }
}

interface RpoEntity {
  identifiers?: (Dated & { value?: string })[]
  fullNames?: (Dated & { value?: string })[]
  addresses?: RpoAddress[]
}

const RPO_SEARCH_URL = 'https://api.statistics.sk/rpo/v1/search'
const RUZ_API_URL = 'https://www.registeruz.sk/cruz-public/api'
const REGISTER_TIMEOUT_MS = 8000
const RPO_BACKOFF_MS = 3 * 60 * 1000
const RPO_MIN_GAP_MS = 1000
const RPO_MAX_RETRY_WAIT_MS = 3000
const RPO_MAX_WAITING = 4
const CACHE_TTL_MS = 60 * 60 * 1000
const CACHE_MAX_ENTRIES = 500
const MAX_SUGGESTIONS = 8
const SLOVAKIA_CODE = '703'

export const MIN_NAME_QUERY_LENGTH = 3

const cache = new Map<string, { expires: number; value: unknown }>()
let rpoBlockedUntil = 0
let rpoLastCallAt = 0
let rpoWaiting = 0
let rpoQueue: Promise<unknown> = Promise.resolve()

export function resetCompanyLookupState() {
  cache.clear()
  rpoBlockedUntil = 0
  rpoLastCallAt = 0
  rpoWaiting = 0
  rpoQueue = Promise.resolve()
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

function inRpoQueue<T>(task: () => Promise<T>): Promise<T> {
  rpoWaiting += 1
  const run = rpoQueue.then(async () => {
    const wait = rpoLastCallAt + RPO_MIN_GAP_MS - Date.now()
    if (wait > 0) await sleep(wait)
    try {
      return await task()
    } finally {
      rpoLastCallAt = Date.now()
      rpoWaiting -= 1
    }
  })
  rpoQueue = run.catch(() => {})
  return run
}

async function fetchRpo(url: URL): Promise<Response> {
  const response = await fetch(url, { signal: AbortSignal.timeout(REGISTER_TIMEOUT_MS) })
  if (response.status !== 429) return response
  const retryAfterMs = Number(response.headers.get('retry-after') ?? 1) * 1000
  await sleep(Math.min(Math.max(retryAfterMs || 1000, 1000), RPO_MAX_RETRY_WAIT_MS))
  return fetch(url, { signal: AbortSignal.timeout(REGISTER_TIMEOUT_MS) })
}

function cached<T>(key: string): T | undefined {
  const hit = cache.get(key)
  if (!hit) return undefined
  if (hit.expires < Date.now()) {
    cache.delete(key)
    return undefined
  }
  return hit.value as T
}

function remember(key: string, value: unknown) {
  if (cache.size >= CACHE_MAX_ENTRIES) {
    const oldest = cache.keys().next().value
    if (oldest !== undefined) cache.delete(oldest)
  }
  cache.set(key, { expires: Date.now() + CACHE_TTL_MS, value })
}

function current<T extends Dated>(items: T[] | undefined): T | undefined {
  return (items ?? [])
    .filter((item) => !item.validTo)
    .sort((a, b) => (b.validFrom ?? '').localeCompare(a.validFrom ?? ''))[0]
}

export function normalizeIco(value: string): string | null {
  const digits = value.replace(/\s+/g, '')
  return /^\d{8}$/.test(digits) ? digits : null
}

function formatPostalCode(value: string | undefined): string {
  const digits = (value ?? '').replace(/\s+/g, '')
  return /^\d{5}$/.test(digits) ? `${digits.slice(0, 3)} ${digits.slice(3)}` : (value ?? '').trim()
}

function formatStreet(address: RpoAddress): string {
  const building = (address.buildingNumber ?? '').trim()
  const reg = address.regNumber && address.regNumber > 0 ? String(address.regNumber) : ''
  const number = building && reg && !building.includes('/') ? `${reg}/${building}` : building || reg
  const street = (address.street ?? address.municipality?.value ?? '').trim()
  return `${street} ${number}`.trim()
}

export function toCompanyMatch(entity: RpoEntity): CompanyMatch | null {
  const name = current(entity.fullNames)?.value?.trim()
  const ico = current(entity.identifiers)?.value?.trim()
  if (!name || !ico) return null
  const registered = current(entity.addresses)
  const abroad = registered?.country?.code != null && registered.country.code !== SLOVAKIA_CODE
  const address = abroad ? undefined : registered
  return {
    name,
    ico,
    street: address ? formatStreet(address) : '',
    postalCode: formatPostalCode(address?.postalCodes?.[0]),
    city: (address?.municipality?.value ?? '').trim(),
  }
}

function fold(value: string): string {
  return value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
}

function rank(query: string, name: string): number {
  if (name === query) return 0
  if (name.startsWith(query)) return 1
  if (name.split(/[^a-z0-9]+/).some((word) => word.startsWith(query))) return 2
  return 3
}

export function rankCompanies(query: string, companies: CompanyMatch[]): CompanyMatch[] {
  const folded = fold(query)
  return companies
    .map((company) => ({ company, name: fold(company.name) }))
    .map(({ company, name }) => ({ company, name, score: rank(folded, name) }))
    .sort(
      (a, b) => a.score - b.score || a.name.length - b.name.length || a.name.localeCompare(b.name),
    )
    .slice(0, MAX_SUGGESTIONS)
    .map(({ company }) => company)
}

export async function searchCompanies(query: string): Promise<CompanySearchResult> {
  const trimmed = query.trim()
  const ico = normalizeIco(trimmed)
  if (!ico && trimmed.length < MIN_NAME_QUERY_LENGTH) return { status: 'ok', companies: [] }

  const key = ico ? `ico:${ico}` : `name:${fold(trimmed)}`
  const hit = cached<CompanyMatch[]>(key)
  if (hit) return { status: 'ok', companies: hit }
  if (Date.now() < rpoBlockedUntil || rpoWaiting >= RPO_MAX_WAITING) {
    return { status: 'unavailable' }
  }

  const url = new URL(RPO_SEARCH_URL)
  if (ico) url.searchParams.set('identifier', ico)
  else {
    url.searchParams.set('fullName', trimmed)
    url.searchParams.set('onlyActive', 'true')
  }

  try {
    const response = await inRpoQueue(() => fetchRpo(url))
    if (!response.ok) {
      if (response.status !== 429) rpoBlockedUntil = Date.now() + RPO_BACKOFF_MS
      console.error(`[company-lookup] RPO answered ${response.status}`)
      return { status: 'unavailable' }
    }
    const body = (await response.json()) as { results?: RpoEntity[] }
    const matches = (body.results ?? [])
      .map(toCompanyMatch)
      .filter((match): match is CompanyMatch => match !== null)
    const companies = ico ? matches.slice(0, MAX_SUGGESTIONS) : rankCompanies(trimmed, matches)
    remember(key, companies)
    return { status: 'ok', companies }
  } catch (error) {
    console.error('[company-lookup] RPO request failed', error)
    return { status: 'unavailable' }
  }
}

export async function findDic(icoInput: string): Promise<string | null> {
  const ico = normalizeIco(icoInput)
  if (!ico) return null

  const key = `dic:${ico}`
  const hit = cached<string | null>(key)
  if (hit !== undefined) return hit

  try {
    const list = await fetch(`${RUZ_API_URL}/uctovne-jednotky?zmenene-od=2000-01-01&ico=${ico}`, {
      signal: AbortSignal.timeout(REGISTER_TIMEOUT_MS),
    })
    if (!list.ok) return null
    const { id: ids = [] } = (await list.json()) as { id?: number[] }

    let dic: string | null = null
    for (const id of ids.slice(0, 3)) {
      const detail = await fetch(`${RUZ_API_URL}/uctovna-jednotka?id=${id}`, {
        signal: AbortSignal.timeout(REGISTER_TIMEOUT_MS),
      })
      if (!detail.ok) continue
      const unit = (await detail.json()) as { ico?: string; dic?: string }
      if (unit.ico === ico && unit.dic) {
        dic = String(unit.dic).trim()
        break
      }
    }
    remember(key, dic)
    return dic
  } catch (error) {
    console.error('[company-lookup] RUZ request failed', error)
    return null
  }
}
