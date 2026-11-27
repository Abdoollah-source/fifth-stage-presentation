import * as THREE from 'three'
import { TransformControls } from 'three/addons/controls/TransformControls.js'
import { enableScrub } from './scrub.js'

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
const PANEL_CORNER_RATIO = 0.05
let paperTextureTile = null

function getPaperTextureTile() {
  if (paperTextureTile) return paperTextureTile
  paperTextureTile = document.createElement('canvas')
  paperTextureTile.width = 256
  paperTextureTile.height = 256
  const ctx = paperTextureTile.getContext('2d')
  for (let i = 0; i < 180; i++) {
    const x = (i * 73) % 256
    const y = (i * 151) % 256
    const length = 2 + ((i * 17) % 10)
    ctx.strokeStyle = i % 2 ? 'rgba(92, 68, 38, 0.10)' : 'rgba(255, 255, 255, 0.22)'
    ctx.lineWidth = i % 5 === 0 ? 1.2 : 0.7
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x + length, y + ((i % 3) - 1))
    ctx.stroke()
  }
  return paperTextureTile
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
  const positions = geometry.attributes.position
  const uvs = geometry.attributes.uv
  for (let i = 0; i < positions.count; i++) {
    uvs.setXY(i, (positions.getX(i) + w / 2) / w, (positions.getY(i) + h / 2) / h)
  }
  uvs.needsUpdate = true
  const outlineGeometry = new THREE.BufferGeometry().setFromPoints(shape.getPoints(8))
  return { geometry, outlineGeometry }
}

function createPanelNumberTexture(number, w, h, { renderer } = {}) {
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
  texture.colorSpace = THREE.SRGBColorSpace
  texture.generateMipmaps = true
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.magFilter = THREE.LinearFilter
  const maxAniso = renderer ? renderer.capabilities.getMaxAnisotropy() : 16
  texture.anisotropy = maxAniso
  return texture
}

function createSlideTextTexture(entry, w, h, { sharpness = 1.0, renderer, paperOnly = false } = {}) {
  // Use at least 2048 pixels on the long side as required
  const baseDim = paperOnly ? 1024 : 2048
  const longSide = Math.max(baseDim, Math.round(baseDim * (sharpness || 1.0)))
  let cw, ch
  if (w >= h) {
    cw = longSide
    ch = Math.max(256, Math.round(longSide * (h / w)))
  } else {
    ch = longSide
    cw = Math.max(256, Math.round(longSide * (w / h)))
  }

  const canvas = document.createElement('canvas')
  canvas.width = cw
  canvas.height = ch
  const ctx = canvas.getContext('2d')

  // Warm paper background for presentation mode.
  // Compensates for the default 1.25 presentation brightness so the rendered
  // paper remains close to the requested #f1e0bf.
  ctx.fillStyle = '#dcccae'
  ctx.fillRect(0, 0, cw, ch)

  if (paperOnly) {
    ctx.fillStyle = ctx.createPattern(getPaperTextureTile(), 'repeat')
    ctx.fillRect(0, 0, cw, ch)
  }

  // Generous margins: 8% horizontal, 10% vertical
  const marginX = cw * 0.08
  const marginY = ch * 0.10
  const availW = cw - marginX * 2
  const availH = ch - marginY * 2

  const titleText = entry.title || ''
  const rawBullets = entry.bullets || []
  const bullets = Array.isArray(rawBullets) ? rawBullets : [String(rawBullets)]

  const fontStack = '"SF Mono", "Fira Code", ui-monospace, monospace'

  // Helper to wrap text into lines fitting within maxWidth
  function wrap(text, maxWidth, font) {
    ctx.font = font
    const words = text.split(' ')
    const lines = []
    let cur = words[0] || ''
    for (let i = 1; i < words.length; i++) {
      const testLine = cur + ' ' + words[i]
      if (ctx.measureText(testLine).width <= maxWidth) {
        cur = testLine
      } else {
        lines.push(cur)
        cur = words[i]
      }
    }
    if (cur) lines.push(cur)
    return lines
  }

  // Iteratively auto-scale font size so text is guaranteed to stay inside bounds for any w/h
  let titleSize = Math.round(ch * 0.068)
  let bodySize = Math.round(ch * 0.040)
  let titleLines = []
  let bulletLineSets = []
  let titleLineHeight = 0
  let bodyLineHeight = 0
  let bulletGap = 0
  let titleGap = 0

  for (let pass = 0; pass < 6; pass++) {
    const titleFont = `bold ${titleSize}px ${fontStack}`
    const bodyFont = `500 ${bodySize}px ${fontStack}`
    titleLineHeight = titleSize * 1.30
    bodyLineHeight = bodySize * 1.55
    bulletGap = bodySize * 0.75
    titleGap = titleSize * 0.85
    const bulletIndent = bodySize * 1.5

    titleLines = titleText ? wrap(titleText, availW, titleFont) : []
    bulletLineSets = bullets.map((b) => wrap(b, availW - bulletIndent, bodyFont))

    const totalBulletLines = bulletLineSets.reduce((sum, lines) => sum + lines.length, 0)
    const totalH =
      titleLines.length * titleLineHeight +
      (titleLines.length > 0 ? titleGap : 0) +
      totalBulletLines * bodyLineHeight +
      Math.max(0, bullets.length - 1) * bulletGap

    if (totalH <= availH || pass === 5) {
      break
    }
    const scale = Math.min(0.92, (availH / totalH) * 0.95)
    titleSize = Math.max(18, Math.round(titleSize * scale))
    bodySize = Math.max(13, Math.round(bodySize * scale))
  }

  // Draw Title
  let curY = marginY + titleSize
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = '#33291f' // dark warm ink
  ctx.font = `bold ${titleSize}px ${fontStack}`

  for (const line of titleLines) {
    ctx.fillText(line, marginX, curY)
    curY += titleLineHeight
  }

  // Accent divider line under title
  if (titleLines.length > 0) {
    curY += titleGap * 0.35
    ctx.strokeStyle = '#ff4d00'
    ctx.lineWidth = Math.max(2, Math.round(ch * 0.003))
    ctx.beginPath()
    ctx.moveTo(marginX, curY)
    ctx.lineTo(marginX + Math.min(availW * 0.35, 320), curY)
    ctx.stroke()
    curY += titleGap * 0.65
  }

  // Draw Bullets
  const bodyFont = `500 ${bodySize}px ${fontStack}`
  ctx.font = bodyFont
  const bulletIndent = bodySize * 1.5

  for (let i = 0; i < bulletLineSets.length; i++) {
    const lines = bulletLineSets[i]
    if (lines.length === 0) continue

    // Bullet marker: orange accent square
    ctx.fillStyle = '#ff4d00'
    const bulletY = curY - bodySize * 0.32
    const bulletSize = bodySize * 0.28
    ctx.fillRect(marginX + bodySize * 0.1, bulletY - bulletSize / 2, bulletSize, bulletSize)

    // Bullet text in off-white
    ctx.fillStyle = '#42372b'
    for (let j = 0; j < lines.length; j++) {
      ctx.fillText(lines[j], marginX + bulletIndent, curY)
      curY += bodyLineHeight
    }
    curY += bulletGap
  }

  if (!paperOnly) {
    // Grain overlays lettering as well as the background, like ink on paper.
    ctx.fillStyle = ctx.createPattern(getPaperTextureTile(), 'repeat')
    ctx.fillRect(0, 0, cw, ch)
  }

  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.generateMipmaps = true
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.magFilter = THREE.LinearFilter
  const maxAniso = renderer ? renderer.capabilities.getMaxAnisotropy() : 16
  texture.anisotropy = maxAniso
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
}) {
  const group = new THREE.Group()
  const panels = []
  let currentMode = 'edit'
  let selectedPanelIndex = -1
  let hasUnsavedChanges = false
  let currentBrightness = initialBrightness
  let currentSharpness = initialSharpness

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

  let blankPaperTexture = null
  function getPresentationTexture(entry, w, h) {
    const hasContent = Boolean(entry.title || (entry.bullets && entry.bullets.length > 0))
    if (hasContent) {
      return createSlideTextTexture(entry, w, h, { sharpness: currentSharpness, renderer })
    }
    if (!blankPaperTexture) {
      blankPaperTexture = createSlideTextTexture(entry, w, h, {
        sharpness: 1,
        renderer,
        paperOnly: true,
      })
    }
    return blankPaperTexture
  }

  function createSinglePanel(entry, index) {
    const { geometry: geo, outlineGeometry } = createRoundedPanelGeometry(entry.w, entry.h)

    // Edit texture: large centered number
    const editTexture = createPanelNumberTexture(entry.n, entry.w, entry.h, { renderer })

    // All panels use paper in presentation mode, including blank panels.
    const presentTexture = getPresentationTexture(entry, entry.w, entry.h)

    const mat = new THREE.MeshBasicMaterial({
      map: currentMode === 'present' ? presentTexture : editTexture,
      side: THREE.DoubleSide,
      fog: false,
      transparent: currentMode !== 'present',
      opacity: currentMode === 'present' ? 1.0 : 0.65,
    })
    mat.color.setScalar(currentBrightness)

    const mesh = new THREE.Mesh(geo, mat)
    mesh.rotation.order = 'YXZ'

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

    return {
      entry,
      index,
      mesh,
      material: mat,
      outline,
      editTexture,
      presentTexture,
      fadeOpacity: 1,
    }
  }

  slides.forEach((entry, index) => {
    const p = createSinglePanel(entry, index)
    panels.push(p)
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
    p.outline.geometry.dispose()
    p.outline.geometry = outlineGeometry

    p.editTexture.dispose()
    p.editTexture = createPanelNumberTexture(p.entry.n, p.entry.w, p.entry.h, { renderer })
    if (p.presentTexture && p.presentTexture !== p.editTexture && p.presentTexture !== blankPaperTexture) {
      p.presentTexture.dispose()
    }
    p.presentTexture = getPresentationTexture(p.entry, p.entry.w, p.entry.h)
    p.material.map = currentMode === 'present' ? p.presentTexture : p.editTexture
    p.material.needsUpdate = true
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

    slides.push(newEntry)
    const newPanel = createSinglePanel(newEntry, panels.length)
    panels.push(newPanel)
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

    group.remove(p.mesh)
    p.mesh.geometry.dispose()
    p.outline.geometry.dispose()
    p.material.dispose()
    p.outline.material.dispose()
    p.editTexture.dispose()
    if (p.presentTexture && p.presentTexture !== p.editTexture && p.presentTexture !== blankPaperTexture) {
      p.presentTexture.dispose()
    }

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

    // Distance so panel fills about 80% of viewport in whichever axis is tighter
    const dH = entry.h / (2 * Math.tan(vFovRad / 2) * 0.8)
    const dW = entry.w / (2 * Math.tan(vFovRad / 2) * aspect * 0.8)
    const d = Math.max(dH, dW)

    _tempNormal.set(0, 0, 1).applyQuaternion(mesh.quaternion)
    const position = out?.position || new THREE.Vector3()
    const target = out?.target || new THREE.Vector3()
    const up = out?.up || new THREE.Vector3()
    position.copy(mesh.position).addScaledVector(_tempNormal, d)
    target.copy(mesh.position)

    if (Math.abs(_tempNormal.y) > 0.98) {
      // Panel normal nearly vertical (flat): use panel's own local up vector (0, 1, 0)
      up.set(0, 1, 0).applyQuaternion(mesh.quaternion)
    } else {
      up.set(0, 1, 0)
    }

    if (!out) camera.up.copy(up)

    return out || { position, target, up }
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
      p.outline.visible = !isPresent
      p.material.transparent = !isPresent
      p.material.depthWrite = true
      p.fadeOpacity = 1
      p.material.opacity = isPresent ? 1.0 : 0.65
      p.material.map = isPresent ? p.presentTexture : p.editTexture
      p.material.needsUpdate = true
    })
  }

  function updateOcclusionFades(activeCamera, targetIndex, dt) {
    const isPresent = currentMode === 'present'
    const targetPanel = isPresent && targetIndex >= 0 && targetIndex < panels.length
      ? panels[targetIndex]
      : null
    let targetDepth = Infinity
    let targetInView = false

    if (targetPanel) {
      _fadeCameraTarget.copy(targetPanel.mesh.position).applyMatrix4(activeCamera.matrixWorldInverse)
      targetDepth = -_fadeCameraTarget.z
      targetPanel.mesh.updateWorldMatrix(true, false)
      const targetVertices = targetPanel.mesh.geometry.attributes.position
      let visibleTargetCorners = 0
      let targetMinX = Infinity
      let targetMinY = Infinity
      let targetMaxX = -Infinity
      let targetMaxY = -Infinity
      for (let corner = 0; corner < 4; corner++) {
        _fadePanelPosition.fromBufferAttribute(targetVertices, corner).applyMatrix4(targetPanel.mesh.matrixWorld)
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

    const blend = 1 - Math.exp(-18 * Math.max(0, dt))
    for (let i = 0; i < panels.length; i++) {
      const p = panels[i]
      let desiredOpacity = 1

      if (targetInView && i !== targetIndex) {
        p.mesh.updateWorldMatrix(true, false)
        const vertices = p.mesh.geometry.attributes.position
        let minX = Infinity
        let minY = Infinity
        let maxX = -Infinity
        let maxY = -Infinity
        let nearestDepth = Infinity
        let visibleCorners = 0
        for (let corner = 0; corner < 4; corner++) {
          _fadePanelPosition.fromBufferAttribute(vertices, corner).applyMatrix4(p.mesh.matrixWorld)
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

      p.fadeOpacity += (desiredOpacity - p.fadeOpacity) * blend
      if (Math.abs(desiredOpacity - p.fadeOpacity) < 0.002) p.fadeOpacity = desiredOpacity
      const isFading = isPresent && p.fadeOpacity < 0.999
      p.material.transparent = !isPresent || isFading
      p.material.depthWrite = !isFading
      p.material.opacity = isPresent ? p.fadeOpacity : 0.65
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
    })
  }

  function setTextSharpness(sharpness) {
    currentSharpness = sharpness
    panels.forEach((p) => {
      if (p.entry.title || (p.entry.bullets && p.entry.bullets.length > 0)) {
        if (p.presentTexture !== p.editTexture && p.presentTexture !== blankPaperTexture) {
          p.presentTexture.dispose()
        }
        p.presentTexture = createSlideTextTexture(p.entry, p.entry.w, p.entry.h, {
          sharpness,
          renderer,
        })
        if (currentMode === 'present') {
          p.material.map = p.presentTexture
          p.material.needsUpdate = true
        }
      }
    })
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

  return {
    group,
    get count() {
      return panels.length
    },
    getMode: () => currentMode,
    getPose,
    getCenter,
    setMode,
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
    getSelectedIndex: () => selectedPanelIndex,
    getPanels: () => panels,
    getTransformControls: () => transformControls,
  }
}
