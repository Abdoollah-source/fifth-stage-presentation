import * as THREE from 'three'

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

function createSlideTextTexture(entry, w, h, { sharpness = 1.0, renderer } = {}) {
  // Use at least 2048 pixels on the long side as required
  const baseDim = 2048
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

  // Dark background for presentation readability
  ctx.fillStyle = '#0f1012'
  ctx.fillRect(0, 0, cw, ch)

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
  ctx.fillStyle = '#f8f8f8' // crisp off-white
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
    ctx.fillStyle = '#ebebeb'
    for (let j = 0; j < lines.length; j++) {
      ctx.fillText(lines[j], marginX + bulletIndent, curY)
      curY += bodyLineHeight
    }
    curY += bulletGap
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

export function createSlidePanels({ slides, terrain, camera, homePos, scene, renderer, initialBrightness = 1.25, initialSharpness = 1.0 }) {
  const group = new THREE.Group()
  const panels = []
  let currentMode = 'edit'

  function updateFacing(mesh, entry, index) {
    if (entry.yaw !== undefined && entry.yaw !== null) {
      mesh.rotation.set(0, THREE.MathUtils.degToRad(entry.yaw), 0)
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
    }
  }

  slides.forEach((entry, index) => {
    const geo = new THREE.PlaneGeometry(entry.w, entry.h)

    // Edit texture: large centered number
    const editTexture = createPanelNumberTexture(entry.n, entry.w, entry.h, { renderer })

    // Present texture: title + bullets if provided, otherwise number
    const hasContent = Boolean(entry.title || (entry.bullets && entry.bullets.length > 0))
    const presentTexture = hasContent
      ? createSlideTextTexture(entry, entry.w, entry.h, { sharpness: initialSharpness, renderer })
      : editTexture

    // Edit mode default: semi-transparent fill, fog disabled, double-sided
    const mat = new THREE.MeshBasicMaterial({
      map: editTexture,
      side: THREE.DoubleSide,
      fog: false,
      transparent: true,
      opacity: 0.65,
    })
    mat.color.setScalar(initialBrightness)

    const mesh = new THREE.Mesh(geo, mat)

    // Bright outline for edit mode (project accent color)
    const edges = new THREE.EdgesGeometry(geo)
    const outlineMat = new THREE.LineBasicMaterial({
      color: 0xff4d00,
      linewidth: 2,
      fog: false,
      transparent: true,
      opacity: 0.95,
    })
    const outline = new THREE.LineSegments(edges, outlineMat)
    mesh.add(outline)

    // Position panel height = terrain.sample(x, z) + lift
    const groundH = terrain.sample(entry.x, entry.z)
    mesh.position.set(entry.x, groundH + entry.lift, entry.z)

    updateFacing(mesh, entry, index)

    group.add(mesh)
    panels.push({
      entry,
      index,
      mesh,
      material: mat,
      outline,
      editTexture,
      presentTexture,
    })
  })

  if (scene) {
    scene.add(group)
  }

  function getPose(index) {
    if (index < 0 || index >= panels.length) return null
    const p = panels[index]
    const entry = p.entry
    const mesh = p.mesh

    const vFovRad = THREE.MathUtils.degToRad(camera.fov)
    const aspect = window.innerWidth / window.innerHeight

    // Distance so panel fills about 80% of viewport in whichever axis is tighter
    const dH = entry.h / (2 * Math.tan(vFovRad / 2) * 0.8)
    const dW = entry.w / (2 * Math.tan(vFovRad / 2) * aspect * 0.8)
    const d = Math.max(dH, dW)

    const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(mesh.quaternion)
    const position = mesh.position.clone().addScaledVector(normal, d)
    const target = mesh.position.clone()

    return { position, target }
  }

  function setMode(mode) {
    currentMode = mode
    const isPresent = mode === 'present'
    panels.forEach((p) => {
      p.outline.visible = !isPresent
      p.material.transparent = !isPresent
      p.material.opacity = isPresent ? 1.0 : 0.65
      // Swap textures: edit mode keeps numbers; present mode shows content text
      p.material.map = isPresent ? p.presentTexture : p.editTexture
      p.material.needsUpdate = true
    })
  }

  function reposition() {
    panels.forEach((p, index) => {
      const groundH = terrain.sample(p.entry.x, p.entry.z)
      p.mesh.position.set(p.entry.x, groundH + p.entry.lift, p.entry.z)
      updateFacing(p.mesh, p.entry, index)
    })
  }

  function getCenter(index) {
    if (index < 0 || index >= panels.length) return null
    return panels[index].mesh.position.clone()
  }

  function setTextBrightness(brightness) {
    panels.forEach((p) => {
      p.material.color.setScalar(brightness)
    })
  }

  function setTextSharpness(sharpness) {
    panels.forEach((p) => {
      if (p.entry.title || (p.entry.bullets && p.entry.bullets.length > 0)) {
        if (p.presentTexture !== p.editTexture) {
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

  return {
    group,
    count: panels.length,
    getPose,
    getCenter,
    setMode,
    reposition,
    setTextBrightness,
    setTextSharpness,
  }
}
