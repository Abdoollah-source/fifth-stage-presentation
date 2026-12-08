import { getImageBlob, restoreImageAsset, deleteImageAsset } from './asset-store.js'
import { renderSlideToCanvas, resolveElementStyle } from './slide-renderer.js'

export const SETTINGS_STORAGE_KEY = 'monolith-terrain-settings-v1'
export const RECOVERY_STORAGE_KEY = 'monolith-terrain-recovery-v1'
export const SLIDE_BACKGROUND_REVISION = 'neo-tactile-glass-v2'
export const SLIDE_CONTENT_REVISION = 'gynecology-content-slides-1-20-v1'

export function applyDefaultSlideContent(slides, defaults) {
  for (const source of defaults) {
    if (!source?.title && !source?.body) continue
    const target = slides.find((slide) => slide.n === source.n)
    if (!target) continue
    target.title = source.title || ''
    target.body = source.body || ''
    if (Array.isArray(target.elements)) {
      target.legacyContent = {
        ...(target.legacyContent || {}),
        title: target.title,
        subtitle: '',
        body: target.body,
        bullets: [],
      }
    }
  }
}

const PRESENTATION_BACKGROUND_STYLE = {
  bgType: 'linear',
  bgColor: '#263445',
  bgColor2: '#0c111a',
  bgAngle: 134,
  bgFadeEnabled: false,
  bgAlphaEnabled: true,
  bgAlphaAngle: 134,
  bgAlphaMidpoint: 0.58,
  bgAlphaStartOpacity: 0.68,
  bgAlphaMidOpacity: 0.74,
  bgAlphaEndOpacity: 0.88,
  bgOverlayOpacity: 0,
  paperGrain: true,
  fontFamily: 'sans',
  titleColor: '#ffffff',
  bodyColor: '#ffffff',
  accentColor: '#63efff',
  showDivider: true,
  contourLines: false,
  panelBorder: false,
}

export function applyPresentationBackgroundStyle(slides) {
  const accents = {
    laparoscopy: '#63efff',
    hysteroscopy: '#7ae8ff',
    comparison: '#9ef2ff',
  }
  let activeAccent = accents.laparoscopy
  for (const slide of slides) {
    if (!slide.style || typeof slide.style !== 'object') slide.style = {}
    const bullets = Array.isArray(slide.bullets) ? slide.bullets : slide.bullets ? [slide.bullets] : []
    const parts = [slide.title, slide.subtitle, slide.body, ...bullets]
    if (slide.legacyContent) {
      const legacyBullets = Array.isArray(slide.legacyContent.bullets)
        ? slide.legacyContent.bullets
        : slide.legacyContent.bullets ? [slide.legacyContent.bullets] : []
      parts.push(slide.legacyContent.title, slide.legacyContent.subtitle, slide.legacyContent.body, ...legacyBullets)
    }
    for (const item of Array.isArray(slide.elements) ? slide.elements : []) {
      const itemParts = Array.isArray(item.items) ? item.items : item.items ? [item.items] : []
      parts.push(item.text, ...itemParts)
    }
    const text = parts.filter(Boolean).join(' ').toLowerCase()
    if (/\b(comparison|compare|versus|vs\.?|differences?)\b/.test(text)) activeAccent = accents.comparison
    else if (/\b(hysteroscop\w*|hystero\w*|uterine cavity|endometrial polyp)\b/.test(text)) activeAccent = accents.hysteroscopy
    else if (/\b(laparoscop\w*|laparo\w*|port placement|pneumoperitoneum)\b/.test(text)) activeAccent = accents.laparoscopy

    Object.assign(slide.style, PRESENTATION_BACKGROUND_STYLE, { accentColor: activeAccent })
    for (const [key, fontFamily] of [
      ['titleStyle', 'sans'],
      ['subtitleStyle', 'serif'],
      ['bodyStyle', 'sans'],
      ['bulletsStyle', 'sans'],
    ]) {
      slide.style[key] = {
        ...(slide.style[key] || {}),
        fontFamily,
        color: '#ffffff',
        outlineWidth: 0,
        shadowEnabled: true,
        shadowColor: 'rgba(4, 8, 16, 0.52)',
        shadowBlur: 14,
        shadowOffsetY: 6,
        gradientEnabled: false,
      }
    }
    for (const item of Array.isArray(slide.elements) ? slide.elements : []) {
      const fontFamily = item.type === 'title' ? 'sans' : item.type === 'subtitle' ? 'serif' : 'sans'
      item.style = {
        ...(item.style || {}),
        fontFamily,
        color: '#ffffff',
        outlineWidth: 0,
        shadowEnabled: true,
        shadowColor: 'rgba(4, 8, 16, 0.52)',
        shadowBlur: 14,
        shadowOffsetY: 6,
        gradientEnabled: false,
      }
    }
  }
}

export function loadStoredSettings() {
  try {
    const saved = localStorage.getItem(SETTINGS_STORAGE_KEY)
    if (!saved) return null
    const parsed = JSON.parse(saved)
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch {
    return null
  }
}

export function isValidSlide(slide) {
  return Boolean(
    slide
    && typeof slide === 'object'
    && Number.isInteger(slide.n)
    && Number.isFinite(slide.x)
    && Number.isFinite(slide.z)
    && Number.isFinite(slide.w)
    && Number.isFinite(slide.h),
  )
}

export function restoreSlidesInto(targetSlides, saved) {
  if (!Array.isArray(saved)) return false
  if (!saved.every(isValidSlide)) return false
  targetSlides.splice(0, targetSlides.length, ...saved.map(cloneSlideData))
  return true
}

export function normalizeSlidesToSixteenByNine(slides) {
  for (const slide of slides) {
    slide.h = Number((slide.w * 9 / 16).toFixed(6))
  }
}

export function renumberSlides(slides) {
  for (let i = 0; i < slides.length; i++) {
    slides[i].n = i + 1
  }
}

export function cloneSlideData(slide) {
  if (!slide || typeof slide !== 'object') return slide
  const copy = { ...slide }
  if (Array.isArray(slide.bullets)) {
    copy.bullets = slide.bullets.slice()
  }
  if (Array.isArray(slide.elements)) {
    copy.elements = slide.elements.map((element) => ({
      ...element,
      items: Array.isArray(element.items) ? element.items.slice() : element.items,
      style: element.style && typeof element.style === 'object' ? { ...element.style } : element.style,
    }))
  }
  if (slide.legacyContent && typeof slide.legacyContent === 'object') {
    copy.legacyContent = { ...slide.legacyContent }
    if (Array.isArray(slide.legacyContent.bullets)) {
      copy.legacyContent.bullets = slide.legacyContent.bullets.slice()
    }
  }
  if (slide.style && typeof slide.style === 'object') {
    copy.style = { ...slide.style }
    for (const key of ['titleStyle', 'subtitleStyle', 'bodyStyle', 'bulletsStyle']) {
      if (slide.style[key] && typeof slide.style[key] === 'object') {
        copy.style[key] = { ...slide.style[key] }
      }
    }
  }
  return copy
}

export function saveSlidesToStorage(slides, extraSettings = {}) {
  try {
    const existing = loadStoredSettings() || {}
    const payload = {
      ...existing,
      ...extraSettings,
      slides,
      slidesAspect16x9: true,
    }
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(payload))
    return { ok: true }
  } catch (error) {
    return { ok: false, error }
  }
}

export function hasSlideCustomAppearance(entry) {
  if (!entry || typeof entry !== 'object') return false
  if (entry.title || entry.subtitle || entry.body) return true
  if (Array.isArray(entry.bullets) && entry.bullets.some((b) => String(b).trim().length > 0)) {
    return true
  }
  if (Array.isArray(entry.elements) && entry.elements.length > 0) return true
  if (entry.style && typeof entry.style === 'object') {
    return Object.keys(entry.style).length > 0
  }
  return false
}

export function createNewSlideEntry(slides, referenceIndex = -1) {
  const ref =
    referenceIndex >= 0 && referenceIndex < slides.length
      ? slides[referenceIndex]
      : slides.length > 0
        ? slides[slides.length - 1]
        : null

  const w = ref && Number.isFinite(ref.w) ? ref.w : 5.5
  const h = Number((w * 9 / 16).toFixed(6))
  const lift = ref && Number.isFinite(ref.lift) ? ref.lift : 3.25
  const rotY = ref && Number.isFinite(ref.rotY) ? ref.rotY : 0
  const yawRad = (rotY * Math.PI) / 180
  const offset = 1.6
  const baseX = ref && Number.isFinite(ref.x) ? ref.x : 0
  const baseZ = ref && Number.isFinite(ref.z) ? ref.z : 0

  const entry = {
    n: slides.length + 1,
    x: Number((baseX + Math.cos(yawRad) * offset).toFixed(3)),
    z: Number((baseZ - Math.sin(yawRad) * offset).toFixed(3)),
    lift,
    w,
    h,
    rotX: ref && Number.isFinite(ref.rotX) ? ref.rotX : 0,
    rotY,
    rotZ: ref && Number.isFinite(ref.rotZ) ? ref.rotZ : 0,
    yAbsolute: Boolean(ref?.yAbsolute),
  }
  if (entry.yAbsolute && ref && Number.isFinite(ref.y)) {
    entry.y = ref.y
  }
  return entry
}

export function saveRecoverySnapshot(slides) {
  try {
    const payload = {
      savedAt: Date.now(),
      slides: Array.isArray(slides) ? slides.map(cloneSlideData) : [],
    }
    localStorage.setItem(RECOVERY_STORAGE_KEY, JSON.stringify(payload))
    return { ok: true }
  } catch (error) {
    return { ok: false, error }
  }
}

export function loadRecoverySnapshot() {
  try {
    const raw = localStorage.getItem(RECOVERY_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!parsed || !Array.isArray(parsed.slides) || !parsed.slides.every(isValidSlide)) return null
    return {
      savedAt: Number(parsed.savedAt) || 0,
      slides: parsed.slides.map(cloneSlideData),
    }
  } catch {
    return null
  }
}

let sharedMeasureCanvas = null
function getMeasureCanvas(providedCanvas) {
  if (providedCanvas) return providedCanvas
  if (sharedMeasureCanvas) return sharedMeasureCanvas
  if (typeof document === 'undefined') return null
  sharedMeasureCanvas = document.createElement('canvas')
  return sharedMeasureCanvas
}

export function migrateSlideToElements(slide, measureCanvas = null) {
  if (!slide || typeof slide !== 'object') return slide
  if (slide.schemaVersion >= 2 && Array.isArray(slide.elements) && !slide.legacyContent) {
    return slide
  }

  const legacySource = slide.legacyContent && typeof slide.legacyContent === 'object'
    ? slide.legacyContent
    : slide
  const titleText = legacySource.title ? String(legacySource.title) : ''
  const subtitleText = legacySource.subtitle ? String(legacySource.subtitle) : ''
  const bodyText = legacySource.body ? String(legacySource.body) : ''
  const bulletsArr = Array.isArray(legacySource.bullets)
    ? legacySource.bullets.map((b) => String(b).trim()).filter(Boolean)
    : []

  const existingFreeform = Array.isArray(slide.elements)
    ? slide.elements
      .filter((item) => item && !item.legacy)
      .map((item) => ({
        ...item,
        style: item.style && typeof item.style === 'object' ? { ...item.style } : {},
      }))
    : []

  const canvas = getMeasureCanvas(measureCanvas)
  let regions = {}
  if (canvas && (titleText || subtitleText || bodyText || bulletsArr.length > 0)) {
    const cleanLegacyEntry = {
      ...slide,
      title: titleText,
      subtitle: subtitleText,
      body: bodyText,
      bullets: bulletsArr,
      elements: undefined,
      legacyContent: undefined,
    }
    const res = renderSlideToCanvas(canvas, cleanLegacyEntry, slide.w, slide.h, { longSideTarget: 1440 })
    regions = res?.regions || {}
  }

  const fallbackBoxes = {
    title: { x: 0.08, y: 0.10, w: 0.84, h: 0.14 },
    subtitle: { x: 0.08, y: 0.25, w: 0.84, h: 0.10 },
    body: { x: 0.08, y: 0.36, w: 0.84, h: 0.45 },
    bullets: { x: 0.08, y: 0.48, w: 0.84, h: 0.36 },
  }
  const defaultFontFactors = {
    title: 0.068,
    subtitle: 0.044,
    body: 0.040,
    bullets: 0.040,
  }

  const migrated = []
  const entries = [
    ['title', titleText],
    ['subtitle', subtitleText],
    ['body', bodyText],
    ['bullets', bulletsArr.map((b) => `• ${b}`).join('\n')],
  ]

  for (const [key, text] of entries) {
    if (!text) continue
    const box = regions[key] || fallbackBoxes[key]
    const resolved = resolveElementStyle(slide, key)
    const fontSize = Number((defaultFontFactors[key] * (resolved.sizeScale || 1)).toFixed(4))
    migrated.push({
      id: `el_${Date.now().toString(36)}_${slide.n || 0}_${migrated.length}`,
      type: 'text',
      x: Number(box.x.toFixed(4)),
      y: Number(box.y.toFixed(4)),
      w: Number(Math.max(0.08, box.w).toFixed(4)),
      h: Number(Math.max(0.08, box.h).toFixed(4)),
      text,
      style: {
        fontFamily: resolved.fontFamily,
        fontSize,
        color: resolved.color,
        align: resolved.align,
        bold: resolved.bold,
        italic: resolved.italic,
        underline: resolved.underline,
        lineHeight: key === 'title' ? 1.3 : key === 'subtitle' ? 1.4 : 1.45,
        opacity: key === 'subtitle' ? 0.88 : 1,
        outlineColor: resolved.outlineColor || '#ffffff',
        outlineWidth: Number.isFinite(resolved.outlineWidth) ? resolved.outlineWidth : 0.032,
        shadowEnabled: resolved.shadowEnabled,
        shadowColor: resolved.shadowColor,
        shadowBlur: resolved.shadowBlur,
      },
    })
  }

  slide.elements = [...migrated, ...existingFreeform]
  slide.schemaVersion = 2
  delete slide.title
  delete slide.subtitle
  delete slide.body
  delete slide.bullets
  delete slide.legacyContent
  if (slide.style && typeof slide.style === 'object') {
    delete slide.style.titleStyle
    delete slide.style.subtitleStyle
    delete slide.style.bodyStyle
    delete slide.style.bulletsStyle
  }
  return slide
}

export function migrateSlidesToV2(slides, measureCanvas = null) {
  if (!Array.isArray(slides)) return false
  let changed = false
  for (const slide of slides) {
    const needsMigration = !(slide?.schemaVersion >= 2 && Array.isArray(slide?.elements) && !slide?.legacyContent)
    if (needsMigration) {
      migrateSlideToElements(slide, measureCanvas)
      changed = true
    }
  }
  return changed
}

const TEXT_STYLE_COPY_KEYS = [
  'fontFamily',
  'fontSize',
  'sizeScale',
  'lineHeight',
  'color',
  'align',
  'bold',
  'italic',
  'underline',
  'outlineColor',
  'outlineWidth',
  'shadowEnabled',
  'shadowColor',
  'shadowBlur',
  'opacity',
]

export function applyStyleToAllSlides(slides, sourceSlide, scope = 'all', sourceTextStyle = null) {
  if (!Array.isArray(slides) || !sourceSlide) return

  const copyBg = scope === 'background' || scope === 'all'
  const copyText = scope === 'text' || scope === 'all'

  let bgTemplate = null
  if (copyBg) {
    bgTemplate = sourceSlide.style && typeof sourceSlide.style === 'object'
      ? { ...sourceSlide.style }
      : {}
    delete bgTemplate.titleStyle
    delete bgTemplate.subtitleStyle
    delete bgTemplate.bodyStyle
    delete bgTemplate.bulletsStyle
  }

  let textTemplate = sourceTextStyle && typeof sourceTextStyle === 'object' ? sourceTextStyle : null
  if (copyText && !textTemplate && Array.isArray(sourceSlide.elements)) {
    const firstText = sourceSlide.elements.find((el) => el && (el.type === 'text' || el.type === 'title' || el.type === 'body'))
    textTemplate = firstText?.style || null
  }

  for (const slide of slides) {
    if (!slide || typeof slide !== 'object') continue
    if (copyBg && slide !== sourceSlide) {
      if (Object.keys(bgTemplate).length === 0) delete slide.style
      else slide.style = { ...bgTemplate }
    }
    if (copyText && textTemplate && Array.isArray(slide.elements)) {
      for (const el of slide.elements) {
        if (!el || (el.type !== 'text' && el.type !== 'title' && el.type !== 'subtitle' && el.type !== 'body' && el.type !== 'bullets')) {
          continue
        }
        if (!el.style || typeof el.style !== 'object') el.style = {}
        for (const k of TEXT_STYLE_COPY_KEYS) {
          if (textTemplate[k] !== undefined) el.style[k] = textTemplate[k]
        }
      }
    }
  }
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(reader.error || new Error('Failed to encode image'))
    reader.readAsDataURL(blob)
  })
}

function dataUrlToBlob(dataUrl) {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:')) {
    throw new Error('Invalid image data URL')
  }
  const commaIdx = dataUrl.indexOf(',')
  if (commaIdx === -1) throw new Error('Malformed data URL')
  const meta = dataUrl.slice(5, commaIdx)
  const base64 = dataUrl.slice(commaIdx + 1)
  const mime = meta.split(';')[0] || 'image/png'
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return new Blob([bytes], { type: mime })
}

export async function exportDeckBundle(slides) {
  const cloned = Array.isArray(slides) ? slides.map(cloneSlideData) : []
  const assetIds = new Set()
  for (const slide of cloned) {
    if (slide?.style?.bgImageId) assetIds.add(slide.style.bgImageId)
    if (Array.isArray(slide?.elements)) {
      for (const el of slide.elements) {
        if (el?.assetId) assetIds.add(el.assetId)
      }
    }
  }

  const assets = {}
  const missingAssetIds = []
  for (const id of assetIds) {
    try {
      const blob = await getImageBlob(id)
      if (!blob) {
        missingAssetIds.push(id)
        continue
      }
      assets[id] = await blobToDataUrl(blob)
    } catch {
      missingAssetIds.push(id)
    }
  }

  return {
    ok: missingAssetIds.length === 0,
    missingAssetIds,
    bundle: {
      format: 'monolith-deck-v1',
      exportedAt: new Date().toISOString(),
      slides: cloned,
      assets,
    },
  }
}

export async function importDeckBundle(bundle) {
  const rawSlides = Array.isArray(bundle) ? bundle : bundle?.slides
  if (!Array.isArray(rawSlides) || rawSlides.length === 0 || !rawSlides.every(isValidSlide)) {
    return { ok: false, error: 'Invalid deck file: slides array is missing or malformed.', failedAssetIds: [] }
  }

  const assetsMap = bundle && !Array.isArray(bundle) && bundle.assets && typeof bundle.assets === 'object'
    ? bundle.assets
    : {}

  const referencedIds = new Set()
  for (const slide of rawSlides) {
    if (slide?.style?.bgImageId) referencedIds.add(slide.style.bgImageId)
    if (Array.isArray(slide?.elements)) {
      for (const el of slide.elements) {
        if (el?.assetId) referencedIds.add(el.assetId)
      }
    }
  }

  const missingRefs = []
  for (const id of referencedIds) {
    if (typeof assetsMap[id] !== 'string' || !assetsMap[id]) {
      missingRefs.push(id)
    }
  }
  if (missingRefs.length > 0) {
    return {
      ok: false,
      error: `Import aborted: deck references ${missingRefs.length} image(s) missing from embedded assets. Your previous deck is unchanged.`,
      failedAssetIds: missingRefs,
    }
  }

  const writtenIds = []
  const failedAssetIds = []
  const idMap = new Map()

  for (const [assetId, dataUrl] of Object.entries(assetsMap)) {
    try {
      const blob = dataUrlToBlob(dataUrl)
      // Always allocate a fresh ID so existing IndexedDB assets in the current deck are never overwritten before commit.
      const newId = await restoreImageAsset(null, blob)
      writtenIds.push(newId)
      idMap.set(assetId, newId)
    } catch {
      failedAssetIds.push(assetId)
    }
  }

  if (failedAssetIds.length > 0) {
    for (const id of writtenIds) {
      await deleteImageAsset(id)
    }
    return {
      ok: false,
      error: `Import aborted: failed to store ${failedAssetIds.length} embedded image(s). Your previous deck is unchanged.`,
      failedAssetIds,
    }
  }

  const slides = rawSlides.map(cloneSlideData)
  for (const slide of slides) {
    if (slide?.style?.bgImageId && idMap.has(slide.style.bgImageId)) {
      slide.style.bgImageId = idMap.get(slide.style.bgImageId)
    }
    if (Array.isArray(slide?.elements)) {
      for (const el of slide.elements) {
        if (el?.assetId && idMap.has(el.assetId)) {
          el.assetId = idMap.get(el.assetId)
        }
      }
    }
  }

  normalizeSlidesToSixteenByNine(slides)
  renumberSlides(slides)
  return { ok: true, slides }
}
