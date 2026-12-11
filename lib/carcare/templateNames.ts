import sk from '@/messages/sk.json'
import en from '@/messages/en.json'
import de from '@/messages/de.json'
import hu from '@/messages/hu.json'

// The names a template is shown (and saved) under, in every language of the app.
const LABELS_BY_LOCALE: Record<string, string>[] = [sk, en, de, hu].map((m) => m.CarCare.tpl)

const normalize = (text: string) => text.trim().toLowerCase().replace(/\s+/g, ' ')

// "STK – technická kontrola" → "STK": the short code people use when they name an event
// themselves ("STK/EK", "PZP Allianz").
function codeOf(label: string): string | null {
  const [head, rest] = label.split(' – ')
  return rest && /^\p{Lu}{2,4}$/u.test(head) ? head : null
}

// Does an event with this name already cover the template? Events added before templates
// were linked, or typed in by hand, carry no template id, so the name is all there is:
// it matches when it equals the template's name in any language, or contains its short
// code as a whole word.
export function eventCoversTemplate(eventName: string, templateKey: string): boolean {
  const name = normalize(eventName)
  const words = new Set(
    eventName
      .toUpperCase()
      .split(/[^\p{L}]+/u)
      .filter(Boolean),
  )
  return LABELS_BY_LOCALE.some((labels) => {
    const label = labels[templateKey]
    if (!label) return false
    if (normalize(label) === name) return true
    const code = codeOf(label)
    return code != null && words.has(code)
  })
}
