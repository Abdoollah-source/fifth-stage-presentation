export const SETTINGS_STORAGE_KEY = 'monolith-terrain-settings-v1'
export const SLIDE_BACKGROUND_REVISION = 'gynecology-frosted-glass-v5'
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
  bgColor: '#1F1C1A',
  bgColor2: '#171513',
  bgAngle: 180,
  bgFadeEnabled: false,
  bgAlphaEnabled: true,
  bgAlphaAngle: 180,
  bgAlphaMidpoint: 0.85,
  bgAlphaStartOpacity: 0.78,
  bgAlphaMidOpacity: 0.78,
  bgAlphaEndOpacity: 0.55,
  bgOverlayOpacity: 0,
  paperGrain: false,
  fontFamily: 'sans',
  titleColor: '#000000',
  bodyColor: '#000000',
  showDivider: true,
  contourLines: true,
  panelBorder: false,
}

export function applyPresentationBackgroundStyle(slides) {
  const accents = {
    laparoscopy: '#4FB3A9',
    hysteroscopy: '#E0875A',
    comparison: '#E2B04A',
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
    for (const [key, fontFamily] of [['titleStyle', 'cinzel'], ['subtitleStyle', 'serif'], ['bodyStyle', 'sans'], ['bulletsStyle', 'sans']]) {
      slide.style[key] = { ...(slide.style[key] || {}), fontFamily, color: '#000000', gradientEnabled: false }
    }
    for (const item of Array.isArray(slide.elements) ? slide.elements : []) {
      const fontFamily = item.type === 'title' ? 'cinzel' : item.type === 'subtitle' ? 'serif' : 'sans'
      item.style = { ...(item.style || {}), fontFamily, color: '#000000', gradientEnabled: false }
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
