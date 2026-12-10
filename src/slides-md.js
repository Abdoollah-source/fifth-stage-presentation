import initialSlidesMd from '../slides.md?raw'

const STYLE_KEY_MAP = new Set([
  'title-color',
  'body-color',
  'subtitle-color',
  'title-size',
  'body-size',
  'subtitle-size',
  'font',
  'title-font',
  'body-font',
  'subtitle-font',
  'align',
  'layout',
  'padding',
  'accent-color',
  'batch-size',
])

const updateListeners = new Set()
let latestSlidesMd = initialSlidesMd

if (import.meta.hot) {
  import.meta.hot.accept('../slides.md?raw', (mod) => {
    const nextMd = typeof mod?.default === 'string' ? mod.default : ''
    if (!nextMd) return
    latestSlidesMd = nextMd
    for (const listener of updateListeners) {
      try {
        listener(nextMd)
      } catch (err) {
        console.error('Failed to apply slides.md update:', err)
      }
    }
  })
}

export function getSlidesMarkdown() {
  return latestSlidesMd
}

export function onSlidesMarkdownUpdate(listener) {
  if (typeof listener !== 'function') return () => {}
  updateListeners.add(listener)
  return () => updateListeners.delete(listener)
}

export function parseSlidesMarkdown(rawText) {
  const cleaned = String(rawText || '').replace(/<!--[\s\S]*?-->/g, '')
  const rawBlocks = cleaned.split(/^\s*---\s*$/m)
  const slides = []

  for (const rawBlock of rawBlocks) {
    const lines = rawBlock.split(/\r?\n/)
    const meta = {}
    const titleParts = []
    const subtitleParts = []
    const bodyLines = []
    let seenContent = false

    for (const rawLine of lines) {
      const trimmed = rawLine.trim()
      if (!seenContent && !trimmed) continue

      if (!seenContent) {
        const metaMatch = /^([a-z-]+)\s*:\s*(.+)$/i.exec(trimmed)
        if (metaMatch && STYLE_KEY_MAP.has(metaMatch[1].toLowerCase())) {
          meta[metaMatch[1].toLowerCase()] = metaMatch[2].trim()
          continue
        }
      }

      if (/^#\s+/.test(trimmed)) {
        seenContent = true
        titleParts.push(trimmed.replace(/^#\s+/, '').trim())
        continue
      }

      if (/^##\s+/.test(trimmed)) {
        seenContent = true
        subtitleParts.push(trimmed.replace(/^##\s+/, '').trim())
        continue
      }

      if (trimmed || seenContent) {
        seenContent = true
        if (/^[-*]\s+/.test(trimmed)) {
          bodyLines.push(`• ${trimmed.replace(/^[-*]\s+/, '')}`)
        } else {
          bodyLines.push(rawLine.replace(/\s+$/, ''))
        }
      }
    }

    while (bodyLines.length > 0 && !bodyLines[0].trim()) bodyLines.shift()
    while (bodyLines.length > 0 && !bodyLines[bodyLines.length - 1].trim()) bodyLines.pop()

    if (titleParts.length === 0 && subtitleParts.length === 0 && bodyLines.length === 0) {
      continue
    }

    slides.push({
      title: titleParts.join('\n'),
      subtitle: subtitleParts.join('\n'),
      body: bodyLines.join('\n'),
      meta,
    })
  }

  return slides
}

const EXTRA_SLIDE_TEMPLATES = [
  { n: 21, x: 12.713, z: -14.12, lift: 3.2, w: 5.5, h: 3.09375, rotY: -42 },
  { n: 22, x: 18.436, z: -4.597, lift: 3.35, w: 5.5, h: 3.09375, rotY: -76 },
  { n: 23, x: 17.854, z: 6.498, lift: 3.1, w: 5.5, h: 3.09375, rotY: -110 },
  { n: 24, x: 11.168, z: 15.371, lift: 3.3, w: 5.5, h: 3.09375, rotY: -144 },
  { n: 25, x: -1.927, z: 10.931, lift: 3.25, w: 5, h: 2.8125, rotY: 170 },
  { n: 26, x: -10.431, z: 3.796, lift: 3.65, w: 5, h: 2.8125, rotY: 110 },
  { n: 27, x: -8.503, z: -7.135, lift: 3.35, w: 5.5, h: 3.09375, rotY: 50 },
  { n: 28, x: 1.927, z: -10.931, lift: 3.35, w: 5.5, h: 3.09375, rotY: -10 },
  { n: 29, x: 10.431, z: -3.796, lift: 3.3, w: 5.5, h: 3.09375, rotY: -70 },
  { n: 30, x: 8.503, z: 7.135, lift: 3.25, w: 5.5, h: 3.09375, rotY: -130 },
]

function computeAutoSlidePlacement(slideNumber) {
  // Place newly added slides (21+) cleanly on an outer ring facing inward
  const extraIdx = Math.max(0, slideNumber - 21)
  const ring = Math.floor(extraIdx / 12)
  const angle = -Math.PI * 0.35 + (extraIdx % 12) * ((Math.PI * 2) / 12)
  const radius = 20.5 + ring * 4.5
  const x = Number((Math.cos(angle) * radius).toFixed(3))
  const z = Number((Math.sin(angle) * radius).toFixed(3))
  const rotY = Number(((Math.atan2(-x, -z) * 180) / Math.PI).toFixed(2))
  return {
    n: slideNumber,
    x,
    z,
    lift: 3.3,
    w: 5.5,
    h: 3.09375,
    rotY,
  }
}

function parsePositiveScale(raw, fallback = 1.0) {
  const num = Number(raw)
  return Number.isFinite(num) && num > 0 ? Math.min(2.5, Math.max(0.5, num)) : fallback
}

export function applyMarkdownSlides(targetSlides, mdText, baseTemplates = []) {
  const parsed = parseSlidesMarkdown(mdText)
  if (parsed.length === 0) return false

  const existingByNumber = new Map()
  for (const s of targetSlides) {
    if (s && Number.isInteger(s.n)) existingByNumber.set(s.n, s)
  }
  const templateByNumber = new Map()
  for (const s of EXTRA_SLIDE_TEMPLATES) {
    templateByNumber.set(s.n, s)
  }
  for (const s of baseTemplates) {
    if (s && Number.isInteger(s.n)) templateByNumber.set(s.n, s)
  }

  const nextSlides = parsed.map((item, idx) => {
    const n = idx + 1
    const base = existingByNumber.get(n) || templateByNumber.get(n) || computeAutoSlidePlacement(n)
    const slide = { ...base, n }

    delete slide.elements
    delete slide.legacyContent
    slide.title = item.title
    slide.subtitle = item.subtitle
    slide.body = item.body
    slide.bullets = []

    const m = item.meta || {}
    const baseStyle = slide.style && typeof slide.style === 'object' ? { ...slide.style } : {}
    const font = m.font || baseStyle.fontFamily || 'sans'
    const titleColor = m['title-color'] || baseStyle.titleColor || '#ffffff'
    const bodyColor = m['body-color'] || baseStyle.bodyColor || '#ffffff'
    const subtitleColor = m['subtitle-color'] || baseStyle.subtitleStyle?.color || bodyColor
    const prevTitleScale = baseStyle.titleStyle?.sizeScale ?? baseStyle.titleSizeScale ?? 1.0
    const prevBodyScale = baseStyle.bodyStyle?.sizeScale ?? baseStyle.bodySizeScale ?? 1.0
    const prevSubtitleScale = baseStyle.subtitleStyle?.sizeScale ?? 1.0
    const titleSize = m['title-size'] ? parsePositiveScale(m['title-size'], prevTitleScale) : prevTitleScale
    const bodySize = m['body-size'] ? parsePositiveScale(m['body-size'], prevBodyScale) : prevBodyScale
    const subtitleSize = m['subtitle-size'] ? parsePositiveScale(m['subtitle-size'], prevSubtitleScale) : prevSubtitleScale

    if (m.align && ['left', 'center', 'right'].includes(m.align.toLowerCase())) {
      baseStyle.align = m.align.toLowerCase()
    }
    if (m.layout && ['top', 'center', 'split', 'title-only'].includes(m.layout.toLowerCase())) {
      baseStyle.layout = m.layout.toLowerCase()
    }
    if (m.padding && ['compact', 'normal', 'spacious'].includes(m.padding.toLowerCase())) {
      baseStyle.padding = m.padding.toLowerCase()
    }
    if (m['accent-color']) {
      baseStyle.accentColor = m['accent-color']
    }
    if (m['batch-size']) {
      const bs = Number(m['batch-size'])
      if (Number.isInteger(bs) && bs >= 1 && bs <= 4) baseStyle.batchSize = bs
    }

    baseStyle.fontFamily = font
    baseStyle.titleColor = titleColor
    baseStyle.bodyColor = bodyColor
    baseStyle.titleSizeScale = titleSize
    baseStyle.bodySizeScale = bodySize

    const shadowCommon = {
      outlineWidth: 0,
      shadowEnabled: true,
      shadowColor: 'rgba(4, 8, 16, 0.52)',
      shadowBlur: 14,
      shadowOffsetY: 6,
      gradientEnabled: false,
    }

    baseStyle.titleStyle = {
      ...(baseStyle.titleStyle || {}),
      ...shadowCommon,
      fontFamily: m['title-font'] || baseStyle.titleStyle?.fontFamily || font,
      color: titleColor,
      sizeScale: titleSize,
    }
    baseStyle.subtitleStyle = {
      ...(baseStyle.subtitleStyle || {}),
      ...shadowCommon,
      fontFamily: m['subtitle-font'] || baseStyle.subtitleStyle?.fontFamily || font,
      color: subtitleColor,
      sizeScale: subtitleSize,
    }
    baseStyle.bodyStyle = {
      ...(baseStyle.bodyStyle || {}),
      ...shadowCommon,
      fontFamily: m['body-font'] || baseStyle.bodyStyle?.fontFamily || font,
      color: bodyColor,
      sizeScale: bodySize,
    }
    baseStyle.bulletsStyle = {
      ...(baseStyle.bulletsStyle || {}),
      ...shadowCommon,
      fontFamily: m['body-font'] || baseStyle.bulletsStyle?.fontFamily || font,
      color: bodyColor,
      sizeScale: bodySize,
    }

    slide.style = baseStyle
    return slide
  })

  targetSlides.splice(0, targetSlides.length, ...nextSlides)
  return true
}
