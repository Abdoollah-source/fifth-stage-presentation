import * as THREE from 'three'
import { TransformControls } from 'three/addons/controls/TransformControls.js'
import { enableScrub } from './scrub.js'
import { renderSlideToCanvas, slideFontReady } from './slide-renderer.js'
import { getAttachedImagesForSlide, loadImageAsset } from './asset-store.js'
import { applyPresentationBackgroundStyle, hasSlideCustomAppearance } from './slide-store.js'
import {
  createSlideFloatingCards,
} from './floating-cards.js'

// Reusable math objects (no per-frame allocations)
const _raycaster = new THREE.Raycaster()
const _pointer = new THREE.Vector2()
const _tempNormal = new THREE.Vector3()
const _tempPos = new THREE.Vector3()
const _tempTarget = new THREE.Vector3()
const _tempUp = new THREE.Vector3()
const _fadeCameraPosition = new THREE.Vector3()
const _fadeCameraTarget = new THREE.Vector3()
const _fadeTargetNdc = new THREE.Vector3()
const _fadePanelPosition = new THREE.Vector3()
const _fadePanelNdc = new THREE.Vector3()
const PANEL_CORNER_RATIO = 0.025
let contactShadowTexture = null

function getContactShadowTexture(renderer) {
  if (contactShadowTexture) return contactShadowTexture
  const canvas = document.createElement('canvas')
  canvas.width = 128
  canvas.height = 128
  const ctx = canvas.getContext('2d')
  const gradient = ctx.createRadialGradient(64, 64, 4, 64, 64, 62)
  gradient.addColorStop(0, 'rgba(23, 19, 17, 0.24)')
  gradient.addColorStop(0.45, 'rgba(23, 19, 17, 0.12)')
  gradient.addColorStop(1, 'rgba(23, 19, 17, 0)')
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, 128, 128)
  contactShadowTexture = new THREE.CanvasTexture(canvas)
  contactShadowTexture.colorSpace = THREE.SRGBColorSpace
  contactShadowTexture.minFilter = THREE.LinearMipmapLinearFilter
  contactShadowTexture.magFilter = THREE.LinearFilter
  contactShadowTexture.generateMipmaps = true
  contactShadowTexture.anisotropy = renderer ? renderer.capabilities.getMaxAnisotropy() : 1
  return contactShadowTexture
}

function setBoxCorner(out, bounds, index) {
  return out.set(
    index & 1 ? bounds.max.x : bounds.min.x,
    index & 2 ? bounds.max.y : bounds.min.y,
    index & 4 ? bounds.max.z : bounds.min.z,
  )
}

function createRoundedPanelShape(w, h) {
  const x = -w / 2
  const y = -h / 2
  const radius = Math.min(w, h) * PANEL_CORNER_RATIO
  const shape = new THREE.Shape()
  shape.moveTo(x + radius, y)
  shape.lineTo(x + w - radius, y)
  shape.quadraticCurveTo(x + w, y, x + w, y + radius)
  shape.lineTo(x + w, y + h - radius)
  shape.quadraticCurveTo(x + w, y + h, x + w - radius, y + h)
  shape.lineTo(x + radius, y + h)
  shape.quadraticCurveTo(x, y + h, x, y + h - radius)
  shape.lineTo(x, y + radius)
  shape.quadraticCurveTo(x, y, x + radius, y)
  shape.closePath()
  return shape
}

function createRoundedPanelGeometry(w, h) {
  const shape = createRoundedPanelShape(w, h)
  const geometry = new THREE.ShapeGeometry(shape, 8)
  geometry.computeBoundingBox()
  const positions = geometry.attributes.position
  const uvs = geometry.attributes.uv
  for (let i = 0; i < positions.count; i++) {
    uvs.setXY(i, (positions.getX(i) + w / 2) / w, (positions.getY(i) + h / 2) / h)
  }
  uvs.needsUpdate = true
  const outlineGeometry = new THREE.BufferGeometry().setFromPoints(shape.getPoints(8))
  return { geometry, outlineGeometry }
}

function createPanelNumberTexture(number, w, h, { renderer, onTextureUpload } = {}) {
  const maxDim = 1024
  let cw, ch
  if (w >= h) {
    cw = maxDim
    ch = Math.max(128, Math.round(maxDim * (h / w)))
  } else {
    ch = maxDim
    cw = Math.max(128, Math.round(maxDim * (w / h)))
  }

  const canvas = document.createElement('canvas')
  canvas.width = cw
  canvas.height = ch
  const ctx = canvas.getContext('2d')

  // Dark card background matching FUI theme
  ctx.fillStyle = '#17191b'
  ctx.fillRect(0, 0, cw, ch)

  // Large centered number using project's CSS system font stack
  const fontSize = Math.round(Math.min(cw, ch) * 0.45)
  ctx.font = `bold ${fontSize}px "SF Mono", "Fira Code", ui-monospace, monospace`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = '#f0f0f0'
  ctx.fillText(String(number), cw / 2, ch / 2)

  const texture = new THREE.CanvasTexture(canvas)
  if (onTextureUpload) {
    texture.onUpdate = () => onTextureUpload(`slide ${String(number).padStart(2, '0')} edit-number ${cw}x${ch}`)
  }
  texture.colorSpace = THREE.SRGBColorSpace
  texture.generateMipmaps = true
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.magFilter = THREE.LinearFilter
  const maxAniso = renderer ? renderer.capabilities.getMaxAnisotropy() : 16
  texture.anisotropy = maxAniso
  return texture
}

function createCornerNumberTexture(number, { renderer, onTextureUpload } = {}) {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 128
  const ctx = canvas.getContext('2d')
  ctx.font = '600 44px "Segoe UI", system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const numText = String(number).padStart(2, '0')
  ctx.fillStyle = '#000000'
  ctx.fillText(numText, 61, 65)

  const texture = new THREE.CanvasTexture(canvas)
  if (onTextureUpload) {
    texture.onUpdate = () => onTextureUpload(`slide ${String(number).padStart(2, '0')} corner-number 256x128`)
  }
  texture.colorSpace = THREE.SRGBColorSpace
  texture.generateMipmaps = true
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.anisotropy = renderer ? renderer.capabilities.getMaxAnisotropy() : 16
  return texture
}

function layoutCornerNumber(mesh, entry) {
  const height = entry.h * 0.04
  const width = height * 2.0
  mesh.scale.set(width, height, 1)
  mesh.position.set(-entry.w * 0.5 + entry.w * 0.035 + width * 0.5,
    entry.h * 0.5 - entry.h * 0.045 - height * 0.5, 0.025)
}

function createSlideTextTexture(entry, w, h, { sharpness = 1.0, longSideTarget: requestedLongSide = null, renderer, paperOnly = false, backgroundOnly = false, contentOnly = false, transmissionOnly = false, blurPx = 0, onTextureUpload = null, onTextureRefresh = null } = {}) {
  // Use at least 2048 pixels on the long side as required
  const baseDim = paperOnly ? 1024 : blurPx > 0 ? 1024 : 2048
  const longSideTarget = requestedLongSide == null
    ? Math.max(baseDim, Math.round(baseDim * (sharpness || 1.0)))
    : Math.max(256, Math.round(requestedLongSide))
  const canvas = document.createElement('canvas')
  const texture = new THREE.CanvasTexture(canvas)
  const slideLabel = `slide ${String(entry.n).padStart(2, '0')}`
  const textureKind = transmissionOnly ? 'transmission' : paperOnly ? 'paper tint' : backgroundOnly ? 'background' : blurPx > 0 ? 'blurred content' : contentOnly ? 'content text' : 'full slide'
  if (onTextureUpload) {
    texture.onUpdate = () => onTextureUpload(`${slideLabel} ${textureKind} ${canvas.width}x${canvas.height}`)
  }
  texture.colorSpace = transmissionOnly ? THREE.NoColorSpace : THREE.SRGBColorSpace
  texture.generateMipmaps = true
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.magFilter = THREE.LinearFilter
  const maxAniso = renderer ? renderer.capabilities.getMaxAnisotropy() : 16
  texture.anisotropy = maxAniso

  renderSlideToCanvas(canvas, entry, w, h, {
    longSideTarget,
    paperOnly,
    backgroundOnly,
    contentOnly,
    transmissionOnly,
    blurPx,
    onImageReady: () => {
      onTextureRefresh?.(`${slideLabel} ${textureKind} canvas redraw`)
      renderSlideToCanvas(canvas, entry, w, h, { longSideTarget, paperOnly, backgroundOnly, contentOnly, transmissionOnly, blurPx })
      texture.needsUpdate = true
    },
  })
  return texture
}

export function createSlidePanels({
  slides,
  terrain,
  camera,
  homePos,
  scene,
  renderer,
  controls,
  flyTo,
  initialBrightness = 1.25,
  initialSharpness = 1.0,
  onSlidesChange = () => {},
  onTextureUpload = null,
  onTextureRefresh = null,
  isCameraMoving = () => false,
}) {
  const group = new THREE.Group()
  const panels = []
  let currentMode = 'edit'
  const defaultPose = {
    position: new THREE.Vector3(),
    target: new THREE.Vector3(),
    up: new THREE.Vector3(),
  }
  let selectedPanelIndex = -1
  let hasUnsavedChanges = false
  let currentBrightness = initialBrightness
  let currentSharpness = initialSharpness
  let pendingTextureRefresh = false
  let fadeWasEnabled = true
  let qualityRequestId = 0
  let qualityCenterIndex = -1
  let qualityCleanupTimer = 0
  let qualityPrepareTimer = 0

  function markSlidesChanged() {
    hasUnsavedChanges = true
    onSlidesChange(slides, selectedPanelIndex)
  }

  // Setup TransformControls
  const transformControls = new TransformControls(camera, renderer.domElement)
  transformControls.size = 0.8
  const tcHelper = transformControls.getHelper()
  if (scene) {
    scene.add(tcHelper)
  }

  let isGizmoDragging = false
  transformControls.addEventListener('dragging-changed', (event) => {
    isGizmoDragging = event.value
    if (controls) {
      controls.enabled = !event.value
    }
  })

  // Sync orientation according to specifications:
  // Euler order 'YXZ': rotY = yaw (vertical), rotX = pitch, rotZ = roll
  function updateFacing(mesh, entry, index) {
    mesh.rotation.order = 'YXZ'
    if (entry.rotX !== undefined || entry.rotY !== undefined || entry.rotZ !== undefined) {
      const rx = THREE.MathUtils.degToRad(entry.rotX || 0)
      const ry = THREE.MathUtils.degToRad(entry.rotY || 0)
      const rz = THREE.MathUtils.degToRad(entry.rotZ || 0)
      mesh.rotation.set(rx, ry, rz, 'YXZ')
    } else if (entry.yaw !== undefined && entry.yaw !== null) {
      mesh.rotation.set(0, THREE.MathUtils.degToRad(entry.yaw), 0, 'YXZ')
      entry.rotX = 0
      entry.rotY = entry.yaw
      entry.rotZ = 0
    } else {
      let targetX, targetZ
      if (index === 0) {
        targetX = homePos ? homePos.x : 0
        targetZ = homePos ? homePos.z : 19
      } else {
        targetX = slides[index - 1].x
        targetZ = slides[index - 1].z
      }
      mesh.lookAt(targetX, mesh.position.y, targetZ)
      mesh.rotation.reorder('YXZ')
      entry.rotX = 0
      entry.rotY = Number(THREE.MathUtils.radToDeg(mesh.rotation.y).toFixed(2)) || 0
      entry.rotZ = 0
    }
  }

  let blankContentTexture = null
  const glassLayerCache = new Map()
  function getPresentationLayers(entry, w, h) {
    const style = entry.style || {}
    const cacheKey = JSON.stringify([
      Number(entry.n) === 1,
      Number((w / h).toFixed(4)),
      style.bgType, style.bgColor, style.bgColor2, style.bgAngle, style.bgFadeEnabled,
      style.bgFadeColor, style.bgFadeAngle, style.bgFadeStartOpacity, style.bgFadeEndOpacity,
      style.bgImageId, style.bgImageFit, style.bgImageOpacity, style.bgOverlayColor, style.bgOverlayOpacity,
      style.bgAlphaEnabled, style.bgAlphaAngle, style.bgAlphaMidpoint,
      style.bgAlphaStartOpacity, style.bgAlphaMidOpacity, style.bgAlphaEndOpacity,
      style.paperGrain, style.contourLines,
    ])
    let layers = glassLayerCache.get(cacheKey)
    if (!layers) {
      layers = {
        tint: createSlideTextTexture(entry, w, h, { sharpness: 2, renderer, paperOnly: true, onTextureUpload, onTextureRefresh }),
      }
      glassLayerCache.set(cacheKey, layers)
    }
    if (!blankContentTexture) {
      blankContentTexture = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1, THREE.RGBAFormat)
      if (onTextureUpload) blankContentTexture.onUpdate = () => onTextureUpload('shared blank content 1x1')
      blankContentTexture.needsUpdate = true
    }
    const hasContent = Boolean(entry.title || entry.subtitle || entry.body)
      || (Array.isArray(entry.bullets) && entry.bullets.length > 0)
      || (Array.isArray(entry.elements) && entry.elements.length > 0)
    return {
      ...layers,
      content: hasContent
        ? createSlideTextTexture(entry, w, h, { longSideTarget: 768, renderer, contentOnly: true, onTextureUpload, onTextureRefresh })
        : blankContentTexture,
      blurredContent: hasContent
        ? createSlideTextTexture(entry, w, h, { sharpness: 0.5, renderer, contentOnly: true, blurPx: 16, onTextureUpload, onTextureRefresh })
        : blankContentTexture,
    }
  }
  function updateContactShadow(shadow, entry) {
    const groundY = terrain.sample(entry.x, entry.z)
    // Offset slightly down-right (+X, +Z) to match upper-left key light
    shadow.position.set(entry.x + entry.w * 0.06, groundY + 0.035, entry.z + entry.w * 0.05)
    shadow.scale.set(entry.w * 1.36, entry.w * 0.52, 1)
  }

  function refreshPanelTextures(p) {
    p.editTexture.dispose()
    p.editTexture = createPanelNumberTexture(p.entry.n, p.entry.w, p.entry.h, { renderer, onTextureUpload })
    p.material.map = p.editTexture
    renderer.initTexture(p.editTexture)
    if (p.presentContentTexture !== blankContentTexture) p.presentContentTexture.dispose()
    p.fullContentTexture?.dispose()
    p.fullContentTexture = null
    p.fullContentReady = false
    if (p.presentBlurredTexture && p.presentBlurredTexture !== blankContentTexture) p.presentBlurredTexture.dispose()
    const presentLayers = getPresentationLayers(p.entry, p.entry.w, p.entry.h)
    p.presentTexture = presentLayers.tint
    p.presentContentTexture = presentLayers.content
    p.presentBlurredTexture = presentLayers.blurredContent
    p.glassMaterial.map = presentLayers.tint
    p.glassMaterial.needsUpdate = true
    p.tintMaterial.map = presentLayers.tint
    p.contentMaterial.map = presentLayers.content
    p.contentMaterial.needsUpdate = true
    if (p.blurredContentMaterial) {
      p.blurredContentMaterial.map = presentLayers.blurredContent
      p.blurredContentMaterial.needsUpdate = true
    }
    renderer.initTexture(presentLayers.tint)
    if (presentLayers.content !== blankContentTexture) renderer.initTexture(presentLayers.content)
    if (presentLayers.blurredContent !== blankContentTexture) renderer.initTexture(presentLayers.blurredContent)
    p.pendingTextureRefresh = false
  }

  function disposeFullContent(p) {
    p.fullContentReady = false
    if (!p.fullContentTexture) return
    if (p.contentMaterial.map === p.fullContentTexture) {
      p.contentMaterial.map = p.presentContentTexture
      p.contentMaterial.needsUpdate = true
    }
    p.fullContentTexture.dispose()
    p.fullContentTexture = null
    p.fullContentReady = false
  }

  function getSlideImageIds(entry) {
    const ids = new Set()
    if (entry?.style?.bgImageId) ids.add(entry.style.bgImageId)
    for (const image of getAttachedImagesForSlide(entry)) {
      if (image.assetId) ids.add(image.assetId)
    }
    for (const element of entry?.elements || []) {
      if (element?.type === 'image' && element.assetId) ids.add(element.assetId)
    }
    return [...ids]
  }

  async function prepareFullContent(p, requestId) {
    const imageIds = getSlideImageIds(p.entry)
    await Promise.all([slideFontReady, ...imageIds.map((id) => loadImageAsset(id))])
      if (requestId !== qualityRequestId || !p.presentationVisible || p.fullContentTexture || p.fullContentReady) return

    const hasContent = Boolean(p.entry.title || p.entry.subtitle || p.entry.body)
      || (Array.isArray(p.entry.bullets) && p.entry.bullets.length > 0)
      || (Array.isArray(p.entry.elements) && p.entry.elements.length > 0)
    if (!hasContent) {
      p.fullContentReady = true
      return
    }

    const fullContent = createSlideTextTexture(p.entry, p.entry.w, p.entry.h, {
      longSideTarget: Math.max(2048, Math.round(2048 * (currentSharpness || 1))),
      renderer,
      contentOnly: true,
      onTextureUpload,
      onTextureRefresh,
    })
    p.fullContentTexture = fullContent
    renderer.initTexture(fullContent)
    p.contentMaterial.map = fullContent
    p.contentMaterial.needsUpdate = true
    p.fullContentReady = true
  }

  // In the intro/outro, show the whole deck as lightweight previews. At a
  // slide, keep only its immediate neighbors and prepare those at full size.
  function setResolutionWindow(centerIndex = -1, showAllPreviews = true) {
    const requestId = ++qualityRequestId
    qualityCenterIndex = centerIndex
    const previewMode = centerIndex < 0 || centerIndex >= panels.length
    const wanted = new Set()
    if (!previewMode) {
      for (let i = Math.max(0, centerIndex - 1); i <= Math.min(panels.length - 1, centerIndex + 1); i++) wanted.add(i)
    }

    panels.forEach((p, i) => {
      const visible = previewMode ? showAllPreviews : wanted.has(i)
      p.presentationVisible = visible
      p.mesh.visible = currentMode !== 'present' || visible
      p.shadow.visible = currentMode !== 'present' || visible
      if (visible) {
        p.fadeOpacity = 1
        p.fadeHold = 0
      }
    })

    clearTimeout(qualityPrepareTimer)
    if (previewMode) {
      clearTimeout(qualityCleanupTimer)
      qualityCleanupTimer = 0
      panels.forEach(disposeFullContent)
      return
    }
    const priority = [centerIndex, centerIndex - 1, centerIndex + 1]
      .filter((i) => wanted.has(i))
    const prepareNext = async (position = 0) => {
      if (requestId !== qualityRequestId || position >= priority.length) return
      const panel = panels[priority[position]]
      if (panel && !panel.fullContentTexture && !panel.fullContentReady) await prepareFullContent(panel, requestId)
      if (requestId !== qualityRequestId) return
      requestAnimationFrame(() => prepareNext(position + 1))
    }
    // Coalesce rapid key presses so intermediate destinations do not each
    // allocate, upload, and immediately discard full-resolution textures.
    if (!qualityCleanupTimer) qualityCleanupTimer = setTimeout(() => {
      qualityCleanupTimer = 0
      const activeCenter = qualityCenterIndex
      panels.forEach((p, i) => {
        const inCurrentWindow = activeCenter >= 0 && activeCenter < panels.length
          && Math.abs(i - activeCenter) <= 1
        if (!inCurrentWindow) disposeFullContent(p)
      })
    }, 140)
    qualityPrepareTimer = setTimeout(() => {
      if (requestId === qualityRequestId) prepareNext()
    }, 45)
  }

  function createSinglePanel(entry, index) {
    const { geometry: geo, outlineGeometry } = createRoundedPanelGeometry(entry.w, entry.h)

    // Edit texture: large centered number
    const editTexture = createPanelNumberTexture(entry.n, entry.w, entry.h, { renderer, onTextureUpload })

    // All panels use paper in presentation mode, including blank panels.
    const presentLayers = getPresentationLayers(entry, entry.w, entry.h)
    const presentTexture = presentLayers.tint

    const mat = new THREE.MeshBasicMaterial({
      map: editTexture,
      side: THREE.DoubleSide,
      fog: false,
      transparent: currentMode !== 'present' || Boolean(entry.style?.bgAlphaEnabled),
      opacity: currentMode === 'present' ? 1.0 : 0.65,
    })
    mat.color.setScalar(currentBrightness)

    const glassMaterial = new THREE.MeshBasicMaterial({
      map: presentTexture,
      side: THREE.DoubleSide,
      fog: false,
      toneMapped: false,
    })
    glassMaterial.color.set(0xffffff)

    const mesh = new THREE.Mesh(geo, mat)
    mesh.rotation.order = 'YXZ'

    const contentMaterial = new THREE.MeshBasicMaterial({
      map: presentLayers.content,
      color: 0xffffff,
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      fog: false,
    })
    contentMaterial.color.setScalar(currentBrightness)
    const contentMesh = new THREE.Mesh(geo, contentMaterial)
    contentMesh.position.z = 0.012
    contentMesh.renderOrder = 2
    contentMesh.visible = currentMode === 'present'
    mesh.add(contentMesh)

    const blurredContentMaterial = new THREE.MeshBasicMaterial({
      map: presentLayers.blurredContent,
      color: 0xffffff,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      fog: false,
    })
    const blurredContentMesh = new THREE.Mesh(geo, blurredContentMaterial)
    blurredContentMesh.position.z = 0.013
    blurredContentMesh.renderOrder = 2
    blurredContentMesh.visible = false
    mesh.add(blurredContentMesh)

    const tintMaterial = new THREE.MeshBasicMaterial({
      map: presentLayers.tint,
      color: 0xffffff,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.64,
      depthWrite: false,
      fog: false,
    })
    tintMaterial.color.setScalar(currentBrightness)
    const tintMesh = new THREE.Mesh(geo, tintMaterial)
    tintMesh.position.z = 0.008
    tintMesh.renderOrder = 1
    tintMesh.visible = false
    mesh.add(tintMesh)

    const numberTexture = createCornerNumberTexture(entry.n, { renderer, onTextureUpload })
    const numberMaterial = new THREE.MeshBasicMaterial({
      map: numberTexture,
      color: 0xffffff,
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
      opacity: 0.72,
      fog: false,
    })
    const numberMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), numberMaterial)
    numberMesh.renderOrder = 3
    layoutCornerNumber(numberMesh, entry)
    mesh.add(numberMesh)

    // Outline for panel
    const outlineMat = new THREE.LineBasicMaterial({
      color: 0xff4d00,
      linewidth: 2,
      fog: false,
      transparent: true,
      opacity: 0.5,
    })
    const outline = new THREE.LineLoop(outlineGeometry, outlineMat)
    outline.visible = currentMode !== 'present'
    mesh.add(outline)

    const shadowMaterial = new THREE.MeshBasicMaterial({
      map: getContactShadowTexture(renderer),
      color: 0xffffff,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
    })
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), shadowMaterial)
    shadow.rotation.x = -Math.PI / 2
    shadow.renderOrder = 0

    // Position: ground-relative vs absolute
    if (entry.yAbsolute === true) {
      const worldY = entry.y !== undefined ? entry.y : (terrain.sample(entry.x, entry.z) + (entry.lift || 3.0))
      entry.y = worldY
      mesh.position.set(entry.x, worldY, entry.z)
    } else {
      const lift = entry.lift !== undefined ? entry.lift : 3.0
      entry.lift = lift
      const groundH = terrain.sample(entry.x, entry.z)
      mesh.position.set(entry.x, groundH + lift, entry.z)
    }

    updateFacing(mesh, entry, index)
    updateContactShadow(shadow, entry)

    const panelObj = {
      entry,
      index,
      mesh,
      shadow,
      material: mat,
      glassMaterial,
      tintMesh,
      tintMaterial,
      contentMesh,
      contentMaterial,
      blurredContentMesh,
      blurredContentMaterial,
      outline,
      editTexture,
      presentTexture,
      presentContentTexture: presentLayers.content,
      fullContentTexture: null,
      fullContentReady: false,
      presentationVisible: true,
      presentBlurredTexture: presentLayers.blurredContent,
      numberMesh,
      numberMaterial,
      numberTexture,
      shadowMaterial,
      fadeOpacity: 1,
      fadeHold: 0,
      recedeFactor: 0,
      floatingCards: null,
    }
    panelObj.floatingCards = createSlideFloatingCards(panelObj, { renderer, onTextureUpload })
    return panelObj
  }

  slides.forEach((entry, index) => {
    const p = createSinglePanel(entry, index)
    panels.push(p)
    group.add(p.shadow)
    group.add(p.mesh)
  })

  if (scene) {
    scene.add(group)
  }

  // --- GUI Sync & State ---
  let fSelected = null
  let guiControllers = {}
  const panelProxy = {
    x: 0,
    y: 0,
    z: 0,
    rotX: 0,
    rotY: 0,
    rotZ: 0,
    w: 8,
    h: 4.5,
    yAbsolute: false,
  }

  function syncGuiFromSelected() {
    if (selectedPanelIndex < 0 || selectedPanelIndex >= panels.length) return
    const p = panels[selectedPanelIndex]
    const entry = p.entry
    const mesh = p.mesh

    panelProxy.x = Number(mesh.position.x.toFixed(2)) || 0
    panelProxy.z = Number(mesh.position.z.toFixed(2)) || 0
    panelProxy.yAbsolute = Boolean(entry.yAbsolute)
    if (entry.yAbsolute) {
      panelProxy.y = Number(mesh.position.y.toFixed(2)) || 0
    } else {
      const groundH = terrain.sample(entry.x, entry.z)
      panelProxy.y = Number((entry.lift !== undefined ? entry.lift : mesh.position.y - groundH).toFixed(2)) || 0
    }
    panelProxy.rotX = Number(THREE.MathUtils.radToDeg(mesh.rotation.x).toFixed(1)) || 0
    panelProxy.rotY = Number(THREE.MathUtils.radToDeg(mesh.rotation.y).toFixed(1)) || 0
    panelProxy.rotZ = Number(THREE.MathUtils.radToDeg(mesh.rotation.z).toFixed(1)) || 0
    panelProxy.w = Number(entry.w) || 8
    panelProxy.h = Number(entry.h) || 4.5

    for (const key of Object.keys(guiControllers)) {
      if (guiControllers[key]) guiControllers[key].updateDisplay()
    }
  }

  function updatePanelGeometry(p) {
    const { geometry, outlineGeometry } = createRoundedPanelGeometry(p.entry.w, p.entry.h)
    p.mesh.geometry.dispose()
    p.mesh.geometry = geometry
    p.contentMesh.geometry = geometry
    p.blurredContentMesh.geometry = geometry
    p.tintMesh.geometry = geometry
    p.floatingCards?.updateLayoutSizes()
    p.outline.geometry.dispose()
    p.outline.geometry = outlineGeometry

    if (isCameraMoving()) {
      p.pendingTextureRefresh = true
      pendingTextureRefresh = true
    }
    else refreshPanelTextures(p)
    p.mesh.material = currentMode === 'present' ? p.glassMaterial : p.material
    p.contentMesh.visible = currentMode === 'present'
    p.material.needsUpdate = true
    layoutCornerNumber(p.numberMesh, p.entry)
    updateContactShadow(p.shadow, p.entry)
  }

  // Write changes from TransformControls back into the slide's data
  transformControls.addEventListener('change', () => {
    if (!transformControls.object || selectedPanelIndex < 0) return
    const p = panels[selectedPanelIndex]
    if (!p || p.mesh !== transformControls.object) return

    const mesh = p.mesh
    const entry = p.entry

    entry.x = Number(mesh.position.x.toFixed(3)) || 0
    entry.z = Number(mesh.position.z.toFixed(3)) || 0
    if (entry.yAbsolute) {
      entry.y = Number(mesh.position.y.toFixed(3)) || 0
    } else {
      const groundH = terrain.sample(entry.x, entry.z)
      entry.lift = Number((mesh.position.y - groundH).toFixed(3)) || 0
    }

    entry.rotX = Number(THREE.MathUtils.radToDeg(mesh.rotation.x).toFixed(2)) || 0
    entry.rotY = Number(THREE.MathUtils.radToDeg(mesh.rotation.y).toFixed(2)) || 0
    entry.rotZ = Number(THREE.MathUtils.radToDeg(mesh.rotation.z).toFixed(2)) || 0

    updateContactShadow(p.shadow, entry)
    syncGuiFromSelected()
    markSlidesChanged()
  })

  function selectPanel(index) {
    if (index < 0 || index >= panels.length) return
    if (selectedPanelIndex >= 0 && selectedPanelIndex < panels.length) {
      // Restore previous panel outline
      panels[selectedPanelIndex].outline.material.color.set(0xff4d00)
      panels[selectedPanelIndex].outline.material.opacity = 0.5
    }

    selectedPanelIndex = index
    const p = panels[selectedPanelIndex]
    // Brighter outline for selected panel
    p.outline.material.color.set(0xffffff)
    p.outline.material.opacity = 1.0

    transformControls.attach(p.mesh)
    if (fSelected) {
      fSelected.show(true)
      fSelected.open()
      syncGuiFromSelected()
    }
  }

  function deselectPanel() {
    if (selectedPanelIndex >= 0 && selectedPanelIndex < panels.length) {
      panels[selectedPanelIndex].outline.material.color.set(0xff4d00)
      panels[selectedPanelIndex].outline.material.opacity = 0.5
    }
    selectedPanelIndex = -1
    transformControls.detach()
    if (fSelected) {
      fSelected.show(false)
    }
  }

  // --- Pointer Click vs Orbit Drag (4px threshold) ---
  let downX = 0
  let downY = 0
  let isGizmoPointerDown = false

  function onPointerDown(e) {
    if (currentMode === 'present') return
    if (e.button !== 0) return
    downX = e.clientX
    downY = e.clientY
    isGizmoPointerDown = isGizmoDragging || transformControls.axis !== null
  }

  function onPointerUp(e) {
    if (currentMode === 'present') return
    if (e.button !== 0) return
    if (isGizmoPointerDown || isGizmoDragging) {
      isGizmoPointerDown = false
      return
    }

    const dist = Math.hypot(e.clientX - downX, e.clientY - downY)
    if (dist > 4) {
      // Orbit drag: ignore
      return
    }

    // Distinguish click on empty space vs click on panel
    const rect = renderer.domElement.getBoundingClientRect()
    _pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1
    _pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1
    _raycaster.setFromCamera(_pointer, camera)

    const meshes = panels.map((p) => p.mesh)
    const hits = _raycaster.intersectObjects(meshes, false)

    if (hits.length > 0) {
      const hitObj = hits[0].object
      const hitIndex = panels.findIndex((p) => p.mesh === hitObj)
      if (hitIndex !== -1) {
        selectPanel(hitIndex)
      }
    } else {
      deselectPanel()
    }
  }

  renderer.domElement.addEventListener('pointerdown', onPointerDown)
  renderer.domElement.addEventListener('pointerup', onPointerUp)

  // --- Keyboard Shortcuts (G, R, F, Esc) ---
  function onKeyDown(e) {
    if (e.defaultPrevented) return
    const tag = document.activeElement?.tagName
    if (['INPUT', 'SELECT', 'TEXTAREA'].includes(tag)) return

    if (e.key === 'Escape') {
      deselectPanel()
      return
    }

    if (currentMode === 'present') return

    if (e.key === 'g' || e.key === 'G') {
      transformControls.setMode('translate')
      return
    }

    if (e.key === 'r' || e.key === 'R') {
      transformControls.setMode('rotate')
      return
    }

    if (e.key === 'f' || e.key === 'F') {
      if (selectedPanelIndex >= 0) {
        const pose = getPose(selectedPanelIndex)
        if (pose && flyTo) {
          flyTo(pose.position, pose.target)
        }
      }
      return
    }
  }

  window.addEventListener('keydown', onKeyDown)

  // Warn on unsaved changes before page unload
  window.addEventListener('beforeunload', (e) => {
    if (hasUnsavedChanges) {
      e.preventDefault()
      e.returnValue = ''
    }
  })

  // --- Add / Delete / Export Actions ---
  function addPanel() {
    const lastP = panels.length > 0 ? panels[panels.length - 1] : null
    const lastEntry = lastP ? lastP.entry : null

    const n = lastEntry ? lastEntry.n + 1 : 1
    const w = lastEntry ? lastEntry.w : 8
    const h = lastEntry ? lastEntry.h : 4.5
    const lift = lastEntry && lastEntry.lift !== undefined ? lastEntry.lift : 3.0

    const targetPos = controls ? controls.target : new THREE.Vector3(0, 0, 0)
    const x = Number(targetPos.x.toFixed(2)) || 0
    const z = Number(targetPos.z.toFixed(2)) || 0

    // Facing the camera
    const dirX = camera.position.x - x
    const dirZ = camera.position.z - z
    const yawRad = Math.atan2(dirX, dirZ)
    const rotY = Number(THREE.MathUtils.radToDeg(yawRad).toFixed(2)) || 0

    const newEntry = {
      n,
      x,
      z,
      lift,
      w,
      h,
      rotX: 0,
      rotY,
      rotZ: 0,
      yAbsolute: false,
    }

    applyPresentationBackgroundStyle([newEntry])

    slides.push(newEntry)
    const newPanel = createSinglePanel(newEntry, panels.length)
    panels.push(newPanel)
    group.add(newPanel.shadow)
    group.add(newPanel.mesh)

    selectPanel(panels.length - 1)
    markSlidesChanged()
  }

  function deleteLastPanel() {
    if (panels.length === 0) return
    const lastIdx = panels.length - 1
    const p = panels.pop()
    slides.pop()

    if (selectedPanelIndex === lastIdx) {
      deselectPanel()
    } else if (selectedPanelIndex > lastIdx) {
      selectedPanelIndex = -1
      deselectPanel()
    }

    disposeSinglePanel(p)

    markSlidesChanged()
  }

  function exportSlidesJson() {
    const jsonStr = JSON.stringify(slides, null, 2)
    const blob = new Blob([jsonStr], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'slides.json'
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
    hasUnsavedChanges = false
  }

  function copySlidesJson() {
    const jsonStr = JSON.stringify(slides, null, 2)
    navigator.clipboard.writeText(jsonStr).then(() => {
      console.log('Slides JSON copied to clipboard')
    }).catch((err) => {
      console.error('Failed to copy slides JSON:', err)
    })
  }

  // --- Camera Pose (getPose) ---
  function getPose(index, out = null) {
    if (index < 0 || index >= panels.length) return null
    const p = panels[index]
    const entry = p.entry
    const mesh = p.mesh

    const vFovRad = THREE.MathUtils.degToRad(camera.fov)
    const aspect = camera.aspect || window.innerWidth / window.innerHeight

    // Keep a small safety margin while making the slide fill more of the view.
    const dH = entry.h / (2 * Math.tan(vFovRad / 2) * 0.96)
    const dW = entry.w / (2 * Math.tan(vFovRad / 2) * aspect * 0.96)
    const d = Math.max(dH, dW)

    _tempNormal.set(0, 0, 1).applyQuaternion(mesh.quaternion)
    const pose = out || defaultPose
    const position = pose.position
    const target = pose.target
    const up = pose.up
    position.copy(mesh.position).addScaledVector(_tempNormal, d)
    target.copy(mesh.position)

    if (Math.abs(_tempNormal.y) > 0.98) {
      // Panel normal nearly vertical (flat): use panel's own local up vector (0, 1, 0)
      up.set(0, 1, 0).applyQuaternion(mesh.quaternion)
    } else {
      up.set(0, 1, 0)
    }

    if (!out) camera.up.copy(up)

    return pose
  }

  function setMode(mode) {
    currentMode = mode
    const isPresent = mode === 'present'
    if (isPresent) {
      deselectPanel()
      tcHelper.visible = false
      transformControls.enabled = false
    } else {
      tcHelper.visible = true
      transformControls.enabled = true
    }

    panels.forEach((p) => {
      p.mesh.visible = true
      p.outline.visible = !isPresent || Boolean(p.entry.style?.panelBorder)
      p.outline.material.color.set(isPresent ? 0xf4efe6 : 0xff4d00)
      p.outline.material.opacity = isPresent ? 0.14 : 0.5
      const hasAlphaBackground = Boolean(p.entry.style?.bgAlphaEnabled)
      p.contentMesh.visible = isPresent
      p.blurredContentMesh.visible = false
      p.tintMesh.visible = false
      p.material.transparent = !isPresent || hasAlphaBackground
      // Keep panel depth available to the DOF pass so slide text stays in focus.
      p.material.depthWrite = true
      p.fadeOpacity = 1
      p.fadeHold = 0
      p.recedeFactor = 0
      p.contentMesh.scale.set(1, 1, 1)
      p.blurredContentMesh.scale.set(1, 1, 1)
      p.floatingCards?.setExpanded(false, { instant: true })
      p.material.opacity = 0.65
      p.glassMaterial.opacity = 1
      p.glassMaterial.transparent = false
      p.glassMaterial.depthWrite = true
      p.mesh.material = isPresent ? p.glassMaterial : p.material
      p.contentMaterial.opacity = 1
      p.blurredContentMaterial.opacity = 0
      p.tintMaterial.opacity = 0.64
      p.material.needsUpdate = true
      p.numberMaterial.opacity = 0.72
      p.numberMaterial.color.setScalar(currentBrightness)
    })
    setResolutionWindow(-1)
  }

  function updateOcclusionFades(activeCamera, targetIndex, dt, fadeEnabled = true) {
    const isPresent = currentMode === 'present'
    if (!fadeEnabled) {
      if (fadeWasEnabled && isPresent) {
        for (const p of panels) {
          p.fadeOpacity = 1
          p.fadeHold = 0
          p.mesh.visible = !isPresent || p.presentationVisible
          p.shadow.visible = !isPresent || p.presentationVisible
          p.glassMaterial.opacity = 1
          p.glassMaterial.transparent = false
          p.glassMaterial.depthWrite = true
          p.contentMaterial.opacity = 1
          p.tintMaterial.opacity = 0.42
          p.numberMaterial.opacity = 0.72
        }
      }
      fadeWasEnabled = false
      return
    }
    fadeWasEnabled = true
    const targetPanel = isPresent && targetIndex >= 0 && targetIndex < panels.length
      ? panels[targetIndex]
      : null
    let targetDepth = Infinity
    let targetInView = false

    if (targetPanel) {
      _fadeCameraTarget.copy(targetPanel.mesh.position).applyMatrix4(activeCamera.matrixWorldInverse)
      targetDepth = -_fadeCameraTarget.z
      targetPanel.mesh.updateWorldMatrix(true, false)
      const targetBounds = targetPanel.mesh.geometry.boundingBox
      let visibleTargetCorners = 0
      let targetMinX = Infinity
      let targetMinY = Infinity
      let targetMaxX = -Infinity
      let targetMaxY = -Infinity
      for (let corner = 0; corner < 8; corner++) {
        setBoxCorner(_fadePanelPosition, targetBounds, corner).applyMatrix4(targetPanel.mesh.matrixWorld)
        _fadeCameraPosition.copy(_fadePanelPosition).applyMatrix4(activeCamera.matrixWorldInverse)
        if (-_fadeCameraPosition.z <= activeCamera.near) continue
        _fadeTargetNdc.copy(_fadeCameraPosition).applyMatrix4(activeCamera.projectionMatrix)
        targetMinX = Math.min(targetMinX, _fadeTargetNdc.x)
        targetMinY = Math.min(targetMinY, _fadeTargetNdc.y)
        targetMaxX = Math.max(targetMaxX, _fadeTargetNdc.x)
        targetMaxY = Math.max(targetMaxY, _fadeTargetNdc.y)
        visibleTargetCorners++
      }
      targetInView = targetDepth > activeCamera.near && visibleTargetCorners > 0
        && targetMinX <= 1 && targetMaxX >= -1
        && targetMinY <= 1 && targetMaxY >= -1
    }

    const safeDt = Math.max(0, dt)
    const fadeOutBlend = 1 - Math.exp(-18 * safeDt)
    const fadeInBlend = 1 - Math.exp(-3.2 * safeDt)
    for (let i = 0; i < panels.length; i++) {
      const p = panels[i]
      if (isPresent && !p.presentationVisible) {
        p.mesh.visible = false
        p.shadow.visible = false
        continue
      }
      let desiredOpacity = 1

      if (i === targetIndex) {
        // The selected slide is the camera's destination: put it on screen
        // fully formed as soon as the camera arrives instead of slowly
        // fading it in after the flight.
        p.fadeOpacity = 1
        p.fadeHold = 0
      } else if (targetInView && i !== targetIndex) {
        p.mesh.updateWorldMatrix(true, false)
        const bounds = p.mesh.geometry.boundingBox
        let minX = Infinity
        let minY = Infinity
        let maxX = -Infinity
        let maxY = -Infinity
        let nearestDepth = Infinity
        let visibleCorners = 0
        for (let corner = 0; corner < 8; corner++) {
          setBoxCorner(_fadePanelPosition, bounds, corner).applyMatrix4(p.mesh.matrixWorld)
          _fadeCameraPosition.copy(_fadePanelPosition).applyMatrix4(activeCamera.matrixWorldInverse)
          const depth = -_fadeCameraPosition.z
          if (depth <= activeCamera.near) continue
          nearestDepth = Math.min(nearestDepth, depth)
          _fadePanelNdc.copy(_fadeCameraPosition).applyMatrix4(activeCamera.projectionMatrix)
          minX = Math.min(minX, _fadePanelNdc.x)
          minY = Math.min(minY, _fadePanelNdc.y)
          maxX = Math.max(maxX, _fadePanelNdc.x)
          maxY = Math.max(maxY, _fadePanelNdc.y)
          visibleCorners++
        }
        const inView = visibleCorners > 0
          && minX <= 1 && maxX >= -1
          && minY <= 1 && maxY >= -1
        if (inView && nearestDepth < targetDepth - 0.05) desiredOpacity = 0
      }

      if (desiredOpacity === 0) {
        p.fadeHold = 0.45
        p.fadeOpacity += (0 - p.fadeOpacity) * fadeOutBlend
      } else if (i !== targetIndex && p.fadeOpacity < 0.999 && p.fadeHold > 0) {
        p.fadeHold = Math.max(0, p.fadeHold - safeDt)
      } else {
        p.fadeHold = 0
        p.fadeOpacity += (1 - p.fadeOpacity) * fadeInBlend
      }
      if (Math.abs(desiredOpacity - p.fadeOpacity) < 0.002 && (desiredOpacity === 0 || p.fadeHold === 0)) {
        p.fadeOpacity = desiredOpacity
      }
      const isFading = isPresent && p.fadeOpacity < 0.999
      const isHidden = isPresent && p.fadeOpacity <= 0.001
      p.mesh.visible = (!isPresent || p.presentationVisible) && !isHidden
      p.shadow.visible = !isPresent || p.presentationVisible
      if (!isPresent) {
        p.material.transparent = true
        p.material.depthWrite = !isFading
        p.material.opacity = 0.65
        p.outline.material.opacity = 0.5
      }
      p.glassMaterial.opacity = p.fadeOpacity
      p.glassMaterial.transparent = isFading
      p.glassMaterial.depthWrite = !isFading
      const r = p.recedeFactor || 0
      p.contentMaterial.opacity = isPresent ? p.fadeOpacity * (1 - r * 0.85) : 0
      p.blurredContentMaterial.opacity = isPresent ? p.fadeOpacity * r * 0.28 : 0
      p.blurredContentMesh.visible = isPresent && r > 0.01 && !isHidden
      p.tintMaterial.opacity = isPresent ? 0.64 * p.fadeOpacity : 0
      p.numberMaterial.opacity = 0.72 * (isPresent ? p.fadeOpacity : 1) * (1 - r * 0.75)
    }
  }

  function reposition() {
    panels.forEach((p, index) => {
      if (p.entry.yAbsolute === true) {
        p.mesh.position.set(p.entry.x, p.entry.y, p.entry.z)
      } else {
        const groundH = terrain.sample(p.entry.x, p.entry.z)
        p.mesh.position.set(p.entry.x, groundH + p.entry.lift, p.entry.z)
      }
      updateContactShadow(p.shadow, p.entry)
    })
    if (selectedPanelIndex >= 0) {
      syncGuiFromSelected()
    }
  }

  function getCenter(index) {
    if (index < 0 || index >= panels.length) return null
    return panels[index].mesh.position.clone()
  }

  function setTextBrightness(brightness) {
    currentBrightness = brightness
    panels.forEach((p) => {
      p.material.color.setScalar(brightness)
      p.contentMaterial.color.setScalar(brightness)
      p.numberMaterial.color.setScalar(brightness)
      p.tintMaterial.color.setScalar(brightness)
    })
  }

  function setTextSharpness(sharpness) {
    currentSharpness = sharpness
    panels.forEach((p) => {
      if (isCameraMoving()) {
        p.pendingTextureRefresh = true
        pendingTextureRefresh = true
      }
      else refreshPanelTextures(p)
    })
    if (currentMode === 'present') {
      setResolutionWindow(qualityCenterIndex)
    }
  }

  function flushPendingTextureRefreshes() {
    if (isCameraMoving()) return false
    let refreshed = false
    for (const p of panels) {
      if (!p.pendingTextureRefresh) continue
      refreshPanelTextures(p)
      refreshed = true
    }
    pendingTextureRefresh = false
    if (refreshed && currentMode === 'present') setResolutionWindow(qualityCenterIndex)
    return refreshed
  }

  function disposeSinglePanel(p) {
    p.floatingCards?.dispose()
    group.remove(p.mesh)
    group.remove(p.shadow)
    p.mesh.geometry.dispose()
    p.outline.geometry.dispose()
    p.material.dispose()
    p.glassMaterial.dispose()
    p.tintMaterial.dispose()
    p.contentMaterial.dispose()
    p.blurredContentMaterial.dispose()
    p.outline.material.dispose()
    p.editTexture.dispose()
    p.fullContentTexture?.dispose()
    p.numberMesh.geometry.dispose()
    p.numberMaterial.dispose()
    p.numberTexture.dispose()
    p.shadow.geometry.dispose()
    p.shadowMaterial.dispose()
    if (p.presentContentTexture !== blankContentTexture) p.presentContentTexture.dispose()
    if (p.presentBlurredTexture && p.presentBlurredTexture !== blankContentTexture) p.presentBlurredTexture.dispose()
  }

  function syncSlides() {
    const prevSelected = selectedPanelIndex
    deselectPanel()
    while (panels.length > 0) {
      disposeSinglePanel(panels.pop())
    }
    slides.forEach((entry, index) => {
      const p = createSinglePanel(entry, index)
      panels.push(p)
      group.add(p.shadow)
      group.add(p.mesh)
    })
    setMode(currentMode)
    if (currentMode !== 'present' && prevSelected >= 0 && prevSelected < panels.length) {
      selectPanel(prevSelected)
    }
  }

  function prepareTextures() {
    const seen = new Set()
    for (const p of panels) {
      for (const texture of [p.editTexture, p.presentTexture, p.presentContentTexture, p.fullContentTexture, p.presentBlurredTexture, p.numberTexture]) {
        if (!texture || seen.has(texture)) continue
        seen.add(texture)
        renderer.initTexture(texture)
      }
    }
  }

  function setupGui(gui, fSlides) {
    // "Selected panel" lil-gui folder
    fSelected = gui.addFolder('Selected panel')

    guiControllers.x = fSelected.add(panelProxy, 'x').step(0.1).name('x').onChange((val) => {
      if (selectedPanelIndex < 0) return
      const p = panels[selectedPanelIndex]
      p.entry.x = val
      p.mesh.position.x = val
      if (!p.entry.yAbsolute) {
        p.mesh.position.y = terrain.sample(val, p.entry.z) + p.entry.lift
      }
      updateContactShadow(p.shadow, p.entry)
      markSlidesChanged()
    })

    guiControllers.y = fSelected.add(panelProxy, 'y').step(0.1).name('y').onChange((val) => {
      if (selectedPanelIndex < 0) return
      const p = panels[selectedPanelIndex]
      if (p.entry.yAbsolute) {
        p.entry.y = val
        p.mesh.position.y = val
      } else {
        p.entry.lift = val
        p.mesh.position.y = terrain.sample(p.entry.x, p.entry.z) + val
      }
      updateContactShadow(p.shadow, p.entry)
      markSlidesChanged()
    })

    guiControllers.z = fSelected.add(panelProxy, 'z').step(0.1).name('z').onChange((val) => {
      if (selectedPanelIndex < 0) return
      const p = panels[selectedPanelIndex]
      p.entry.z = val
      p.mesh.position.z = val
      if (!p.entry.yAbsolute) {
        p.mesh.position.y = terrain.sample(p.entry.x, val) + p.entry.lift
      }
      updateContactShadow(p.shadow, p.entry)
      markSlidesChanged()
    })

    guiControllers.rotX = fSelected.add(panelProxy, 'rotX').step(1).name('rotX').onChange((val) => {
      if (selectedPanelIndex < 0) return
      const p = panels[selectedPanelIndex]
      p.entry.rotX = val
      p.mesh.rotation.x = THREE.MathUtils.degToRad(val)
      markSlidesChanged()
    })

    guiControllers.rotY = fSelected.add(panelProxy, 'rotY').step(1).name('rotY').onChange((val) => {
      if (selectedPanelIndex < 0) return
      const p = panels[selectedPanelIndex]
      p.entry.rotY = val
      p.mesh.rotation.y = THREE.MathUtils.degToRad(val)
      markSlidesChanged()
    })

    guiControllers.rotZ = fSelected.add(panelProxy, 'rotZ').step(1).name('rotZ').onChange((val) => {
      if (selectedPanelIndex < 0) return
      const p = panels[selectedPanelIndex]
      p.entry.rotZ = val
      p.mesh.rotation.z = THREE.MathUtils.degToRad(val)
      markSlidesChanged()
    })

    guiControllers.w = fSelected.add(panelProxy, 'w', 0.5, 30, 0.1).name('w').onChange((val) => {
      if (selectedPanelIndex < 0) return
      const p = panels[selectedPanelIndex]
      p.entry.w = Math.max(0.1, val)
      updatePanelGeometry(p)
      markSlidesChanged()
    })

    guiControllers.h = fSelected.add(panelProxy, 'h', 0.5, 30, 0.1).name('h').onChange((val) => {
      if (selectedPanelIndex < 0) return
      const p = panels[selectedPanelIndex]
      p.entry.h = Math.max(0.1, val)
      updatePanelGeometry(p)
      markSlidesChanged()
    })

    // Enable Blender/Photoshop-style numeric scrubbing on the 8 fields
    enableScrub(guiControllers.x, { sensitivity: 0.02, decimals: 2 })
    enableScrub(guiControllers.y, { sensitivity: 0.02, decimals: 2 })
    enableScrub(guiControllers.z, { sensitivity: 0.02, decimals: 2 })
    enableScrub(guiControllers.rotX, { sensitivity: 0.5, decimals: 1 })
    enableScrub(guiControllers.rotY, { sensitivity: 0.5, decimals: 1 })
    enableScrub(guiControllers.rotZ, { sensitivity: 0.5, decimals: 1 })
    enableScrub(guiControllers.w, { sensitivity: 0.02, min: 0.5, max: 30, decimals: 2 })
    enableScrub(guiControllers.h, { sensitivity: 0.02, min: 0.5, max: 30, decimals: 2 })

    guiControllers.yAbsolute = fSelected.add(panelProxy, 'yAbsolute').name('fixed height (absolute)').onChange((val) => {
      if (selectedPanelIndex < 0) return
      const p = panels[selectedPanelIndex]
      p.entry.yAbsolute = val
      if (val) {
        p.entry.y = Number(p.mesh.position.y.toFixed(2))
        panelProxy.y = p.entry.y
      } else {
        const groundH = terrain.sample(p.entry.x, p.entry.z)
        p.entry.lift = Number((p.mesh.position.y - groundH).toFixed(2))
        panelProxy.y = p.entry.lift
      }
      guiControllers.y.updateDisplay()
      markSlidesChanged()
    })

    fSelected.show(false)

    // Snapping & Actions inside Slide panels folder
    const targetFolder = fSlides || gui
    const snapping = {
      snapPosition: 0,
      snapRotation: 0,
    }

    targetFolder.add(snapping, 'snapPosition', 0, 10, 0.5).name('snap position').onChange((val) => {
      transformControls.setTranslationSnap(val > 0 ? val : null)
    })

    targetFolder.add(snapping, 'snapRotation', 0, 90, 5).name('snap rotation (deg)').onChange((val) => {
      transformControls.setRotationSnap(val > 0 ? THREE.MathUtils.degToRad(val) : null)
    })

    const actions = {
      addPanel,
      deleteLastPanel,
      exportSlidesJson,
      copySlidesJson,
    }

    targetFolder.add(actions, 'addPanel').name('Add panel')
    targetFolder.add(actions, 'deleteLastPanel').name('Delete last panel')
    targetFolder.add(actions, 'exportSlidesJson').name('Export slides.json')
    targetFolder.add(actions, 'copySlidesJson').name('Copy slides JSON')
  }

  function hasSlideVisuals(index) {
    const p = panels[index]
    return Boolean(p?.floatingCards && p.floatingCards.count > 0)
  }

  function isSlideVisualsExpanded(index) {
    const p = panels[index]
    return Boolean(p?.floatingCards?.isExpanded())
  }

  function expandSlideVisuals(index, { instant = false } = {}) {
    const p = panels[index]
    if (!p?.floatingCards) return false
    p.floatingCards.setExpanded(true, { instant })
    return true
  }

  function nextSlideVisualBatch(index) {
    const p = panels[index]
    return Boolean(p?.floatingCards?.nextBatch())
  }

  function prevSlideVisualBatch(index) {
    const p = panels[index]
    return Boolean(p?.floatingCards?.prevBatch())
  }

  function collapseSlideVisuals(index, { instant = false } = {}) {
    const p = panels[index]
    if (!p?.floatingCards) return false
    p.floatingCards.setExpanded(false, { instant })
    return true
  }

  function collapseAllVisuals({ instant = false, exceptIndex = -1 } = {}) {
    for (let i = 0; i < panels.length; i++) {
      if (i === exceptIndex) continue
      const p = panels[i]
      if (p?.floatingCards?.isExpanded()) {
        p.floatingCards.setExpanded(false, { instant })
      }
    }
  }

  function handleVisualClick(index, pointerNdc, activeCamera) {
    if (currentMode !== 'present') return false
    const p = panels[index]
    if (!p?.floatingCards) return false
    if (!p.floatingCards.isExpanded() && p.floatingCards.isHitByPointer(pointerNdc, activeCamera)) {
      p.floatingCards.setExpanded(true)
      return true
    }
    return false
  }

  function getCardFocusZOffset(index) {
    const p = panels[index]
    return p?.floatingCards ? p.floatingCards.getFocusZOffset() : 0
  }

  function isAnyVisualAnimating() {
    for (let i = 0; i < panels.length; i++) {
      if (panels[i]?.floatingCards?.isAnimating()) return true
    }
    return false
  }

  function updateFloatingCards(dt, t) {
    const isPresent = currentMode === 'present'
    for (let i = 0; i < panels.length; i++) {
      const p = panels[i]
      if (!p.floatingCards) continue
      const avgEased = p.floatingCards.update(dt, t, isPresent, p.fadeOpacity)
      const r = typeof avgEased === 'number' ? avgEased : 0
      p.recedeFactor = r
      const contentScale = 1 - r * 0.05
      p.contentMesh.scale.set(contentScale, contentScale, 1)
      p.blurredContentMesh.scale.set(contentScale, contentScale, 1)
      if (isPresent) {
        p.contentMaterial.opacity = p.fadeOpacity * (1 - r * 0.85)
        p.blurredContentMaterial.opacity = p.fadeOpacity * r * 0.28
        p.blurredContentMesh.visible = r > 0.01 && p.fadeOpacity > 0.001
        p.numberMaterial.opacity = 0.72 * p.fadeOpacity * (1 - r * 0.75)
      }
    }
  }

  return {
    group,
    get count() {
      return panels.length
    },
    getMode: () => currentMode,
    getPose,
    getCenter,
    setMode,
    setResolutionWindow,
    isFullResolutionReady: (index) => Boolean(panels[index]?.fullContentReady),
    updateOcclusionFades,
    reposition,
    setTextBrightness,
    setTextSharpness,
    setupGui,
    selectPanel,
    deselectPanel,
    addPanel,
    deleteLastPanel,
    exportSlidesJson,
    copySlidesJson,
    syncSlides,
    prepareTextures,
    flushPendingTextureRefreshes,
    hasSlideVisuals,
    isSlideVisualsExpanded,
    expandSlideVisuals,
    nextSlideVisualBatch,
    prevSlideVisualBatch,
    collapseSlideVisuals,
    collapseAllVisuals,
    handleVisualClick,
    getCardFocusZOffset,
    isAnyVisualAnimating,
    updateFloatingCards,
    get hasPendingTextureRefresh() {
      return pendingTextureRefresh
    },
    getSelectedIndex: () => selectedPanelIndex,
    getPanels: () => panels,
    getTransformControls: () => transformControls,
  }
}
