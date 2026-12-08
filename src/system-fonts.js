const LOCAL_FONTS_CACHE_KEY = 'monolith-local-fonts-v1'

export const STARTER_FONTS = [
  'Cinzel',
  'Segoe UI',
  'Georgia',
  'Times New Roman',
  'Arial',
  'Calibri',
  'Cambria',
  'Trebuchet MS',
  'Verdana',
  'Rockwell',
  'Consolas',
  'SF Mono',
]

function mergeFontLists(...lists) {
  const seen = new Set()
  const out = []
  for (const list of lists) {
    if (!Array.isArray(list)) continue
    for (const raw of list) {
      const name = typeof raw === 'string' ? raw.trim() : ''
      if (!name) continue
      const key = name.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      out.push(name)
    }
  }
  return out
}

export function getCachedLocalFonts() {
  try {
    if (typeof localStorage === 'undefined') return STARTER_FONTS.slice()
    const raw = localStorage.getItem(LOCAL_FONTS_CACHE_KEY)
    if (!raw) return STARTER_FONTS.slice()
    const parsed = JSON.parse(raw)
    return mergeFontLists(STARTER_FONTS, parsed)
  } catch {
    return STARTER_FONTS.slice()
  }
}

export async function discoverLocalFonts() {
  const supported = typeof window !== 'undefined' && typeof window.queryLocalFonts === 'function'
  if (!supported) {
    return { fonts: getCachedLocalFonts(), granted: false, supported: false }
  }
  try {
    const entries = await window.queryLocalFonts()
    const families = Array.from(new Set(
      entries
        .map((font) => (font && typeof font.family === 'string' ? font.family.trim() : ''))
        .filter(Boolean),
    )).sort((a, b) => a.localeCompare(b))

    if (families.length === 0) {
      return { fonts: getCachedLocalFonts(), granted: false, supported: true }
    }

    try {
      localStorage.setItem(LOCAL_FONTS_CACHE_KEY, JSON.stringify(families))
    } catch {
      // Ignore cache write errors
    }

    return {
      fonts: mergeFontLists(STARTER_FONTS, families),
      granted: true,
      supported: true,
    }
  } catch {
    return { fonts: getCachedLocalFonts(), granted: false, supported: true }
  }
}
