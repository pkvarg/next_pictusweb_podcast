import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import path from 'path'

const LOCALES = ['sk', 'en', 'de', 'hu'] as const
type Messages = { [key: string]: string | Messages }

const load = (locale: string): Messages =>
  JSON.parse(readFileSync(path.resolve(__dirname, `../../messages/${locale}.json`), 'utf8'))

const flatten = (node: Messages, prefix = ''): Map<string, string> => {
  const out = new Map<string, string>()
  for (const [key, value] of Object.entries(node)) {
    if (typeof value === 'string') out.set(prefix + key, value)
    else for (const [k, v] of flatten(value, `${prefix}${key}.`)) out.set(k, v)
  }
  return out
}

// ICU arguments of a message. A brace at even depth opens an argument ({count} or
// {count, plural, …}); at odd depth it opens a plural/select branch, which is plain text.
const placeholders = (text: string) => {
  const names = new Set<string>()
  let depth = 0
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '{') {
      if (depth % 2 === 0) {
        const name = /^\s*([A-Za-z0-9_]+)/.exec(text.slice(i + 1))?.[1]
        if (name) names.add(name)
      }
      depth++
    } else if (text[i] === '}') depth--
  }
  return [...names].sort()
}

const messages = Object.fromEntries(LOCALES.map((l) => [l, flatten(load(l))]))
const reference = messages.sk

describe('translations', () => {
  it.each(LOCALES.filter((l) => l !== 'sk'))('%s has exactly the keys of sk', (locale) => {
    const keys = new Set(messages[locale].keys())
    const missing = [...reference.keys()].filter((k) => !keys.has(k))
    const extra = [...keys].filter((k) => !reference.has(k))

    expect({ missing, extra }).toEqual({ missing: [], extra: [] })
  })

  it.each(LOCALES.filter((l) => l !== 'sk'))(
    '%s uses the same placeholders as sk in every message',
    (locale) => {
      const mismatched = [...reference.entries()]
        .filter(([key]) => messages[locale].has(key))
        .filter(
          ([key, text]) =>
            placeholders(text).join() !== placeholders(messages[locale].get(key)!).join(),
        )
        .map(([key]) => key)

      expect(mismatched).toEqual([])
    },
  )
})
