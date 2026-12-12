import { getCachedImage, getAttachedImagesForSlide, loadImageAsset } from './asset-store.js'
import cinzelSemiBoldUrl from './fonts/Cinzel-SemiBold.ttf'

const suppliedSlideRenderModules = import.meta.glob('../resources/slide-renders/slide-*.png', {
  eager: true,
  import: 'default',
})
const suppliedSlideRenderUrls = new Map(
  Object.entries(suppliedSlideRenderModules)
    .map(([path, url]) => {
      const match = /slide-(\d+)\.png$/i.exec(path)
      return match ? [Number(match[1]), url] : null
    })
    .filter(Boolean),
)
const suppliedSlideRenderImages = new Map()

function drawSuppliedSlideRender(ctx, entry, cw, ch, onImageReady) {
  const slideNumber = Number(entry?.n)
  const url = suppliedSlideRenderUrls.get(slideNumber)
  if (!url || typeof Image === 'undefined') return false

  let record = suppliedSlideRenderImages.get(slideNumber)
  if (!record) {
    const image = new Image()
    record = { image, callbacks: new Set() }
    image.onload = () => {
      for (const callback of record.callbacks) callback()
      record.callbacks.clear()
    }
    image.onerror = () => record.callbacks.clear()
    suppliedSlideRenderImages.set(slideNumber, record)
    image.src = url
  }

  if (!record.image.complete || !record.image.naturalWidth) {
    if (onImageReady) record.callbacks.add(onImageReady)
    return false
  }

  ctx.clearRect(0, 0, cw, ch)
  ctx.drawImage(record.image, 0, 0, cw, ch)
  return true
}

let paperTextureTile = null
let cinzelLoaded = false
const pendingFontCallbacks = new Set()
let resolveSlideFontReady
export const slideFontReady = new Promise((resolve) => {
  resolveSlideFontReady = resolve
})

if (typeof FontFace !== 'undefined' && typeof document !== 'undefined' && document.fonts) {
  const face = new FontFace('Cinzel', `url(${cinzelSemiBoldUrl})`, { weight: '600', style: 'normal' })
  face.load().then((loaded) => {
    document.fonts.add(loaded)
    cinzelLoaded = true
    for (const cb of pendingFontCallbacks) cb()
    pendingFontCallbacks.clear()
    resolveSlideFontReady()
  }).catch(() => resolveSlideFontReady())
} else {
  resolveSlideFontReady()
}

export const SLIDE_DEFAULTS = {
  layout: 'top',
  padding: 'normal',
  fontFamily: 'sans',
  align: 'left',
  titleSizeScale: 1.0,
  bodySizeScale: 1.0,
  bgType: 'solid',
  bgColor: '#1F1C1A',
  bgColor2: '#171513',
  bgAngle: 135,
  bgFadeEnabled: false,
  bgFadeColor: '#ffffff',
  bgFadeAngle: 180,
  bgFadeStartOpacity: 0,
  bgFadeEndOpacity: 0.22,
  bgAlphaEnabled: false,
  bgAlphaAngle: 180,
  bgAlphaMidpoint: 0.85,
  bgAlphaStartOpacity: 1,
  bgAlphaMidOpacity: 1,
  bgAlphaEndOpacity: 1,
  bgImageId: '',
  bgImageFit: 'cover',
  bgImageOpacity: 1.0,
  bgOverlayColor: '#000000',
  bgOverlayOpacity: 0.0,
  titleColor: '#ffffff',
  bodyColor: '#ffffff',
  accentColor: '#4FB3A9',
  showDivider: true,
  paperGrain: false,
  contourLines: false,
  panelBorder: false,
}

export const FONT_FAMILIES = {
  cinzel: '"Cinzel", Georgia, "Times New Roman", serif',
  mono: '"SF Mono", "Fira Code", ui-monospace, monospace',
  sans: '"Segoe UI", system-ui, -apple-system, sans-serif',
  serif: 'Georgia, "Times New Roman", serif',
  display: '"Trebuchet MS", "Segoe UI", system-ui, sans-serif',
  slab: '"Rockwell", "Courier New", Georgia, serif',
}

export const DEFAULT_TEXT_STYLE = {
  fontFamily: 'sans',
  fontSize: 0.04,
  color: '#ffffff',
  align: 'left',
  bold: false,
  italic: false,
  underline: false,
  lineHeight: 1.35,
  opacity: 1,
  outlineColor: '#ffffff',
  outlineWidth: 0.032,
  shadowEnabled: false,
  shadowColor: '#000000',
  shadowBlur: 12,
}

export const DEFAULT_SHAPE_STYLE = {
  fillColor: '#17191b',
  fillOpacity: 0.55,
  strokeColor: '#ffffff',
  strokeOpacity: 0.20,
  strokeWidth: 2,
  cornerRadius: 0.04,
  arrowEnd: 'none',
  opacity: 1,
}

export function resolveFontCss(fontFamily) {
  if (typeof fontFamily !== 'string' || !fontFamily.trim()) return FONT_FAMILIES.sans
  const trimmed = fontFamily.trim()
  if (FONT_FAMILIES[trimmed]) return FONT_FAMILIES[trimmed]
  const safe = trimmed.replace(/"/g, '\\"')
  return `"${safe}", "Segoe UI", system-ui, sans-serif`
}

export const PADDING_RATIOS = {
  compact: { x: 0.055, y: 0.07 },
  normal: { x: 0.08, y: 0.10 },
  spacious: { x: 0.12, y: 0.14 },
}

export function getPaperTextureTile() {
  if (paperTextureTile) return paperTextureTile
  paperTextureTile = document.createElement('canvas')
  paperTextureTile.width = 256
  paperTextureTile.height = 256
  const ctx = paperTextureTile.getContext('2d')
  const img = ctx.createImageData(256, 256)
  const data = img.data
  // Deterministic micro-etched frost grain
  let seed = 1337
  for (let i = 0; i < data.length; i += 4) {
    seed = (seed * 1664525 + 1013904223) >>> 0
    const v = (seed >>> 24) & 0xff
    data[i] = v
    data[i + 1] = v
    data[i + 2] = Math.min(255, v + 8)
    data[i + 3] = 14
  }
  ctx.putImageData(img, 0, 0)
  return paperTextureTile
}

export function resolveSlideStyle(entry) {
  const s = (entry && entry.style && typeof entry.style === 'object') ? entry.style : {}
  return {
    layout: ['top', 'center', 'split', 'title-only'].includes(s.layout) ? s.layout : SLIDE_DEFAULTS.layout,
    padding: ['compact', 'normal', 'spacious'].includes(s.padding) ? s.padding : SLIDE_DEFAULTS.padding,
    fontFamily: typeof s.fontFamily === 'string' && s.fontFamily.trim() ? s.fontFamily.trim() : SLIDE_DEFAULTS.fontFamily,
    align: ['left', 'center', 'right'].includes(s.align) ? s.align : SLIDE_DEFAULTS.align,
    titleSizeScale: Number.isFinite(s.titleSizeScale) ? Math.min(2.5, Math.max(0.5, s.titleSizeScale)) : SLIDE_DEFAULTS.titleSizeScale,
    bodySizeScale: Number.isFinite(s.bodySizeScale) ? Math.min(2.5, Math.max(0.5, s.bodySizeScale)) : SLIDE_DEFAULTS.bodySizeScale,
    bgType: ['solid', 'linear', 'radial'].includes(s.bgType) ? s.bgType : SLIDE_DEFAULTS.bgType,
    bgColor: typeof s.bgColor === 'string' && s.bgColor.trim() ? s.bgColor.trim() : SLIDE_DEFAULTS.bgColor,
    bgColor2: typeof s.bgColor2 === 'string' && s.bgColor2.trim() ? s.bgColor2.trim() : SLIDE_DEFAULTS.bgColor2,
    bgAngle: Number.isFinite(s.bgAngle) ? s.bgAngle : SLIDE_DEFAULTS.bgAngle,
    bgFadeEnabled: Boolean(s.bgFadeEnabled),
    bgFadeColor: typeof s.bgFadeColor === 'string' && s.bgFadeColor.trim() ? s.bgFadeColor.trim() : SLIDE_DEFAULTS.bgFadeColor,
    bgFadeAngle: Number.isFinite(s.bgFadeAngle) ? Math.max(0, Math.min(360, s.bgFadeAngle)) : SLIDE_DEFAULTS.bgFadeAngle,
    bgFadeStartOpacity: Number.isFinite(s.bgFadeStartOpacity) ? Math.max(0, Math.min(1, s.bgFadeStartOpacity)) : SLIDE_DEFAULTS.bgFadeStartOpacity,
    bgFadeEndOpacity: Number.isFinite(s.bgFadeEndOpacity) ? Math.max(0, Math.min(1, s.bgFadeEndOpacity)) : SLIDE_DEFAULTS.bgFadeEndOpacity,
    bgAlphaEnabled: Boolean(s.bgAlphaEnabled),
    bgAlphaAngle: Number.isFinite(s.bgAlphaAngle) ? Math.max(0, Math.min(360, s.bgAlphaAngle)) : SLIDE_DEFAULTS.bgAlphaAngle,
    bgAlphaMidpoint: Number.isFinite(s.bgAlphaMidpoint) ? Math.max(0.01, Math.min(0.99, s.bgAlphaMidpoint)) : SLIDE_DEFAULTS.bgAlphaMidpoint,
    bgAlphaStartOpacity: Number.isFinite(s.bgAlphaStartOpacity) ? Math.max(0, Math.min(1, s.bgAlphaStartOpacity)) : SLIDE_DEFAULTS.bgAlphaStartOpacity,
    bgAlphaMidOpacity: Number.isFinite(s.bgAlphaMidOpacity) ? Math.max(0, Math.min(1, s.bgAlphaMidOpacity)) : SLIDE_DEFAULTS.bgAlphaMidOpacity,
    bgAlphaEndOpacity: Number.isFinite(s.bgAlphaEndOpacity) ? Math.max(0, Math.min(1, s.bgAlphaEndOpacity)) : SLIDE_DEFAULTS.bgAlphaEndOpacity,
    bgImageId: typeof s.bgImageId === 'string' ? s.bgImageId : '',
    bgImageFit: ['cover', 'contain', 'stretch'].includes(s.bgImageFit) ? s.bgImageFit : SLIDE_DEFAULTS.bgImageFit,
    bgImageOpacity: Number.isFinite(s.bgImageOpacity) ? Math.min(1, Math.max(0, s.bgImageOpacity)) : SLIDE_DEFAULTS.bgImageOpacity,
    bgOverlayColor: typeof s.bgOverlayColor === 'string' && s.bgOverlayColor.trim() ? s.bgOverlayColor.trim() : SLIDE_DEFAULTS.bgOverlayColor,
    bgOverlayOpacity: Number.isFinite(s.bgOverlayOpacity) ? Math.min(0.85, Math.max(0, s.bgOverlayOpacity)) : SLIDE_DEFAULTS.bgOverlayOpacity,
    titleColor: typeof s.titleColor === 'string' && s.titleColor.trim() ? s.titleColor.trim() : SLIDE_DEFAULTS.titleColor,
    bodyColor: typeof s.bodyColor === 'string' && s.bodyColor.trim() ? s.bodyColor.trim() : SLIDE_DEFAULTS.bodyColor,
    accentColor: typeof s.accentColor === 'string' && s.accentColor.trim() ? s.accentColor.trim() : SLIDE_DEFAULTS.accentColor,
    showDivider: s.showDivider !== undefined ? Boolean(s.showDivider) : SLIDE_DEFAULTS.showDivider,
    paperGrain: s.paperGrain !== undefined ? Boolean(s.paperGrain) : SLIDE_DEFAULTS.paperGrain,
    contourLines: Boolean(s.contourLines),
    panelBorder: Boolean(s.panelBorder),
  }
}

export function resolveElementStyle(entry, elementKey) {
  const slideStyle = resolveSlideStyle(entry)
  const raw = entry?.style?.[`${elementKey}Style`]
  const el = raw && typeof raw === 'object' ? raw : {}
  const isTitle = elementKey === 'title'
  const defaultColor = isTitle ? slideStyle.titleColor : slideStyle.bodyColor
  const defaultScale = isTitle ? slideStyle.titleSizeScale : slideStyle.bodySizeScale

  return {
    fontFamily: typeof el.fontFamily === 'string' && el.fontFamily.trim() ? el.fontFamily.trim() : slideStyle.fontFamily,
    sizeScale: Number.isFinite(el.sizeScale) ? Math.min(2.5, Math.max(0.5, el.sizeScale)) : defaultScale,
    bold: el.bold !== undefined ? Boolean(el.bold) : isTitle,
    italic: Boolean(el.italic),
    underline: Boolean(el.underline),
    align: ['left', 'center', 'right'].includes(el.align) ? el.align : slideStyle.align,
    color: typeof el.color === 'string' && el.color.trim() ? el.color.trim() : defaultColor,
    outlineColor: typeof el.outlineColor === 'string' && el.outlineColor.trim() ? el.outlineColor.trim() : '#ffffff',
    outlineWidth: Number.isFinite(el.outlineWidth) ? Math.min(0.15, Math.max(0, el.outlineWidth)) : 0.032,
    opacity: Number.isFinite(el.opacity) ? Math.min(1, Math.max(0, el.opacity)) : 1,
    gradientEnabled: Boolean(el.gradientEnabled),
    gradientColor2: typeof el.gradientColor2 === 'string' && el.gradientColor2.trim() ? el.gradientColor2.trim() : slideStyle.accentColor,
    gradientAngle: Number.isFinite(el.gradientAngle) ? el.gradientAngle : 90,
    shadowEnabled: Boolean(el.shadowEnabled),
    shadowColor: typeof el.shadowColor === 'string' && el.shadowColor.trim() ? el.shadowColor.trim() : '#000000',
    shadowBlur: Number.isFinite(el.shadowBlur) ? Math.min(40, Math.max(0, el.shadowBlur)) : 12,
    shadowOffsetY: Number.isFinite(el.shadowOffsetY) ? el.shadowOffsetY : 4,
  }
}

function buildCanvasFont(elStyle, sizePx, defaultWeight = '500') {
  const italicPart = elStyle.italic ? 'italic ' : ''
  const weightPart = elStyle.bold ? 'bold ' : `${defaultWeight} `
  const stack = resolveFontCss(elStyle.fontFamily)
  return `${italicPart}${weightPart}${sizePx}px ${stack}`
}

function wrapText(ctx, text, maxWidth, font) {
  ctx.font = font
  const paragraphs = String(text).split(/\r?\n/)
  const lines = []
  for (const para of paragraphs) {
    const trimmed = para.trim()
    if (!trimmed) {
      lines.push('')
      continue
    }
    const words = trimmed.split(/\s+/)
    let cur = words[0] || ''
    for (let i = 1; i < words.length; i++) {
      const testLine = `${cur} ${words[i]}`
      if (ctx.measureText(testLine).width <= maxWidth) {
        cur = testLine
      } else {
        lines.push(cur)
        cur = words[i]
      }
    }
    if (cur) lines.push(cur)
  }
  return lines
}

function getAlignX(align, boxX, boxW) {
  if (align === 'center') return boxX + boxW / 2
  if (align === 'right') return boxX + boxW
  return boxX
}

function drawTopographicLines(ctx, cw, ch) {
  ctx.save()
  ctx.strokeStyle = 'rgba(244, 239, 230, 0.05)'
  ctx.lineWidth = Math.max(1, cw * 0.00055)
  const centerX = cw * 0.57
  const centerY = ch * 0.53
  for (let ring = 0; ring < 6; ring++) {
    const radiusX = cw * (0.10 + ring * 0.085)
    const radiusY = ch * (0.11 + ring * 0.13)
    ctx.beginPath()
    for (let point = 0; point <= 96; point++) {
      const angle = point / 96 * Math.PI * 2
      const wobble = 1 + 0.055 * Math.sin(angle * 3 + ring * 0.82) + 0.025 * Math.sin(angle * 7 - ring * 0.46)
      const x = centerX + Math.cos(angle) * radiusX * wobble
      const y = centerY + Math.sin(angle) * radiusY * wobble
      if (point === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    ctx.closePath()
    ctx.stroke()
  }
  ctx.restore()
}

function applyBackground(ctx, cw, ch, style, onImageReady, { preserveOpacity = false } = {}) {
  if (style.bgType === 'linear') {
    const rad = (style.bgAngle * Math.PI) / 180
    const cx = cw / 2
    const cy = ch / 2
    const halfLen = Math.hypot(cw, ch) / 2
    const dx = Math.sin(rad) * halfLen
    const dy = -Math.cos(rad) * halfLen
    const grad = ctx.createLinearGradient(cx - dx, cy - dy, cx + dx, cy + dy)
    grad.addColorStop(0, style.bgColor)
    grad.addColorStop(1, style.bgColor2)
    ctx.fillStyle = grad
  } else if (style.bgType === 'radial') {
    const grad = ctx.createRadialGradient(cw / 2, ch / 2, 0, cw / 2, ch / 2, Math.max(cw, ch) * 0.65)
    grad.addColorStop(0, style.bgColor)
    grad.addColorStop(1, style.bgColor2)
    ctx.fillStyle = grad
  } else {
    ctx.fillStyle = style.bgColor
  }
  ctx.fillRect(0, 0, cw, ch)

  if (style.bgImageId) {
    const img = getCachedImage(style.bgImageId)
    if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
      ctx.save()
      ctx.globalAlpha = style.bgImageOpacity
      if (style.bgImageFit === 'stretch') {
        ctx.drawImage(img, 0, 0, cw, ch)
      } else {
        const imgAspect = img.naturalWidth / img.naturalHeight
        const canvasAspect = cw / ch
        let drawW = cw
        let drawH = ch
        if (style.bgImageFit === 'contain') {
          if (imgAspect > canvasAspect) {
            drawH = cw / imgAspect
          } else {
            drawW = ch * imgAspect
          }
        } else {
          // cover
          if (imgAspect > canvasAspect) {
            drawW = ch * imgAspect
          } else {
            drawH = cw / imgAspect
          }
        }
        ctx.drawImage(img, (cw - drawW) / 2, (ch - drawH) / 2, drawW, drawH)
      }
      ctx.restore()
    } else if (onImageReady) {
      loadImageAsset(style.bgImageId, onImageReady)
    }
  }

  if (style.bgFadeEnabled) {
    const rad = (style.bgFadeAngle * Math.PI) / 180
    const cx = cw / 2
    const cy = ch / 2
    const halfLen = Math.hypot(cw, ch) / 2
    const dx = Math.sin(rad) * halfLen
    const dy = -Math.cos(rad) * halfLen
    const gradient = ctx.createLinearGradient(cx - dx, cy - dy, cx + dx, cy + dy)
    const match = /^#?([\da-f]{3}|[\da-f]{6})$/i.exec(style.bgFadeColor)
    const hex = match?.[1] || 'ffffff'
    const rgb = hex.length === 3
      ? hex.split('').map((value) => parseInt(value + value, 16))
      : [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)]
    const rgba = (opacity) => `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${opacity})`
    gradient.addColorStop(0, rgba(style.bgFadeStartOpacity))
    gradient.addColorStop(1, rgba(style.bgFadeEndOpacity))
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, cw, ch)
  }

  if (style.bgOverlayOpacity > 0) {
    ctx.save()
    ctx.globalAlpha = style.bgOverlayOpacity
    ctx.fillStyle = style.bgOverlayColor
    ctx.fillRect(0, 0, cw, ch)
    ctx.restore()
  }

  if (style.contourLines) drawTopographicLines(ctx, cw, ch)

  // Neo-tactile upper-left light scatter, diagonal ray beam, and bottom-right cyan caustic
  const ulCaustic = ctx.createRadialGradient(cw * 0.02, ch * 0.02, 0, cw * 0.02, ch * 0.02, Math.max(cw, ch) * 0.62)
  ulCaustic.addColorStop(0, 'rgba(232, 248, 255, 0.34)')
  ulCaustic.addColorStop(0.42, 'rgba(176, 224, 255, 0.14)')
  ulCaustic.addColorStop(1, 'rgba(176, 224, 255, 0)')
  ctx.fillStyle = ulCaustic
  ctx.fillRect(0, 0, cw, ch)

  const rayBeam = ctx.createLinearGradient(0, 0, cw * 0.85, ch * 0.95)
  rayBeam.addColorStop(0, 'rgba(235, 248, 255, 0.16)')
  rayBeam.addColorStop(0.32, 'rgba(210, 235, 255, 0.05)')
  rayBeam.addColorStop(0.55, 'rgba(20, 32, 48, 0)')
  rayBeam.addColorStop(1, 'rgba(6, 11, 20, 0.26)')
  ctx.fillStyle = rayBeam
  ctx.fillRect(0, 0, cw, ch)

  if (style.bgAlphaEnabled && !preserveOpacity) {
    const rad = (style.bgAlphaAngle * Math.PI) / 180
    const cx = cw / 2
    const cy = ch / 2
    const halfLen = Math.hypot(cw, ch) / 2
    const dx = Math.sin(rad) * halfLen
    const dy = -Math.cos(rad) * halfLen
    const gradient = ctx.createLinearGradient(cx - dx, cy - dy, cx + dx, cy + dy)
    gradient.addColorStop(0, `rgba(0, 0, 0, ${style.bgAlphaStartOpacity})`)
    gradient.addColorStop(style.bgAlphaMidpoint, `rgba(0, 0, 0, ${style.bgAlphaMidOpacity})`)
    gradient.addColorStop(1, `rgba(0, 0, 0, ${style.bgAlphaEndOpacity})`)
    ctx.save()
    ctx.globalCompositeOperation = 'destination-in'
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, cw, ch)
    ctx.restore()
  }

  // Subtle neutral glass edge thickness: soft white top-left, muted slate bottom-right
  const inset = Math.max(2, Math.round(Math.min(cw, ch) * 0.004))
  const radius = Math.min(cw, ch) * 0.025
  ctx.save()
  ctx.beginPath()
  ctx.roundRect(inset, inset, cw - inset * 2, ch - inset * 2, radius)
  const edgeGrad = ctx.createLinearGradient(0, 0, cw, ch)
  edgeGrad.addColorStop(0, 'rgba(245, 250, 255, 0.55)')
  edgeGrad.addColorStop(0.35, 'rgba(230, 240, 250, 0.18)')
  edgeGrad.addColorStop(1, 'rgba(220, 232, 245, 0.14)')
  ctx.strokeStyle = edgeGrad
  ctx.lineWidth = Math.max(2, Math.round(Math.min(cw, ch) * 0.0035))
  ctx.stroke()
  ctx.restore()
}

function parseHexWithAlpha(hex, opacity = 1) {
  const alpha = Math.max(0, Math.min(1, Number(opacity)))
  if (typeof hex !== 'string') return `rgba(23, 25, 27, ${alpha})`
  const match = /^#?([\da-f]{3}|[\da-f]{6})$/i.exec(hex.trim())
  if (!match) return hex
  const raw = match[1]
  const r = raw.length === 3 ? parseInt(raw[0] + raw[0], 16) : parseInt(raw.slice(0, 2), 16)
  const g = raw.length === 3 ? parseInt(raw[1] + raw[1], 16) : parseInt(raw.slice(2, 4), 16)
  const b = raw.length === 3 ? parseInt(raw[2] + raw[2], 16) : parseInt(raw.slice(4, 6), 16)
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

function drawArrowHead(ctx, fromX, fromY, toX, toY, size) {
  const angle = Math.atan2(toY - fromY, toX - fromX)
  const spread = Math.PI / 7
  ctx.beginPath()
  ctx.moveTo(toX, toY)
  ctx.lineTo(toX - size * Math.cos(angle - spread), toY - size * Math.sin(angle - spread))
  ctx.lineTo(toX - size * Math.cos(angle + spread), toY - size * Math.sin(angle + spread))
  ctx.closePath()
  ctx.fill()
}

function drawShapeElement(ctx, element, x, y, w, h, scaleFactor) {
  const st = { ...DEFAULT_SHAPE_STYLE, ...(element.style || {}) }
  const overallOpacity = Number.isFinite(st.opacity) ? Math.max(0, Math.min(1, st.opacity)) : 1
  if (overallOpacity <= 0) return

  const strokeWidthPx = Math.max(0, (Number(st.strokeWidth) || 0) * scaleFactor * (1152 / 1080))
  const strokeOpacity = Number.isFinite(st.strokeOpacity) ? Math.max(0, Math.min(1, st.strokeOpacity)) : 0.2
  const fillOpacity = Number.isFinite(st.fillOpacity) ? Math.max(0, Math.min(1, st.fillOpacity)) : 0.55

  ctx.save()
  ctx.globalAlpha = overallOpacity

  if (element.type === 'line') {
    const cw = ctx.canvas.width
    const ch = ctx.canvas.height
    const x1 = Number.isFinite(element.x1) ? element.x1 * cw : x
    const y1 = Number.isFinite(element.y1) ? element.y1 * ch : y
    const x2 = Number.isFinite(element.x2) ? element.x2 * cw : x + w
    const y2 = Number.isFinite(element.y2) ? element.y2 * ch : y + h
    const lineW = Math.max(1, strokeWidthPx || 2 * scaleFactor)
    const strokeStyle = parseHexWithAlpha(st.strokeColor, strokeOpacity)

    ctx.strokeStyle = strokeStyle
    ctx.fillStyle = strokeStyle
    ctx.lineWidth = lineW
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(x1, y1)
    ctx.lineTo(x2, y2)
    ctx.stroke()

    const arrowSize = Math.max(8 * scaleFactor, lineW * 3.2)
    if (st.arrowEnd === 'end' || st.arrowEnd === 'both') {
      drawArrowHead(ctx, x1, y1, x2, y2, arrowSize)
    }
    if (st.arrowEnd === 'both') {
      drawArrowHead(ctx, x2, y2, x1, y1, arrowSize)
    }
    ctx.restore()
    return
  }

  ctx.beginPath()
  if (element.type === 'circle') {
    ctx.ellipse(x + w / 2, y + h / 2, Math.max(1, w / 2), Math.max(1, h / 2), 0, 0, Math.PI * 2)
  } else if (element.type === 'triangle') {
    ctx.moveTo(x + w / 2, y)
    ctx.lineTo(x + w, y + h)
    ctx.lineTo(x, y + h)
    ctx.closePath()
  } else {
    const maxR = Math.min(w, h) * 0.5
    const radius = Math.max(0, Math.min(maxR, (Number(st.cornerRadius) || 0) * Math.min(w, h)))
    ctx.roundRect(x, y, w, h, radius)
  }

  if (fillOpacity > 0) {
    ctx.fillStyle = parseHexWithAlpha(st.fillColor, fillOpacity)
    ctx.fill()
  }
  if (strokeWidthPx > 0 && strokeOpacity > 0) {
    ctx.strokeStyle = parseHexWithAlpha(st.strokeColor, strokeOpacity)
    ctx.lineWidth = strokeWidthPx
    ctx.stroke()
  }

  ctx.restore()
}

function drawImageElement(ctx, element, x, y, w, h, scaleFactor, onImageReady) {
  const st = element.style || {}
  const opacity = Number.isFinite(st.opacity) ? Math.max(0, Math.min(1, st.opacity)) : 1
  const radius = Math.max(0, Math.min(Math.min(w, h) * 0.5, (Number(st.cornerRadius) || 0) * Math.min(w, h)))
  const strokeWidthPx = Math.max(0, (Number(st.strokeWidth) || 0) * scaleFactor * (1152 / 1080))
  const img = getCachedImage(element.assetId)

  ctx.save()
  ctx.globalAlpha = opacity

  if (img?.naturalWidth && img?.naturalHeight) {
    ctx.beginPath()
    ctx.roundRect(x, y, w, h, radius)
    ctx.clip()

    if (element.fit === 'stretch') {
      ctx.drawImage(img, x, y, w, h)
    } else if (element.fit === 'cover') {
      const fitScale = Math.max(w / img.naturalWidth, h / img.naturalHeight)
      const drawW = img.naturalWidth * fitScale
      const drawH = img.naturalHeight * fitScale
      ctx.drawImage(img, x + (w - drawW) / 2, y + (h - drawH) / 2, drawW, drawH)
    } else {
      const fitScale = Math.min(w / img.naturalWidth, h / img.naturalHeight)
      const drawW = img.naturalWidth * fitScale
      const drawH = img.naturalHeight * fitScale
      ctx.drawImage(img, x + (w - drawW) / 2, y + (h - drawH) / 2, drawW, drawH)
    }
  } else {
    if (element.assetId && onImageReady) {
      loadImageAsset(element.assetId, onImageReady)
    }
    ctx.beginPath()
    ctx.roundRect(x, y, w, h, radius)
    ctx.fillStyle = 'rgba(23, 25, 27, 0.35)'
    ctx.fill()
    ctx.setLineDash([8 * scaleFactor, 6 * scaleFactor])
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)'
    ctx.lineWidth = Math.max(1.5, 2 * scaleFactor)
    ctx.stroke()
    ctx.setLineDash([])
    const labelSize = Math.max(12, Math.round(Math.min(w, h) * 0.12))
    ctx.font = `500 ${labelSize}px "Segoe UI", system-ui, sans-serif`
    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(element.assetId ? 'Missing image' : 'Image', x + w / 2, y + h / 2)
  }

  ctx.restore()

  if (strokeWidthPx > 0) {
    ctx.save()
    ctx.globalAlpha = opacity
    ctx.beginPath()
    ctx.roundRect(x, y, w, h, radius)
    ctx.strokeStyle = st.strokeColor || 'rgba(255, 255, 255, 0.25)'
    ctx.lineWidth = strokeWidthPx
    ctx.stroke()
    ctx.restore()
  }
}

function drawFreeformElements(ctx, entry, cw, ch, scaleFactor, onImageReady, skipElement) {
  const regions = {}
  const style = resolveSlideStyle(entry)
  const contentBottom = style.bgAlphaEnabled ? ch * style.bgAlphaMidpoint : ch
  for (const element of entry.elements) {
    if (!element || typeof element.id !== 'string') continue
    let x = Math.max(0, Math.min(1, Number(element.x) || 0)) * cw
    let y = Math.max(0, Math.min(1, Number(element.y) || 0)) * ch
    let w = Math.max(0.01, Math.min(1, Number(element.w) || 0.4)) * cw
    let h = Math.max(0.01, Math.min(1, Number(element.h) || 0.12)) * ch

    if (element.type === 'line' && Number.isFinite(element.x1) && Number.isFinite(element.y1) && Number.isFinite(element.x2) && Number.isFinite(element.y2)) {
      const minX = Math.min(element.x1, element.x2)
      const minY = Math.min(element.y1, element.y2)
      const spanW = Math.max(0.01, Math.abs(element.x2 - element.x1))
      const spanH = Math.max(0.01, Math.abs(element.y2 - element.y1))
      x = minX * cw
      y = minY * ch
      w = spanW * cw
      h = spanH * ch
    }

    regions[element.id] = { x: x / cw, y: y / ch, w: w / cw, h: h / ch }
    if (element.legacy || skipElement === element.id) continue

    if (element.type === 'image') {
      drawImageElement(ctx, element, x, y, w, h, scaleFactor, onImageReady)
      continue
    }

    if (element.type === 'rect' || element.type === 'circle' || element.type === 'triangle' || element.type === 'line') {
      drawShapeElement(ctx, element, x, y, w, h, scaleFactor)
      continue
    }

    const textHeight = Math.min(h, Math.max(0, contentBottom - y))
    if (textHeight <= 0) continue

    const kind = element.type === 'title' || element.type === 'subtitle'
      ? element.type
      : element.type === 'bullets' ? 'bullets' : 'body'
    const resolved = resolveElementStyle(entry, kind)
    const elStyle = { ...resolved, ...(element.style || {}) }
    const defaultFactor = element.type === 'title' ? 0.068 : element.type === 'subtitle' ? 0.044 : 0.04
    const fontSize = Number.isFinite(elStyle.fontSize) && elStyle.fontSize > 0
      ? Math.max(10, ch * elStyle.fontSize)
      : Math.max(12, ch * defaultFactor * (Number(elStyle.sizeScale) || 1))
    const lineHeightMult = Number.isFinite(elStyle.lineHeight) && elStyle.lineHeight > 0 ? elStyle.lineHeight : 1.35
    const lineHeight = fontSize * lineHeightMult
    const text = element.type === 'bullets'
      ? (Array.isArray(element.items) ? element.items.map((item) => `• ${item}`).join('\n') : '')
      : String(element.text || '')
    const lines = wrapText(ctx, text, w, buildCanvasFont(elStyle, fontSize, element.type === 'title' ? 'bold' : '500'))
    ctx.save()
    ctx.globalAlpha = Number.isFinite(elStyle.opacity) ? Math.max(0, Math.min(1, elStyle.opacity)) : 1
    ctx.beginPath()
    ctx.rect(x, y, w, textHeight)
    ctx.clip()
    ctx.font = buildCanvasFont(elStyle, fontSize, element.type === 'title' ? 'bold' : '500')
    const align = ['left', 'center', 'right'].includes(elStyle.align) ? elStyle.align : 'left'
    const anchorX = getAlignX(align, x, w)
    let lineY = y + fontSize
    for (const line of lines) {
      if (lineY > y + textHeight) break
      drawStyledTextLine(ctx, line, anchorX, lineY, align, fontSize, elStyle, scaleFactor)
      lineY += lineHeight
    }
    ctx.restore()
  }
  return regions
}

function drawStyledTextLine(ctx, text, anchorX, y, align, fontSize, elStyle, scaleFactor) {
  if (!text) return
  ctx.save()
  ctx.textAlign = align
  ctx.textBaseline = 'alphabetic'

  if (elStyle.shadowEnabled) {
    ctx.shadowColor = elStyle.shadowColor
    ctx.shadowBlur = elStyle.shadowBlur * scaleFactor
    ctx.shadowOffsetX = Math.round((elStyle.shadowOffsetY || 6) * 0.65 * scaleFactor)
    ctx.shadowOffsetY = Math.round((elStyle.shadowOffsetY || 6) * scaleFactor)
  }

  const metrics = ctx.measureText(text)
  const textW = Math.max(1, metrics.width)
  let leftX = anchorX
  if (align === 'center') leftX = anchorX - textW / 2
  else if (align === 'right') leftX = anchorX - textW

  if (elStyle.gradientEnabled) {
    const rad = (elStyle.gradientAngle * Math.PI) / 180
    const cx = leftX + textW / 2
    const cy = y - fontSize * 0.35
    const dx = Math.sin(rad) * (textW / 2)
    const dy = -Math.cos(rad) * (fontSize * 0.6)
    const grad = ctx.createLinearGradient(cx - dx, cy - dy, cx + dx, cy + dy)
    grad.addColorStop(0, elStyle.color)
    grad.addColorStop(1, elStyle.gradientColor2)
    ctx.fillStyle = grad
  } else {
    ctx.fillStyle = elStyle.color
  }

  const outlineRatio = Number.isFinite(elStyle.outlineWidth) ? elStyle.outlineWidth : 0.032
  if (outlineRatio > 0) {
    ctx.save()
    ctx.shadowColor = 'transparent'
    ctx.lineJoin = 'round'
    ctx.miterLimit = 2
    ctx.strokeStyle = elStyle.outlineColor || '#ffffff'
    ctx.lineWidth = Math.max(1.2, fontSize * outlineRatio)
    ctx.strokeText(text, anchorX, y)
    ctx.restore()
  }

  ctx.fillText(text, anchorX, y)

  if (elStyle.underline) {
    ctx.shadowColor = 'transparent'
    ctx.strokeStyle = ctx.fillStyle
    ctx.lineWidth = Math.max(1.5, fontSize * 0.065)
    const uy = y + fontSize * 0.12
    ctx.beginPath()
    ctx.moveTo(leftX, uy)
    ctx.lineTo(leftX + textW, uy)
    ctx.stroke()
  }

  ctx.restore()
}

// Visual language adapted from Presentation-first-3-slides.html. Keep this
// renderer local to the existing canvas textures so the 3D panel pipeline,
// edit data, and slide content remain unchanged.
const REFERENCE_PALETTE = {
  paper: '#F3EEE4',
  ink: '#0F2A2E',
  terra: '#B5391F',
  ochre: '#D6A23F',
  rule: '#D3C9B5',
  muted: '#55686A',
  body: '#2C4448',
}

function drawReferenceEmblem(ctx, x, y, size, color, accent) {
  ctx.save()
  ctx.strokeStyle = color
  ctx.lineWidth = Math.max(1.5, size * 0.045)
  ctx.beginPath()
  ctx.arc(x, y, size * 0.43, 0, Math.PI * 2)
  ctx.stroke()
  ctx.strokeStyle = accent
  ctx.lineWidth = Math.max(2.5, size * 0.09)
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.arc(x, y, size * 0.31, -Math.PI * 0.48, Math.PI * 0.43)
  ctx.stroke()
  ctx.fillStyle = REFERENCE_PALETTE.ochre
  ctx.beginPath()
  ctx.arc(x + size * 0.31, y, size * 0.065, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

function drawReferenceBackground(ctx, entry, cw, ch) {
  const isCover = Number(entry?.n) === 1
  const scale = ch / 540
  ctx.clearRect(0, 0, cw, ch)
  ctx.fillStyle = isCover ? REFERENCE_PALETTE.ink : REFERENCE_PALETTE.paper
  ctx.fillRect(0, 0, cw, ch)

  if (isCover) {
    ctx.save()
    ctx.strokeStyle = 'rgba(243, 238, 228, 0.13)'
    ctx.lineWidth = Math.max(1, scale)
    const cx = cw - 130 * scale
    const cy = 220 * scale
    for (const radius of [270, 210, 150, 90]) {
      ctx.beginPath()
      ctx.strokeStyle = radius === 90 ? 'rgba(214, 162, 63, 0.7)' : 'rgba(243, 238, 228, 0.13)'
      ctx.arc(cx, cy, radius * scale, 0, Math.PI * 2)
      ctx.stroke()
    }
    ctx.restore()
  } else {
    // A barely-there warm surface gradient and the reference's top-right mark.
    const gradient = ctx.createLinearGradient(0, 0, 0, ch)
    gradient.addColorStop(0, '#F7F3EA')
    gradient.addColorStop(1, REFERENCE_PALETTE.paper)
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, cw, ch)
    drawReferenceEmblem(ctx, cw - 64 * scale, 60 * scale, 34 * scale, REFERENCE_PALETTE.ink, REFERENCE_PALETTE.terra)
  }
}

function drawReferenceSlideContent(ctx, entry, cw, ch, scaleFactor, skipElement) {
  const isCover = Number(entry?.n) === 1
  const title = String(entry?.title || '')
  const rawBody = String(entry?.body || '')
  const sourceMatch = rawBody.match(/^\s*Sources:\s*.*$/im)
  const source = sourceMatch ? sourceMatch[0].trim() : ''
  const body = rawBody
    .replace(/^\s*Sources:\s*.*$/im, '')
    .trim()
  const lines = (skipElement === 'body' || skipElement === 'bullets' ? [] : body.split(/\r?\n/))
    .map((line) => line.trim())
    .filter(Boolean)
  const scale = ch / 540

  if (isCover) {
    const x = 64 * scale
    if (skipElement !== 'title' && title) {
      ctx.save()
      ctx.textAlign = 'left'
      ctx.textBaseline = 'top'
      ctx.fillStyle = REFERENCE_PALETTE.paper
      ctx.font = `600 ${74 * scale}px Georgia, 'Times New Roman', serif`
      const titleLines = wrapText(ctx, title, cw - x * 2, ctx.font)
      let y = 118 * scale
      for (const line of titleLines) {
        ctx.fillText(line, x, y)
        y += 74 * scale * 0.95
      }
      ctx.restore()
    }

    const presenterIndex = lines.findIndex((line) => /^presenters\s*$/i.test(line))
    const presenterLines = presenterIndex >= 0 ? lines.slice(presenterIndex + 1) : []
    const names = presenterLines.filter((line) => !/^[-•]\s*Institution:/i.test(line) && !/^Sources:/i.test(line))
    const presY = ch - 92 * scale
    ctx.save()
    ctx.textAlign = 'left'
    ctx.textBaseline = 'alphabetic'
    ctx.fillStyle = REFERENCE_PALETTE.ochre
    ctx.font = `600 ${17 * scale}px 'Segoe UI', Arial, sans-serif`
    ctx.fillText(presenterIndex >= 0 ? lines[presenterIndex].toUpperCase() : 'PRESENTERS', x, presY)
    ctx.fillStyle = REFERENCE_PALETTE.paper
    ctx.font = `${19 * scale}px 'Segoe UI', Arial, sans-serif`
    const gap = 26 * scale
    let nameX = x
    const nameY = presY + 28 * scale
    for (const name of names) {
      const cleanName = name.replace(/^[-•]\s*/, '')
      const width = ctx.measureText(cleanName).width
      if (nameX + width > cw - x && nameX !== x) break
      ctx.fillText(cleanName, nameX, nameY)
      nameX += width + gap
    }
    ctx.strokeStyle = 'rgba(243, 238, 228, 0.28)'
    ctx.lineWidth = Math.max(1, scale)
    ctx.beginPath()
    ctx.moveTo(x, ch - 60 * scale)
    ctx.lineTo(cw - x, ch - 60 * scale)
    ctx.stroke()
    ctx.fillStyle = '#B9C9C0'
    ctx.font = `${18 * scale}px 'Segoe UI', Arial, sans-serif`
    ctx.restore()
    return { title: null, subtitle: null, body: null, bullets: null }
  }

  const x = 64 * scale
  const right = cw - x
  const eyebrowMatch = /^([^:]+):\s*(.+)$/.exec(title)
  const eyebrow = eyebrowMatch ? eyebrowMatch[1].trim() : ''
  const heading = eyebrowMatch ? eyebrowMatch[2].trim() : title
  let y = 42 * scale
  const regions = { title: null, subtitle: null, body: null, bullets: null }

  ctx.save()
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  if (eyebrow) {
    ctx.fillStyle = REFERENCE_PALETTE.terra
    ctx.font = `600 ${15 * scale}px 'Segoe UI', Arial, sans-serif`
    ctx.fillText(eyebrow.toUpperCase(), x, y + 18 * scale)
  }
  y += 48 * scale

  if (skipElement !== 'title' && heading) {
    ctx.fillStyle = REFERENCE_PALETTE.ink
    let headingCssSize = 46
    let headingLines = []
    for (let pass = 0; pass < 8; pass++) {
      ctx.font = `600 ${headingCssSize * scale}px Georgia, 'Times New Roman', serif`
      headingLines = wrapText(ctx, heading, right - x, ctx.font)
      if (headingLines.length <= 2 || headingCssSize <= 32) break
      headingCssSize = Math.max(32, headingCssSize * 0.9)
    }
    const headingStart = y
    for (const line of headingLines) {
      ctx.fillText(line, x, y + 42 * scale)
      y += headingCssSize * scale * 1.02
    }
    regions.title = { x: x / cw, y: headingStart / ch, w: (right - x) / cw, h: (y - headingStart) / ch }
  }

  ctx.fillStyle = REFERENCE_PALETTE.ink
  ctx.fillRect(x, y + 10 * scale, right - x, Math.max(1.5, 2 * scale))
  y += 32 * scale

  const hasAttachedVisuals = getAttachedImagesForSlide(entry).length > 0
  const contentBottom = ch * (hasAttachedVisuals ? 0.76 : 0.90)
  const availableHeight = Math.max(1, contentBottom - y)
  const rowsTop = y
  const rowCount = lines.length
  const textX = x + 54 * scale
  const textW = right - textX
  const fontAt = (cssSize) => `${cssSize * scale}px 'Segoe UI', Arial, sans-serif`
  let fontCssSize = 12
  let measuredRows = []
  let lowFont = 12
  let highFont = 24
  for (let pass = 0; pass < 10; pass++) {
    const candidate = (lowFont + highFont) * 0.5
    const fontSize = candidate * scale
    const lineHeight = fontSize * 1.34
    const rowPadding = 5 * scale
    ctx.font = fontAt(candidate)
    const candidateRows = lines.map((line) => wrapText(ctx, line.replace(/^[-*•]\s*/, ''), textW, ctx.font))
    const needed = candidateRows.reduce((sum, row) => sum + row.length * lineHeight + rowPadding * 2, 0)
    if (needed <= availableHeight) {
      fontCssSize = candidate
      measuredRows = candidateRows
      lowFont = candidate
    } else {
      highFont = candidate
    }
  }
  if (measuredRows.length === 0 && lines.length > 0) {
    fontCssSize = 12
    ctx.font = fontAt(fontCssSize)
    measuredRows = lines.map((line) => wrapText(ctx, line.replace(/^[-*•]\s*/, ''), textW, ctx.font))
  }
  const fontSize = fontCssSize * scale
  const lineHeight = fontSize * 1.34
  const rowPadding = 5 * scale

  for (let i = 0; i < lines.length; i++) {
    const wrapped = measuredRows[i] || []
    const rowHeight = wrapped.length * lineHeight + rowPadding * 2
    ctx.fillStyle = REFERENCE_PALETTE.terra
    ctx.font = `italic 600 ${24 * scale}px Georgia, 'Times New Roman', serif`
    ctx.fillText(String(i + 1).padStart(2, '0'), x, y + rowPadding + 21 * scale)
    ctx.fillStyle = REFERENCE_PALETTE.body
    ctx.font = fontAt(fontCssSize)
    let textY = y + rowPadding + fontSize
    for (const line of wrapped) {
      ctx.fillText(line, textX, textY)
      textY += lineHeight
    }
    if (i < lines.length - 1) {
      ctx.strokeStyle = REFERENCE_PALETTE.rule
      ctx.lineWidth = Math.max(1, scale)
      ctx.beginPath()
      ctx.moveTo(x, y + rowHeight)
      ctx.lineTo(right, y + rowHeight)
      ctx.stroke()
    }
    y += rowHeight
  }
  if (lines.length > 0) {
    regions.body = { x: x / cw, y: rowsTop / ch, w: (right - x) / cw, h: Math.min(1, (y - rowsTop) / ch) }
  }

  if (source && skipElement !== 'body' && skipElement !== 'bullets') {
    ctx.fillStyle = REFERENCE_PALETTE.muted
    const sourceCssSize = hasAttachedVisuals ? 9 : 12
    ctx.font = `italic ${sourceCssSize * scale}px Georgia, 'Times New Roman', serif`
    const sourceMaxWidth = hasAttachedVisuals ? (right - x) * 0.5 : right - x
    const sourceLines = wrapText(ctx, source, sourceMaxWidth, ctx.font).slice(0, hasAttachedVisuals ? 3 : 2)
    const sourceTop = ch - (sourceLines.length > 1 ? 42 : 20) * scale
    for (let i = 0; i < sourceLines.length; i++) {
      ctx.fillText(sourceLines[i], x, sourceTop + i * 16 * scale)
    }
  }
  ctx.restore()
  return regions
}

export function renderSlideToCanvas(canvas, entry, w, h, { longSideTarget = 2048, paperOnly = false, backgroundOnly = false, contentOnly = false, transmissionOnly = false, blurPx = 0, onImageReady = null, skipElement = null } = {}) {
  const safeW = Math.max(0.1, Number(w) || 5.5)
  const safeH = Math.max(0.1, Number(h) || 3.09375)
  const longSide = Math.max(256, Math.round(longSideTarget))

  let cw
  let ch
  if (safeW >= safeH) {
    cw = longSide
    ch = Math.max(256, Math.round(longSide * (safeH / safeW)))
  } else {
    ch = longSide
    cw = Math.max(256, Math.round(longSide * (safeW / safeH)))
  }

  if (!cinzelLoaded && onImageReady && !paperOnly && !backgroundOnly && !transmissionOnly) {
    pendingFontCallbacks.add(onImageReady)
  }

  if (canvas.width !== cw) canvas.width = cw
  if (canvas.height !== ch) canvas.height = ch

  const ctx = canvas.getContext('2d')
  const style = resolveSlideStyle(entry)
  const scaleFactor = ch / 1152

  if (transmissionOnly) {
    const alphaAt = (t) => {
      if (!style.bgAlphaEnabled) return 0.28
      const mid = style.bgAlphaMidpoint
      if (t <= mid) return 1 - (style.bgAlphaStartOpacity + (style.bgAlphaMidOpacity - style.bgAlphaStartOpacity) * (t / mid))
      return 1 - (style.bgAlphaMidOpacity + (style.bgAlphaEndOpacity - style.bgAlphaMidOpacity) * ((t - mid) / (1 - mid)))
    }
    const rad = (style.bgAlphaAngle * Math.PI) / 180
    const cx = cw / 2
    const cy = ch / 2
    const halfLen = Math.hypot(cw, ch) / 2
    const dx = Math.sin(rad) * halfLen
    const dy = -Math.cos(rad) * halfLen
    const gradient = ctx.createLinearGradient(cx - dx, cy - dy, cx + dx, cy + dy)
    gradient.addColorStop(0, `rgb(${Math.round(alphaAt(0) * 255)}, ${Math.round(alphaAt(0) * 255)}, ${Math.round(alphaAt(0) * 255)})`)
    gradient.addColorStop(style.bgAlphaMidpoint, `rgb(${Math.round(alphaAt(style.bgAlphaMidpoint) * 255)}, ${Math.round(alphaAt(style.bgAlphaMidpoint) * 255)}, ${Math.round(alphaAt(style.bgAlphaMidpoint) * 255)})`)
    gradient.addColorStop(1, `rgb(${Math.round(alphaAt(1) * 255)}, ${Math.round(alphaAt(1) * 255)}, ${Math.round(alphaAt(1) * 255)})`)
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, cw, ch)
    return { width: cw, height: ch, regions: {} }
  }

  if (contentOnly && blurPx > 0) {
    const offscreen = document.createElement('canvas')
    renderSlideToCanvas(offscreen, entry, safeW, safeH, {
      longSideTarget: longSide,
      contentOnly: true,
      blurPx: 0,
      onImageReady,
      skipElement,
    })
    ctx.clearRect(0, 0, cw, ch)
    ctx.save()
    ctx.filter = `blur(${Math.max(1, Math.round(blurPx * scaleFactor))}px)`
    ctx.drawImage(offscreen, 0, 0, cw, ch)
    ctx.restore()
    return { width: cw, height: ch, regions: {} }
  }

  // These five replacement slides preserve the exact edited PDF layout as
  // panel artwork. Their related slide-05 figures remain separate floating
  // image cards, and the static artwork carries no PDF hyperlink annotations.
  if (
    Number.isInteger(entry?.n)
    && suppliedSlideRenderUrls.has(entry.n)
    && !paperOnly
    && !backgroundOnly
    && !skipElement
    && drawSuppliedSlideRender(ctx, entry, cw, ch, onImageReady)
  ) {
    return { width: cw, height: ch, regions: {} }
  }

  // Markdown-driven presentation slides use the same visual system as the
  // supplied HTML reference while retaining their original text and metadata.
  if (Number.isInteger(entry?.n) && !Array.isArray(entry?.elements)) {
    if (contentOnly) ctx.clearRect(0, 0, cw, ch)
    else drawReferenceBackground(ctx, entry, cw, ch)
    const regions = paperOnly || backgroundOnly
      ? { title: null, subtitle: null, body: null, bullets: null }
      : drawReferenceSlideContent(ctx, entry, cw, ch, scaleFactor, skipElement)
    if (style.paperGrain && !contentOnly && !backgroundOnly && !paperOnly) {
      ctx.fillStyle = ctx.createPattern(getPaperTextureTile(), 'repeat')
      ctx.fillRect(0, 0, cw, ch)
    }
    return { width: cw, height: ch, regions }
  }

  if (contentOnly) ctx.clearRect(0, 0, cw, ch)
  else applyBackground(ctx, cw, ch, style, onImageReady, { preserveOpacity: backgroundOnly })

  const regions = { title: null, subtitle: null, body: null, bullets: null }

  if (paperOnly || backgroundOnly) {
    if (style.paperGrain) {
      ctx.fillStyle = ctx.createPattern(getPaperTextureTile(), 'repeat')
      ctx.fillRect(0, 0, cw, ch)
    }
    return { width: cw, height: ch, regions }
  }

  if (Array.isArray(entry?.elements)) {
    let regions = {}
    if (entry.legacyContent && entry.elements.length === 0) {
      const legacyKey = entry.elements.find((item) => item.id === skipElement)?.legacyKey || skipElement
      const legacyEntry = {
        ...entry,
        title: entry.legacyContent.title || '',
        subtitle: entry.legacyContent.subtitle || '',
        body: entry.legacyContent.body || '',
        bullets: entry.legacyContent.bullets || [],
        style: { ...(entry.style || {}), paperGrain: false },
        elements: undefined,
      }
      const legacy = renderSlideToCanvas(canvas, legacyEntry, safeW, safeH, {
        longSideTarget: longSide,
        onImageReady,
        skipElement: legacyKey,
        contentOnly,
      })
      regions = legacy.regions
    }
    const elementRegions = drawFreeformElements(ctx, entry, cw, ch, scaleFactor, onImageReady, skipElement)
    Object.assign(regions, elementRegions)
    if (style.paperGrain && !contentOnly) {
      ctx.fillStyle = ctx.createPattern(getPaperTextureTile(), 'repeat')
      ctx.fillRect(0, 0, cw, ch)
    }
    return { width: cw, height: ch, regions }
  }

  const pad = PADDING_RATIOS[style.padding] || PADDING_RATIOS.normal
  const marginX = cw * pad.x
  const marginY = ch * pad.y
  const availW = cw - marginX * 2
  const hasAttachedVisuals = getAttachedImagesForSlide(entry).length > 0
  const contentBottom = hasAttachedVisuals ? ch * 0.77 : ch * 0.91
  const availH = Math.max(1, contentBottom - marginY)

  const titleText = entry?.title ? String(entry.title) : ''
  const subtitleText = entry?.subtitle ? String(entry.subtitle) : ''
  const bodyText = entry?.body ? String(entry.body) : ''
  const rawBullets = entry?.bullets || []
  const bullets = (Array.isArray(rawBullets) ? rawBullets : [String(rawBullets)])
    .map((b) => String(b).trim())
    .filter((b) => b.length > 0)

  const titleEl = resolveElementStyle(entry, 'title')
  const subtitleEl = resolveElementStyle(entry, 'subtitle')
  const bodyEl = resolveElementStyle(entry, 'body')
  const bulletsEl = resolveElementStyle(entry, 'bullets')

  const isSplit = style.layout === 'split'
  const isTitleOnly = style.layout === 'title-only'
  const leftW = isSplit ? availW * 0.42 : availW
  const rightX = isSplit ? marginX + availW * 0.48 : marginX
  const rightW = isSplit ? availW * 0.52 : availW

  const baseTitleFactor = isTitleOnly ? 0.098 : 0.076
  let titleSize = Math.round(ch * baseTitleFactor * titleEl.sizeScale)
  let subtitleSize = Math.round(ch * 0.052 * subtitleEl.sizeScale)
  let bodySize = Math.round(ch * 0.048 * bodyEl.sizeScale)
  let bulletsSize = Math.round(ch * 0.048 * bulletsEl.sizeScale)

  let titleLines = []
  let subtitleLines = []
  let bodyLines = []
  let bulletLineSets = []
  let titleLineHeight = 0
  let subtitleLineHeight = 0
  let bodyLineHeight = 0
  let bulletsLineHeight = 0
  let bulletGap = 0
  let titleGap = 0
  let bodyGap = 0

  // Step 1: Fit header (title + subtitle) cleanly
  for (let pass = 0; pass < 4; pass++) {
    const titleFont = buildCanvasFont(titleEl, titleSize, 'bold')
    const subtitleFont = buildCanvasFont(subtitleEl, subtitleSize, '500')
    titleLineHeight = titleSize * 1.22
    subtitleLineHeight = subtitleSize * 1.38
    titleGap = titleSize * 0.78
    titleLines = titleText ? wrapText(ctx, titleText, leftW, titleFont) : []
    subtitleLines = subtitleText ? wrapText(ctx, subtitleText, leftW, subtitleFont) : []
    const hH =
      titleLines.length * titleLineHeight +
      (titleLines.length > 0 && subtitleLines.length > 0 ? titleSize * 0.25 : 0) +
      subtitleLines.length * subtitleLineHeight +
      (titleLines.length > 0 || subtitleLines.length > 0 ? titleGap : 0)
    const maxHeaderH = isSplit || isTitleOnly ? availH : availH * 0.44
    if (hH <= maxHeaderH || pass === 3) break
    const scale = Math.min(0.92, (maxHeaderH / Math.max(1, hH)) * 0.96)
    titleSize = Math.max(20, Math.round(titleSize * scale))
    subtitleSize = Math.max(16, Math.round(subtitleSize * scale))
  }

  const fixedHeaderH =
    titleLines.length * titleLineHeight +
    (titleLines.length > 0 && subtitleLines.length > 0 ? titleSize * 0.25 : 0) +
    subtitleLines.length * subtitleLineHeight +
    (titleLines.length > 0 || subtitleLines.length > 0 ? titleGap : 0)

  // Step 2: Automatically grow or shrink body/bullets to fill available free space
  const measureBodyAt = (bSize, bulSize) => {
    const bodyFont = buildCanvasFont(bodyEl, bSize, '500')
    const bulletsFont = buildCanvasFont(bulletsEl, bulSize, '500')
    const bLH = bSize * 1.44
    const bulLH = bulSize * 1.44
    const bulGap = bulSize * 0.65
    const bGap = bSize * 0.75
    const bIndent = bulletsEl.align === 'left' ? bulSize * 1.5 : 0
    const bLines = !isTitleOnly && bodyText ? wrapText(ctx, bodyText, rightW, bodyFont) : []
    const bulSets = !isTitleOnly ? bullets.map((b) => wrapText(ctx, b, rightW - bIndent, bulletsFont)) : []
    const totalBulLines = bulSets.reduce((sum, lines) => sum + lines.length, 0)
    const hasHeader = titleLines.length > 0 || subtitleLines.length > 0
    const cH =
      (hasHeader ? bSize * 0.65 : 0) +
      bLines.length * bLH +
      (bLines.length > 0 && bulSets.length > 0 ? bGap : 0) +
      totalBulLines * bulLH +
      Math.max(0, bulSets.length - 1) * bulGap
    const total = isSplit ? Math.max(fixedHeaderH, cH) : fixedHeaderH + cH
    return { bLH, bulLH, bulGap, bGap, bLines, bulSets, total }
  }

  if (!isTitleOnly && (bodyText || bullets.length > 0)) {
    const ratio = bodyEl.sizeScale > 0 ? bulletsEl.sizeScale / bodyEl.sizeScale : 1
    let lo = 14
    let hi = Math.max(24, Math.round(ch * 0.078 * bodyEl.sizeScale))
    let best = measureBodyAt(lo, Math.max(14, Math.round(lo * ratio)))
    let bestSize = lo
    for (let iter = 0; iter < 10; iter++) {
      const mid = Math.round((lo + hi) / 2)
      const midBul = Math.max(14, Math.round(mid * ratio))
      const res = measureBodyAt(mid, midBul)
      if (res.total <= availH) {
        best = res
        bestSize = mid
        lo = mid + 1
      } else {
        hi = mid - 1
      }
    }
    bodySize = bestSize
    bulletsSize = Math.max(14, Math.round(bestSize * ratio))
    bodyLineHeight = best.bLH
    bulletsLineHeight = best.bulLH
    bulletGap = best.bulGap
    bodyGap = best.bGap
    bodyLines = best.bLines
    bulletLineSets = best.bulSets
  } else {
    bodyLineHeight = bodySize * 1.44
    bulletsLineHeight = bulletsSize * 1.44
    bulletGap = bulletsSize * 0.65
    bodyGap = bodySize * 0.75
    bodyLines = []
    bulletLineSets = []
  }

  const totalBulletLines = bulletLineSets.reduce((sum, lines) => sum + lines.length, 0)
  const headerH =
    titleLines.length * titleLineHeight +
    (titleLines.length > 0 && subtitleLines.length > 0 ? titleSize * 0.25 : 0) +
    subtitleLines.length * subtitleLineHeight +
    (titleLines.length > 0 || subtitleLines.length > 0 ? titleGap : 0)
  const contentH =
    bodyLines.length * bodyLineHeight +
    (bodyLines.length > 0 && bulletLineSets.length > 0 ? bodyGap : 0) +
    totalBulletLines * bulletsLineHeight +
    Math.max(0, bulletLineSets.length - 1) * bulletGap
  const combinedH = isSplit ? Math.max(headerH, contentH) : headerH + contentH

  const shouldCenterVertically = style.layout === 'center' || isTitleOnly
  const startYOffset = shouldCenterVertically ? Math.max(0, (availH - combinedH) / 2) : 0

  // Draw Title
  let curY = marginY + startYOffset + titleSize
  if (titleLines.length > 0) {
    const titleTop = curY - titleSize
    ctx.font = buildCanvasFont(titleEl, titleSize, 'bold')
    const anchorX = getAlignX(titleEl.align, marginX, leftW)
    for (const line of titleLines) {
      if (skipElement !== 'title') {
        drawStyledTextLine(ctx, line, anchorX, curY, titleEl.align, titleSize, titleEl, scaleFactor)
      }
      curY += titleLineHeight
    }
    regions.title = {
      x: marginX / cw,
      y: Math.max(0, (titleTop - 4) / ch),
      w: leftW / cw,
      h: Math.min(1, (titleLines.length * titleLineHeight + 8) / ch),
    }
  }

  // Draw Subtitle
  if (subtitleLines.length > 0) {
    if (titleLines.length > 0) curY += titleSize * 0.25
    else curY = marginY + startYOffset + subtitleSize
    const subTop = curY - subtitleSize
    if (skipElement !== 'subtitle') {
      ctx.save()
      ctx.globalAlpha = 0.88
      ctx.font = buildCanvasFont(subtitleEl, subtitleSize, '500')
      const anchorX = getAlignX(subtitleEl.align, marginX, leftW)
      for (const line of subtitleLines) {
        drawStyledTextLine(ctx, line, anchorX, curY, subtitleEl.align, subtitleSize, subtitleEl, scaleFactor)
        curY += subtitleLineHeight
      }
      ctx.restore()
    } else {
      curY += subtitleLines.length * subtitleLineHeight
    }
    regions.subtitle = {
      x: marginX / cw,
      y: Math.max(0, (subTop - 4) / ch),
      w: leftW / cw,
      h: Math.min(1, (subtitleLines.length * subtitleLineHeight + 8) / ch),
    }
  }

  // Accent divider
  if (titleLines.length > 0 || subtitleLines.length > 0) {
    curY -= titleLineHeight * 0.35
    if (style.showDivider) {
      const lineW = Math.min(leftW * 0.38, 360)
      let lineStartX = marginX
      if (titleEl.align === 'center') lineStartX = marginX + (leftW - lineW) / 2
      else if (titleEl.align === 'right') lineStartX = marginX + leftW - lineW

      ctx.save()
      const divGrad = ctx.createLinearGradient(lineStartX, curY, lineStartX + lineW, curY)
      if (titleEl.align === 'center') {
        divGrad.addColorStop(0, 'rgba(122, 232, 255, 0)')
        divGrad.addColorStop(0.5, style.accentColor || '#7ae8ff')
        divGrad.addColorStop(1, 'rgba(122, 232, 255, 0)')
      } else if (titleEl.align === 'right') {
        divGrad.addColorStop(0, 'rgba(122, 232, 255, 0)')
        divGrad.addColorStop(1, style.accentColor || '#7ae8ff')
      } else {
        divGrad.addColorStop(0, style.accentColor || '#7ae8ff')
        divGrad.addColorStop(0.65, 'rgba(210, 240, 255, 0.45)')
        divGrad.addColorStop(1, 'rgba(210, 240, 255, 0)')
      }
      ctx.strokeStyle = divGrad
      ctx.lineWidth = Math.max(2, Math.round(ch * 0.0038))
      ctx.lineCap = 'round'
      ctx.beginPath()
      ctx.moveTo(lineStartX, curY)
      ctx.lineTo(lineStartX + lineW, curY)
      ctx.stroke()
      ctx.restore()
    }
    curY += titleGap * 0.55
  }

  // Draw Body & Bullets
  if (!isTitleOnly) {
    let bodyY = isSplit
      ? marginY + (shouldCenterVertically ? startYOffset : 0) + bodySize
      : (titleLines.length > 0 || subtitleLines.length > 0 ? curY + bodySize * 0.95 : marginY + startYOffset + bodySize)

    if (bodyLines.length > 0) {
      const bodyTop = bodyY - bodySize
      ctx.font = buildCanvasFont(bodyEl, bodySize, '500')
      const bodyAnchorX = getAlignX(bodyEl.align, rightX, rightW)
      for (const line of bodyLines) {
        if (skipElement !== 'body') {
          drawStyledTextLine(ctx, line, bodyAnchorX, bodyY, bodyEl.align, bodySize, bodyEl, scaleFactor)
        }
        bodyY += bodyLineHeight
      }
      regions.body = {
        x: rightX / cw,
        y: Math.max(0, (bodyTop - 4) / ch),
        w: rightW / cw,
        h: Math.min(1, (bodyLines.length * bodyLineHeight + 8) / ch),
      }
      if (bulletLineSets.length > 0) {
        bodyY += bodyGap
      }
    }

    if (bulletLineSets.length > 0) {
      const bulletsTop = bodyY - bulletsSize
      const bulletIndent = bulletsEl.align === 'left' ? bulletsSize * 1.5 : 0
      const bulletsFont = buildCanvasFont(bulletsEl, bulletsSize, '500')
      ctx.font = bulletsFont
      const bulletsAnchorX = getAlignX(bulletsEl.align, rightX, rightW)

      for (let i = 0; i < bulletLineSets.length; i++) {
        const lines = bulletLineSets[i]
        if (lines.length === 0) continue

        if (skipElement !== 'bullets' && bulletsEl.align === 'left') {
          ctx.fillStyle = style.accentColor
          const bulletMarkerY = bodyY - bulletsSize * 0.32
          const bulletSize = bulletsSize * 0.28
          ctx.fillRect(rightX + bulletsSize * 0.1, bulletMarkerY - bulletSize / 2, bulletSize, bulletSize)
        }

        for (let j = 0; j < lines.length; j++) {
          if (skipElement !== 'bullets') {
            const textLine = bulletsEl.align !== 'left' && j === 0 ? `▪ ${lines[j]}` : lines[j]
            drawStyledTextLine(
              ctx,
              textLine,
              bulletsAnchorX + bulletIndent,
              bodyY,
              bulletsEl.align,
              bulletsSize,
              bulletsEl,
              scaleFactor,
            )
          }
          bodyY += bulletsLineHeight
        }
        bodyY += bulletGap
      }

      regions.bullets = {
        x: rightX / cw,
        y: Math.max(0, (bulletsTop - 4) / ch),
        w: rightW / cw,
        h: Math.min(1, Math.max(bulletsLineHeight, bodyY - bulletsTop) / ch),
      }
    }
  }

    if (style.paperGrain && !contentOnly) {
    ctx.fillStyle = ctx.createPattern(getPaperTextureTile(), 'repeat')
    ctx.fillRect(0, 0, cw, ch)
  }

  return { width: cw, height: ch, regions }
}
