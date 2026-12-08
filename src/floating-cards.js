import * as THREE from 'three'
import { getAttachedImagesForSlide, getCachedImage, loadImageAsset } from './asset-store.js'

const TRANSITION_DURATION = 0.82
const FORWARD_STAGGER = 0.045
const COLLAPSE_STAGGER = 0.035

// Matching neo-tactile-slide.html exact durations and negative phase offsets (up to 5 cards)
const FLOAT_DURATIONS = [6.4, 7.2, 6.8, 7.6, 6.1]
const FLOAT_PHASES = [-0.4, -2.1, -3.7, -5.2, -1.3]
const SWEEP_DURATIONS = [6.2, 7.0, 6.6, 7.4, 5.9]
const SWEEP_DELAYS = [0.4, 1.8, 3.2, 4.6, 2.5]

const _cardGeometry = new THREE.PlaneGeometry(1, 1)

// Exact cubic-bezier(0.22, 1, 0.36, 1) solver
function sampleExpoEaseOut(t) {
  if (t <= 0) return 0
  if (t >= 1) return 1
  const x1 = 0.22
  const y1 = 1.0
  const x2 = 0.36
  const y2 = 1.0

  let s = t
  for (let i = 0; i < 6; i++) {
    const inv = 1 - s
    const x = 3 * inv * inv * s * x1 + 3 * inv * s * s * x2 + s * s * s
    const dx = 3 * inv * inv * x1 + 6 * inv * s * (x2 - x1) + 3 * s * s * (1 - x2)
    if (Math.abs(dx) < 1e-6) break
    s = Math.max(0, Math.min(1, s - (x - t) / dx))
  }
  const inv = 1 - s
  return 3 * inv * inv * s * y1 + 3 * inv * s * s * y2 + s * s * s
}

// =========================================================================
// SHADERS: Rounded SDF + Cover-Crop + Specular Bevel + Light Sweep
// =========================================================================

const CARD_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const CARD_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uHasMap;
  uniform vec2 uSize;
  uniform float uRadius;
  uniform float uImageAspect;
  uniform float uOpacity;
  uniform float uSweepProgress; // < 0 means resting, 0..1 means sweeping
  uniform float uRimBoost;      // stronger top-left rim on cards 0 & 1

  varying vec2 vUv;

  float sdRoundedBox(vec2 p, vec2 b, float r) {
    vec2 q = abs(p) - b + vec2(r);
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
  }

  void main() {
    vec2 halfSize = uSize * 0.5;
    vec2 p = (vUv - 0.5) * uSize;
    float r = min(uRadius, min(halfSize.x, halfSize.y));
    float d = sdRoundedBox(p, halfSize, r);

    // Razor-sharp SDF antialiasing at any scale
    float aa = max(fwidth(d), 0.0008);
    float alpha = 1.0 - smoothstep(-aa, aa, d);
    if (alpha <= 0.001 || uOpacity <= 0.001) discard;

    // UV cover-crop so images never stretch across aspect-ratio changes
    float cardAspect = uSize.x / max(uSize.y, 0.0001);
    vec2 uvCentered = vUv - 0.5;
    if (cardAspect > uImageAspect) {
      uvCentered.y *= (uImageAspect / cardAspect);
    } else {
      uvCentered.x *= (cardAspect / max(uImageAspect, 0.0001));
    }
    vec2 texUv = uvCentered + 0.5;

    vec3 imgColor = vec3(0.09, 0.11, 0.15);
    if (uHasMap > 0.5) {
      imgColor = texture2D(uMap, clamp(texUv, 0.001, 0.999)).rgb;
    }

    // Subtle edge depth contrast
    float edgeDist = clamp(-d / min(halfSize.x, halfSize.y), 0.0, 1.0);
    imgColor *= mix(0.92, 1.0, smoothstep(0.0, 0.18, edgeDist));

    // Specular bevel rim: bright icy-white upper-left, electric-cyan bottom-right
    float borderThickness = min(halfSize.x, halfSize.y) * 0.045;
    borderThickness = clamp(borderThickness, 0.0035, 0.016);
    float borderMask = 1.0 - smoothstep(0.0, aa * 1.5, abs(d + borderThickness * 0.5) - borderThickness * 0.5);

    float diag = (vUv.x - 0.5) - (vUv.y - 0.5);
    float topLeftFactor = smoothstep(0.35, -0.75, diag);
    float bottomRightFactor = smoothstep(-0.35, 0.75, diag);

    vec3 whiteRim = vec3(0.93, 0.98, 1.0) * (0.58 + 0.18 * uRimBoost);
    vec3 cyanRim = vec3(0.35, 0.93, 1.0) * 0.44;
    vec3 rimColor = mix(vec3(0.85, 0.92, 1.0) * 0.20, whiteRim, topLeftFactor);
    rimColor = mix(rimColor, cyanRim, bottomRightFactor);

    vec3 color = mix(imgColor, rimColor, borderMask * 0.82);

    // Periodic diagonal specular light sweep (115 deg)
    if (uSweepProgress >= 0.0 && uSweepProgress <= 1.0) {
      float sweepAxis = (vUv.x * 0.85 + (1.0 - vUv.y) * 0.48);
      float sweepCenter = mix(-0.35, 1.65, uSweepProgress);
      float dist = sweepAxis - sweepCenter;
      float coreBand = exp(-pow(dist * 9.5, 2.0));
      float haloBand = exp(-pow(dist * 3.6, 2.0));
      float envelope = sin(uSweepProgress * 3.14159265);
      float sheenAlpha = (coreBand * 0.50 + haloBand * 0.20) * envelope;
      color += vec3(0.88, 0.98, 1.0) * sheenAlpha;
    }

    gl_FragColor = vec4(color, alpha * uOpacity);
  }
`

const SHADOW_FRAGMENT_SHADER = /* glsl */ `
  uniform vec2 uSize;
  uniform float uRadius;
  uniform float uSoftness;
  uniform float uOpacity;
  varying vec2 vUv;

  float sdRoundedBox(vec2 p, vec2 b, float r) {
    vec2 q = abs(p) - b + vec2(r);
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
  }

  void main() {
    vec2 pad = vec2(uSoftness * 2.2);
    vec2 totalSize = uSize + pad * 2.0;
    vec2 p = (vUv - 0.5) * totalSize;
    vec2 halfSize = uSize * 0.5;
    float r = min(uRadius, min(halfSize.x, halfSize.y));
    float d = sdRoundedBox(p, halfSize, r);

    float shadowAlpha = 1.0 - smoothstep(-uSoftness * 0.35, uSoftness * 1.45, d);
    shadowAlpha = pow(clamp(shadowAlpha, 0.0, 1.0), 1.65);
    if (shadowAlpha <= 0.002 || uOpacity <= 0.001) discard;

    gl_FragColor = vec4(0.008, 0.018, 0.042, shadowAlpha * uOpacity);
  }
`

const SCRIM_FRAGMENT_SHADER = /* glsl */ `
  uniform float uOpacity;
  varying vec2 vUv;
  void main() {
    if (uOpacity <= 0.001) discard;
    float dist = length((vUv - 0.5) * 2.0);
    float alpha = mix(0.46, 0.22, smoothstep(0.0, 1.15, dist));
    gl_FragColor = vec4(0.027, 0.047, 0.082, alpha * uOpacity);
  }
`

const SLIDE_BLOOM_FRAGMENT_SHADER = /* glsl */ `
  uniform vec2 uSize;
  uniform float uRadius;
  uniform float uOpacity;
  varying vec2 vUv;

  float sdRoundedBox(vec2 p, vec2 b, float r) {
    vec2 q = abs(p) - b + vec2(r);
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
  }

  void main() {
    if (uOpacity <= 0.001) discard;
    vec2 margin = vec2(min(uSize.x, uSize.y) * 0.14);
    vec2 totalSize = uSize + margin * 2.0;
    vec2 p = (vUv - 0.5) * totalSize;
    vec2 halfSize = uSize * 0.5;
    float r = min(uRadius, min(halfSize.x, halfSize.y));
    float d = sdRoundedBox(p, halfSize, r);

    float outerBand = exp(-max(d, 0.0) / (min(uSize.x, uSize.y) * 0.028));
    float innerMask = smoothstep(-0.02, 0.005, d);
    float ring = outerBand * innerMask;

    float diag = (p.x / max(halfSize.x, 0.001)) - (p.y / max(halfSize.y, 0.001));
    float topLeft = smoothstep(0.4, -1.2, diag);
    float bottomRight = smoothstep(-0.4, 1.2, diag);

    vec3 bloomCol = vec3(0.75, 0.92, 1.0) * 0.20;
    bloomCol += vec3(0.92, 0.98, 1.0) * topLeft * 0.72;
    bloomCol += vec3(0.28, 0.93, 1.0) * bottomRight * 0.85;

    float alpha = ring * (0.18 + 0.52 * max(topLeft, bottomRight)) * uOpacity;
    if (alpha <= 0.002) discard;
    gl_FragColor = vec4(bloomCol, alpha);
  }
`

export function createSlideOuterBloomMesh(w, h) {
  const margin = Math.min(w, h) * 0.14
  const mat = new THREE.ShaderMaterial({
    vertexShader: CARD_VERTEX_SHADER,
    fragmentShader: SLIDE_BLOOM_FRAGMENT_SHADER,
    uniforms: {
      uSize: { value: new THREE.Vector2(w, h) },
      uRadius: { value: Math.min(w, h) * 0.025 },
      uOpacity: { value: 1.0 },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    fog: false,
  })
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w + margin * 2, h + margin * 2), mat)
  mesh.position.z = -0.004
  mesh.renderOrder = 0
  return mesh
}

export function updateSlideOuterBloomGeometry(mesh, w, h) {
  const margin = Math.min(w, h) * 0.14
  mesh.geometry.dispose()
  mesh.geometry = new THREE.PlaneGeometry(w + margin * 2, h + margin * 2)
  mesh.material.uniforms.uSize.value.set(w, h)
  mesh.material.uniforms.uRadius.value = Math.min(w, h) * 0.025
}

// =========================================================================
// DYNAMIC COLLAGE & DOCK LAYOUTS (Zero Empty Gaps)
// =========================================================================

function fitAspectInBox(boxW, boxH, aspect) {
  const safeAspect = Math.max(0.1, Number(aspect) || 1)
  if (safeAspect > boxW / boxH) {
    return { w: boxW, h: boxW / safeAspect }
  }
  return { w: boxH * safeAspect, h: boxH }
}

function solveRowLayout(aspects, maxW, maxH, gap) {
  const sumA = aspects.reduce((s, a) => s + Math.max(0.1, a), 0)
  const availW = Math.max(0.1, maxW - gap * Math.max(0, aspects.length - 1))
  const h = Math.min(maxH, availW / sumA)
  const items = aspects.map((a) => {
    const sa = Math.max(0.1, a)
    return { w: h * sa, h }
  })
  const totalW = items.reduce((s, it) => s + it.w, 0) + gap * Math.max(0, items.length - 1)
  return { h, totalW, items }
}

function computeCollageSlots(count, slideW, slideH, aspects = []) {
  const areaW = slideW * 0.86
  const areaH = slideH * 0.82
  const gap = Math.min(slideW, slideH) * 0.028
  const rBase = Math.min(slideW, slideH) * 0.028
  const getAspect = (i) => Math.max(0.1, Number(aspects[i]) || 1.0)

  if (count <= 1) {
    const fitted = fitAspectInBox(areaW, areaH, getAspect(0))
    return [{ x: 0, y: 0, w: fitted.w, h: fitted.h, radius: Math.min(fitted.w, fitted.h) * 0.04 }]
  }

  if (count === 2) {
    const row = solveRowLayout([getAspect(0), getAspect(1)], areaW, areaH, gap)
    let curX = -row.totalW * 0.5
    return row.items.map((it) => {
      const slot = { x: curX + it.w * 0.5, y: 0, w: it.w, h: it.h, radius: Math.min(rBase, Math.min(it.w, it.h) * 0.08) }
      curX += it.w + gap
      return slot
    })
  }

  // Multi-row exact-aspect solver (guarantees zero cropping, zero stretching, zero overlap)
  const buildTwoRow = (topN) => {
    const topAspects = []
    const botAspects = []
    for (let i = 0; i < count; i++) {
      if (i < topN) topAspects.push(getAspect(i))
      else botAspects.push(getAspect(i))
    }
    const row0 = solveRowLayout(topAspects, areaW, areaH, gap)
    const row1 = solveRowLayout(botAspects, areaW, areaH, gap)
    const totalH = row0.h + gap + row1.h
    const scale = totalH > areaH ? (areaH - gap) / (row0.h + row1.h) : 1
    const h0 = row0.h * scale
    const h1 = row1.h * scale
    const finalTotalH = h0 + gap + h1
    const topY = finalTotalH * 0.5

    const slots = []
    const w0Total = row0.totalW * scale - gap * Math.max(0, topAspects.length - 1) * (scale - 1)
    let x0 = -(row0.items.reduce((s, it) => s + it.w * scale, 0) + gap * Math.max(0, topAspects.length - 1)) * 0.5
    for (const it of row0.items) {
      const w = it.w * scale
      const h = h0
      slots.push({ x: x0 + w * 0.5, y: topY - h * 0.5, w, h, radius: Math.min(rBase, Math.min(w, h) * 0.08) })
      x0 += w + gap
    }

    let x1 = -(row1.items.reduce((s, it) => s + it.w * scale, 0) + gap * Math.max(0, botAspects.length - 1)) * 0.5
    for (const it of row1.items) {
      const w = it.w * scale
      const h = h1
      slots.push({ x: x1 + w * 0.5, y: topY - h0 - gap - h * 0.5, w, h, radius: Math.min(rBase, Math.min(w, h) * 0.08) })
      x1 += w + gap
    }
    void w0Total
    return slots
  }

  if (count === 3) {
    // Compare 1-left + 2-stacked-right vs 2-top + 1-bottom and pick whichever gives larger total area
    const a0 = getAspect(0)
    const a1 = getAspect(1)
    const a2 = getAspect(2)

    // Option A: 1 left, 2 stacked right
    const rightInvSum = (1 / a1) + (1 / a2)
    // With shared right width wR: hR_total = wR * rightInvSum + gap <= areaH => wR_max = (areaH - gap) / rightInvSum
    // And left card at height areaH has wL = areaH * a0; wL + gap + wR <= areaW
    const s = Math.min(1, (areaW - gap) / (areaH * a0 + (areaH - gap) / rightInvSum))
    const hL = areaH * s
    const wL = hL * a0
    const wR = Math.min((areaW - gap - wL), (areaH - gap) / rightInvSum)
    const h1 = wR / a1
    const h2 = wR / a2
    const areaA = wL * hL + wR * h1 + wR * h2

    const twoRowSlots = buildTwoRow(2)
    const areaB = twoRowSlots.reduce((sum, sl) => sum + sl.w * sl.h, 0)

    if (areaA >= areaB && wR > 0.1 && h1 > 0.1 && h2 > 0.1) {
      const totalW = wL + gap + wR
      const rightH = h1 + gap + h2
      const leftX = -totalW * 0.5
      const rightX = leftX + wL + gap
      const rightTopY = rightH * 0.5
      return [
        { x: leftX + wL * 0.5, y: 0, w: wL, h: hL, radius: Math.min(rBase, Math.min(wL, hL) * 0.08) },
        { x: rightX + wR * 0.5, y: rightTopY - h1 * 0.5, w: wR, h: h1, radius: Math.min(rBase, Math.min(wR, h1) * 0.08) },
        { x: rightX + wR * 0.5, y: rightTopY - h1 - gap - h2 * 0.5, w: wR, h: h2, radius: Math.min(rBase, Math.min(wR, h2) * 0.08) },
      ]
    }
    return twoRowSlots
  }

  return buildTwoRow(Math.ceil(count / 2))
}

function computeDockSlots(count, slideW, slideH) {
  const marginR = slideW * 0.045
  const marginB = slideH * 0.075
  const tileSize = Math.min(slideH * 0.115, (slideW * 0.38) / Math.max(1, count))
  const tileGap = tileSize * 0.22
  const radius = tileSize * 0.22
  const rightEdge = slideW * 0.5 - marginR
  const centerY = -slideH * 0.5 + marginB + tileSize * 0.5
  const totalW = count * tileSize + Math.max(0, count - 1) * tileGap
  const startX = rightEdge - totalW + tileSize * 0.5

  const slots = []
  for (let i = 0; i < count; i++) {
    slots.push({
      x: startX + i * (tileSize + tileGap),
      y: centerY,
      w: tileSize,
      h: tileSize,
      radius,
    })
  }
  return { slots, tileSize, centerY, rightEdge }
}

function createDockCaptionTexture(count, renderer) {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 96
  const ctx = canvas.getContext('2d')
  ctx.clearRect(0, 0, 512, 96)

  const label = `${count} ATTACHED VISUAL${count === 1 ? '' : 'S'}  →`
  ctx.font = '600 24px "Segoe UI", system-ui, -apple-system, sans-serif'
  ctx.textAlign = 'right'
  ctx.textBaseline = 'middle'
  ctx.shadowColor = 'rgba(4, 8, 16, 0.72)'
  ctx.shadowBlur = 12
  ctx.shadowOffsetX = 3
  ctx.shadowOffsetY = 4
  ctx.fillStyle = 'rgba(226, 236, 248, 0.92)'
  ctx.fillText(label, 496, 48)

  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.anisotropy = renderer ? renderer.capabilities.getMaxAnisotropy() : 8
  return texture
}

function createCardTextureFromImage(img, renderer) {
  const texture = new THREE.Texture(img)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.generateMipmaps = true
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.anisotropy = renderer ? renderer.capabilities.getMaxAnisotropy() : 8
  texture.needsUpdate = true
  return texture
}

// =========================================================================
// PUBLIC FACTORY: createSlideFloatingCards (Zero Mouse Interactions)
// =========================================================================

export function createSlideFloatingCards(panel, { renderer, onTextureUpload } = {}) {
  const { entry, mesh } = panel
  const attachments = getAttachedImagesForSlide(entry)
  if (!attachments.length) return null

  const root = new THREE.Group()
  root.name = `slide-${entry.n}-floating-cards`
  mesh.add(root)

  const scrimMat = new THREE.ShaderMaterial({
    vertexShader: CARD_VERTEX_SHADER,
    fragmentShader: SCRIM_FRAGMENT_SHADER,
    uniforms: { uOpacity: { value: 0 } },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
  })
  const scrimMesh = new THREE.Mesh(new THREE.PlaneGeometry(entry.w, entry.h), scrimMat)
  scrimMesh.position.z = 0.018
  scrimMesh.renderOrder = 2
  scrimMesh.visible = false
  root.add(scrimMesh)

  const dockInfo = computeDockSlots(attachments.length, entry.w, entry.h)
  const collageSlots = computeCollageSlots(attachments.length, entry.w, entry.h)

  const captionTex = createDockCaptionTexture(attachments.length, renderer)
  if (onTextureUpload) captionTex.onUpdate = () => onTextureUpload(`slide ${entry.n} dock caption`)
  const captionMat = new THREE.MeshBasicMaterial({
    map: captionTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.92,
    side: THREE.DoubleSide,
    fog: false,
  })
  const captionH = entry.h * 0.055
  const captionW = captionH * (512 / 96)
  const captionMesh = new THREE.Mesh(new THREE.PlaneGeometry(captionW, captionH), captionMat)
  captionMesh.position.set(
    dockInfo.rightEdge - captionW * 0.5,
    dockInfo.centerY + dockInfo.tileSize * 0.5 + captionH * 0.72,
    0.032,
  )
  captionMesh.renderOrder = 4
  root.add(captionMesh)

  const cards = []
  const scaleRef = entry.w / 5.5

  attachments.forEach((att, idx) => {
    const dock = dockInfo.slots[idx]
    const collage = collageSlots[idx]

    const cardMat = new THREE.ShaderMaterial({
      vertexShader: CARD_VERTEX_SHADER,
      fragmentShader: CARD_FRAGMENT_SHADER,
      uniforms: {
        uMap: { value: null },
        uHasMap: { value: 0 },
        uSize: { value: new THREE.Vector2(dock.w, dock.h) },
        uRadius: { value: dock.radius },
        uImageAspect: { value: 1.0 },
        uOpacity: { value: 1.0 },
        uSweepProgress: { value: -1.0 },
        uRimBoost: { value: idx < 2 ? 1.0 : 0.0 },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
    })

    const cardMesh = new THREE.Mesh(_cardGeometry, cardMat)
    cardMesh.renderOrder = 6 + idx
    cardMesh.position.set(dock.x, dock.y, 0.048 * scaleRef)
    cardMesh.scale.set(dock.w, dock.h, 1)
    root.add(cardMesh)

    const shadowMat = new THREE.ShaderMaterial({
      vertexShader: CARD_VERTEX_SHADER,
      fragmentShader: SHADOW_FRAGMENT_SHADER,
      uniforms: {
        uSize: { value: new THREE.Vector2(dock.w, dock.h) },
        uRadius: { value: dock.radius },
        uSoftness: { value: 0.045 * scaleRef },
        uOpacity: { value: 0.72 },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
    })
    const shadowMesh = new THREE.Mesh(_cardGeometry, shadowMat)
    shadowMesh.renderOrder = 3
    shadowMesh.position.set(dock.x + 0.036 * scaleRef, dock.y - 0.046 * scaleRef, 0.022)
    root.add(shadowMesh)

    const cardState = {
      index: idx,
      attachment: att,
      cardMesh,
      cardMat,
      shadowMesh,
      shadowMat,
      dock,
      collage,
      texture: null,
      imageAspect: 1.0,
      eased: 0,
      startEased: 0,
      floatDur: FLOAT_DURATIONS[idx % FLOAT_DURATIONS.length],
      floatPhase: FLOAT_PHASES[idx % FLOAT_PHASES.length],
      sweepDur: SWEEP_DURATIONS[idx % SWEEP_DURATIONS.length],
      sweepDelay: SWEEP_DELAYS[idx % SWEEP_DELAYS.length],
    }

    const applyLoadedImage = (img) => {
      if (!img || !img.naturalWidth || !img.naturalHeight) return
      const tex = createCardTextureFromImage(img, renderer)
      if (cardState.texture) cardState.texture.dispose()
      cardState.texture = tex
      cardState.imageAspect = img.naturalWidth / img.naturalHeight
      cardMat.uniforms.uMap.value = tex
      cardMat.uniforms.uHasMap.value = 1.0
      cardMat.uniforms.uImageAspect.value = cardState.imageAspect
      updateLayoutSizes()
    }

    if (att.url) {
      const img = new Image()
      img.onload = () => applyLoadedImage(img)
      img.src = att.url
    } else if (att.assetId) {
      const cached = getCachedImage(att.assetId)
      if (cached) applyLoadedImage(cached)
      else loadImageAsset(att.assetId, (_id, img) => applyLoadedImage(img))
    }

    cards.push(cardState)
  })

  let expanded = false
  let animElapsed = 0
  let animActive = false
  let animDirection = 0
  let slideFadeAlpha = 1
  let isPresent = false

  function setExpanded(nextExpanded, { instant = false } = {}) {
    const target = Boolean(nextExpanded)
    if (expanded === target && !instant) return
    expanded = target
    if (instant) {
      animActive = false
      animDirection = 0
      animElapsed = 0
      const p = expanded ? 1 : 0
      for (const c of cards) {
        c.eased = p
        c.startEased = p
      }
      return
    }
    animActive = true
    animDirection = expanded ? 1 : -1
    animElapsed = 0
    for (const c of cards) {
      c.startEased = c.eased
    }
  }

  function updateLayoutSizes() {
    const nextDock = computeDockSlots(attachments.length, entry.w, entry.h)
    const nextCollage = computeCollageSlots(
      attachments.length,
      entry.w,
      entry.h,
      cards.map((c) => c.imageAspect),
    )
    scrimMesh.geometry.dispose()
    scrimMesh.geometry = new THREE.PlaneGeometry(entry.w, entry.h)
    const ch = entry.h * 0.055
    const cw = ch * (512 / 96)
    captionMesh.geometry.dispose()
    captionMesh.geometry = new THREE.PlaneGeometry(cw, ch)
    captionMesh.position.set(
      nextDock.rightEdge - cw * 0.5,
      nextDock.centerY + nextDock.tileSize * 0.5 + ch * 0.72,
      0.032,
    )
    cards.forEach((c, i) => {
      c.dock = nextDock.slots[i]
      c.collage = nextCollage[i]
    })
  }

  function update(dt, t, presentMode, panelFadeOpacity) {
    isPresent = presentMode
    slideFadeAlpha = panelFadeOpacity
    root.visible = isPresent && slideFadeAlpha > 0.002
    if (!root.visible) return 0

    if (animActive) {
      animElapsed += Math.max(0, dt)
      let allDone = true
      const count = cards.length
      const endTarget = animDirection > 0 ? 1 : 0
      for (let i = 0; i < count; i++) {
        const c = cards[i]
        const delay = animDirection > 0
          ? i * FORWARD_STAGGER
          : (count - 1 - i) * COLLAPSE_STAGGER
        const localT = Math.max(0, Math.min(1, (animElapsed - delay) / TRANSITION_DURATION))
        const easedT = sampleExpoEaseOut(localT)
        c.eased = THREE.MathUtils.lerp(c.startEased, endTarget, easedT)
        if (localT < 1) allDone = false
      }
      if (allDone) animActive = false
    }

    let avgEased = 0
    for (let i = 0; i < cards.length; i++) {
      avgEased += cards[i].eased
    }
    avgEased /= cards.length

    scrimMesh.visible = avgEased > 0.002
    scrimMat.uniforms.uOpacity.value = avgEased * slideFadeAlpha

    const captionOpacity = Math.max(0, 1 - avgEased * 2.2) * 0.92 * slideFadeAlpha
    captionMesh.visible = captionOpacity > 0.005
    captionMat.opacity = captionOpacity
    captionMesh.position.z = 0.032
    captionMesh.position.y = dockInfo.centerY + dockInfo.tileSize * 0.5 + (entry.h * 0.055) * 0.72 - avgEased * 0.03

    for (let i = 0; i < cards.length; i++) {
      const c = cards[i]
      const eased = c.eased

      const w = THREE.MathUtils.lerp(c.dock.w, c.collage.w, eased)
      const h = THREE.MathUtils.lerp(c.dock.h, c.collage.h, eased)
      const r = THREE.MathUtils.lerp(c.dock.radius, c.collage.radius, eased)
      const x = THREE.MathUtils.lerp(c.dock.x, c.collage.x, eased)
      const y = THREE.MathUtils.lerp(c.dock.y, c.collage.y, eased)

      // Physical +Z separation in front of the slide plane (z = 0) + flight arc
      const dockZ = 0.048 * scaleRef
      const collageZ = (0.34 + (i % 5) * 0.035) * scaleRef
      const flightArcZ = Math.sin(eased * Math.PI) * 0.08 * scaleRef
      const baseZ = THREE.MathUtils.lerp(dockZ, collageZ, eased) + flightArcZ

      // Organic idle levitation matching neo-tactile-slide.html
      const phase = ((t - c.floatPhase) / c.floatDur) * Math.PI * 2
      const idleWave = Math.sin(phase)
      const idleTilt = Math.cos(phase) * 0.015

      const floatAmpY = THREE.MathUtils.lerp(0.022, 0.064, eased) * scaleRef
      const floatAmpZ = THREE.MathUtils.lerp(0.014, 0.048, eased) * scaleRef

      const finalY = y + idleWave * floatAmpY
      const finalZ = baseZ + idleWave * floatAmpZ
      const flightTiltX = -Math.sin(eased * Math.PI) * 0.04

      c.cardMesh.position.set(x, finalY, finalZ)
      c.cardMesh.scale.set(w, h, 1)
      c.cardMesh.rotation.set(idleWave * 0.018 + flightTiltX, -idleWave * 0.016, idleTilt)
      c.cardMesh.renderOrder = 6 + i

      c.cardMat.uniforms.uSize.value.set(w, h)
      c.cardMat.uniforms.uRadius.value = r
      c.cardMat.uniforms.uOpacity.value = slideFadeAlpha

      // Periodic diagonal specular light sweep (sweeps during last 50% of cycle)
      const cycle = (((t + c.sweepDelay) % c.sweepDur) + c.sweepDur) % c.sweepDur / c.sweepDur
      c.cardMat.uniforms.uSweepProgress.value = cycle >= 0.50 ? (cycle - 0.50) / 0.50 : -1.0

      // Counter-phase cast shadow on the frosted glass plane (z = 0.022)
      const heightRatio = (finalZ - dockZ) / Math.max(0.001, collageZ - dockZ)
      const shadowOffsetX = (0.036 + 0.115 * heightRatio + idleWave * 0.042) * scaleRef
      const shadowOffsetY = -(0.046 + 0.155 * heightRatio + idleWave * 0.052) * scaleRef
      const shadowSoftness = (0.048 + 0.125 * heightRatio + idleWave * 0.030) * scaleRef
      const shadowScale = Math.max(0.84, 0.96 - 0.05 * idleWave)
      const shadowOpacity = Math.max(0.24, (0.74 - 0.22 * idleWave) * slideFadeAlpha)

      c.shadowMesh.position.set(x + shadowOffsetX, y + shadowOffsetY, 0.022)
      c.shadowMesh.scale.set(
        w * shadowScale + shadowSoftness * 4.4,
        h * shadowScale + shadowSoftness * 4.4,
        1,
      )
      c.shadowMat.uniforms.uSize.value.set(w * shadowScale, h * shadowScale)
      c.shadowMat.uniforms.uRadius.value = r * shadowScale
      c.shadowMat.uniforms.uSoftness.value = shadowSoftness
      c.shadowMat.uniforms.uOpacity.value = shadowOpacity
    }

    return avgEased
  }

  function dispose() {
    mesh.remove(root)
    scrimMesh.geometry.dispose()
    scrimMat.dispose()
    captionMesh.geometry.dispose()
    captionMat.dispose()
    captionTex.dispose()
    for (const c of cards) {
      c.cardMat.dispose()
      c.shadowMat.dispose()
      if (c.texture) c.texture.dispose()
    }
  }

  return {
    get count() {
      return cards.length
    },
    isExpanded: () => expanded,
    isAnimating: () => animActive,
    setExpanded,
    update,
    updateLayoutSizes,
    getFocusZOffset: () => (expanded ? 0.34 * scaleRef : 0),
    dispose,
  }
}
