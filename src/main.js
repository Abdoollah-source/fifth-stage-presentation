import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import GUI from 'lil-gui'
import {
  EffectComposer,
  RenderPass,
  EffectPass,
  DepthOfFieldEffect,
  VignetteEffect,
  NoiseEffect,
  HueSaturationEffect,
  BrightnessContrastEffect,
  ToneMappingEffect,
  ToneMappingMode,
  Effect,
  BlendFunction,
} from 'postprocessing'
import { Terrain, FLOOR_Y } from './terrain.js'
import { createCone } from './cone.js'
import { createLabels, disposeLabels } from './labels.js'
import { createHud3D, findPois } from './hud3d.js'
import { createHud2D } from './hud2d.js'
import { loadDem } from './dem.js'
import slidesData from './slides.json'
const defaultSlideTemplates = slidesData.map((s) => ({ ...s }))
const defaultSlideContent = slidesData.map(({ n, title, body }) => ({ n, title, body }))
import { getSlidesMarkdown, applyMarkdownSlides, onSlidesMarkdownUpdate } from './slides-md.js'
import {
  SETTINGS_STORAGE_KEY,
  loadStoredSettings,
  restoreSlidesInto,
  applyDefaultSlideContent,
  normalizeSlidesToSixteenByNine,
  saveSlidesToStorage,
  SLIDE_BACKGROUND_REVISION,
  SLIDE_CONTENT_REVISION,
  applyPresentationBackgroundStyle,
} from './slide-store.js'
import { createSlidePanels } from './slides.js'
import { slideFontReady } from './slide-renderer.js'
import { createOpeningTitle } from './opening-title.js'
import { createIntroCamera } from './intro-camera.js'
import { initPresenter } from './present.js'

// ------------------------------------------------------------------ params

const DEM_PRESETS = {
  'Monument Valley': [36.998, -110.0984],
  'Grand Canyon': [36.0997, -112.1124],
  Matterhorn: [45.9766, 7.6585],
  'Mount Fuji': [35.3606, 138.7274],
  'Death Valley': [36.2679, -116.8253],
  'Everest Massif': [27.9881, 86.925],
  Landmannalaugar: [63.983, -19.056],
  Custom: null,
}

const params = {
  // terrain source
  source: 'noise',
  demLocation: 'Monument Valley',
  demLat: 36.998,
  demLon: -110.0984,
  demZoom: 12,
  demExaggeration: 1.6,

  // terrain generation
  seed: 7,
  scale: 0.055,
  octaves: 6,
  lacunarity: 2.2,
  gain: 0.55,
  amplitude: 1.8,
  warp: 2.0,
  detail: 0.0,
  detailScale: 1.9,
  resolution: 1024,

  // surface material
  color: '#918d8d',
  roughness: 1.0,
  roughnessVariation: 0.27,
  roughnessScale: 3.5,
  bumpScale: 1.6,
  envMapIntensity: 1.5,

  // camera & depth of field
  fov: 40,
  autoFocus: true,
  focusDistance: 39.47152,
  focusRange: 25,
  bokehScale: 7.2,

  // map overlay
  mapTint: 1.0,
  heightContrast: 5.1,
  heightPivot: 0.53,
  gradLow: '#ffffff',
  gradMid1: '#ffffff',
  gradMid2: '#ffffff',
  gradHigh: '#ffa861',
  gradMid1Pos: 0.53,
  gradMid2Pos: 0.81,
  slopeTint: 0.92,
  contourInterval: 0.14,
  contourOpacity: 1,
  contourColor: '#000000',
  gridStep: 14,
  gridOpacity: 0.54,
  labels: false,

  // HUD
  hud: true,
  hudOpacity: 1,
  uiBlur: 11,
  uiBgOpacity: 0.4,
  hudAccent: '#ff4d00',
  hudInk: '#17191b',
  sweepSpeed: 2.5,
  scanColor: '#ccd6ff',
  scanDuration: 4.6,
  scanWidth: 0.8,
  scanBlur: 0.86,
  scanDispHeight: 1.16,
  scanDispFalloff: 2.2,

  // look
  exposure: 0.6,
  contrast: 0.21,
  saturation: -0.18,
  vignette: 0.78,
  grain: 0,
  fogNear: 42.5,
  fogFar: 56,
  fogColor: '#ffffff',
  surveyLines: true,

  // motion
  coneSpin: 0,
  coneTilt: 0,
  coneDrift: 0.3,
  bob: 0.08,
  ringSpeed: 1.0,
  flyDuration: 1.2,
  flyEasing: 'smooth',
  paused: false,

  // tour
  tourFrom: 'PK-01',
  tourTo: 'PK-02',
  tourDuration: 14,
  tourAltitude: 2.5,
  tourSmoothing: 0.7,
  tourLook: 0.1,
  tourBank: 0.8,

  // performance
  pixelRatio: Math.min(window.devicePixelRatio, 2),
  shadowMode: 'dynamic',
  frameRateCap: 60,
  shadowUpdatesInFlight: 'normal',
  slideFade: 'normal',
  shadowRes: 2048,

  // slide panels
  slideTextBrightness: 1.25,
  slideTextSharpness: 1.0,
  idleMotion: 0.35,

  // light
  sunIntensity: 8.3,
  sunAzimuth: 64,
  sunElevation: 19,
  hemiIntensity: 0.0,
  envLight: 0.3,
  shadowSoftness: 15,
}

let storedSettings = loadStoredSettings()

const PERF_EVENT_NAMES = ['', 'flight start', 'flight end', 'arrival', 'idle motion start', 'texture upload', 'shader compile start', 'mode switch', 'long frame', 'shader compile complete', 'texture canvas redraw']
const PERF_FRAME_CAPACITY = 4096
const PERF_EVENT_CAPACITY = 256
const perfFrameTimes = new Float32Array(PERF_FRAME_CAPACITY)
const perfFrameStamps = new Float64Array(PERF_FRAME_CAPACITY)
const perfMetricScratch = new Float32Array(PERF_FRAME_CAPACITY)
const perfEventTimes = new Float64Array(PERF_EVENT_CAPACITY)
const perfEventTypes = new Uint8Array(PERF_EVENT_CAPACITY)
const perfEventDetails = new Array(PERF_EVENT_CAPACITY).fill('')
const refreshSamples = new Float64Array(512)
let perfFrameWrite = 0
let perfFrameCount = 0
let perfEventWrite = 0
let perfEventCount = 0
let refreshSampleCount = 0
let refreshSampleElapsed = 0
let lastRefreshSampleTimestamp = null
let detectedRefreshHz = 60
let refreshRateMeasured = false
let refreshDivisor = 2
let rafCallbackCount = 0
let presentationLightTransitionActive = false
let lastPresentationShadowRefresh = -Infinity
let presentationShadowSettleAt = -1
let presentationShadowAwaitingArrival = false
const PRESENTATION_SHADOW_REFRESH_INTERVAL_MS = 50
const PRESENTATION_SHADOW_SETTLE_DELAY_MS = 250
let freezeShadowPassesThisFrame = false
let shadowFreezeWasActive = false
let perfFadeCpuMs = 0
let perfShadowCpuMs = 0
let perfShadowMapRenderCount = 0
let perfBreakdownFrameCount = 0
let perfBreakdownElapsed = 0
// A failed step is disabled after its first exception so it cannot throw again each frame.
const frameStepFailed = new Uint8Array(14)

function reportFrameStepError(step, error) {
  if (frameStepFailed[step]) return
  frameStepFailed[step] = 1
  window.__showAppError?.(error)
}
const performanceDisplay = { refreshRate: 'measuring…', chosenCap: '30 fps (initial)' }
let performanceInfoControllers = null

function recordPerfEvent(type, timestamp = performance.now(), detail = '') {
  perfEventTimes[perfEventWrite] = timestamp
  perfEventTypes[perfEventWrite] = type
  perfEventDetails[perfEventWrite] = detail
  perfEventWrite = (perfEventWrite + 1) % PERF_EVENT_CAPACITY
  perfEventCount = Math.min(PERF_EVENT_CAPACITY, perfEventCount + 1)
}

function updateFrameDivisor() {
  const requested = params.frameRateCap
  if (requested === 'auto') {
    refreshDivisor = Math.max(1, Math.floor(detectedRefreshHz / 30))
  } else if (Number(requested) > 0) {
    refreshDivisor = Math.max(1, Math.ceil(detectedRefreshHz / Number(requested)))
  } else {
    refreshDivisor = 1
  }
  const cap = detectedRefreshHz / refreshDivisor
  performanceDisplay.refreshRate = refreshRateMeasured ? `${detectedRefreshHz} Hz` : 'measuring…'
  performanceDisplay.chosenCap = `${cap.toFixed(1)} fps (every ${refreshDivisor} refresh${refreshDivisor === 1 ? '' : 'es'})`
  if (performanceInfoControllers) {
    performanceInfoControllers.refresh.updateDisplay()
    performanceInfoControllers.cap.updateDisplay()
  }
}

function recordDeliveredFrame(timestamp, frameTimeMs) {
  perfFrameTimes[perfFrameWrite] = frameTimeMs
  perfFrameStamps[perfFrameWrite] = timestamp
  perfFrameWrite = (perfFrameWrite + 1) % PERF_FRAME_CAPACITY
  perfFrameCount = Math.min(PERF_FRAME_CAPACITY, perfFrameCount + 1)
}

function restoreSettings(target, saved) {
  if (!saved || typeof saved !== 'object') return
  for (const key of Object.keys(target)) {
    if (!Object.prototype.hasOwnProperty.call(saved, key)) continue
    const current = target[key]
    const value = saved[key]
    const valid = Array.isArray(current)
      ? Array.isArray(value) && value.length === current.length && value.every(Number.isFinite)
      : typeof value === typeof current && (typeof value !== 'number' || Number.isFinite(value))
    if (valid) target[key] = Array.isArray(current) ? value.slice() : value
  }
}

restoreSettings(params, storedSettings?.params)
// Use the requested 60 fps cap even when an older saved profile says Auto.
params.frameRateCap = 60
// Terrain source is a deliberate per-session choice; saved parameters cannot
// silently start an online DEM request when the presentation opens.
params.source = 'noise'
restoreSlidesInto(slidesData, storedSettings?.slides)
let cleanedSlides = false
for (const s of slidesData) {
  if (Array.isArray(s.elements) && s.elements.length > 0 && s.legacyContent) {
    delete s.legacyContent
    cleanedSlides = true
  }
}
if (slidesData.some((s) => s.n > 20)) {
  const trimmed = slidesData.filter((s) => s.n >= 1 && s.n <= 20)
  slidesData.splice(0, slidesData.length, ...trimmed)
  cleanedSlides = true
}
if (cleanedSlides) {
  const savedClean = saveSlidesToStorage(slidesData, { slideContentRevision: SLIDE_CONTENT_REVISION })
  if (savedClean.ok) storedSettings = loadStoredSettings()
}
normalizeSlidesToSixteenByNine(slidesData)

if (storedSettings?.slideContentRevision !== SLIDE_CONTENT_REVISION) {
  applyDefaultSlideContent(slidesData, defaultSlideContent)
  const savedContent = saveSlidesToStorage(slidesData, { slideContentRevision: SLIDE_CONTENT_REVISION })
  if (savedContent.ok) storedSettings = loadStoredSettings()
}

if (storedSettings && storedSettings.slidesAspect16x9 !== true) {
  storedSettings.slides = slidesData
  storedSettings.slidesAspect16x9 = true
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(storedSettings))
  } catch {
    // Keep the normalized slides for this session if browser storage is unavailable.
  }
}

const WORLD_GEOMETRY_DEFAULTS = {
  seed: 7,
  scale: 0.055,
  octaves: 6,
  lacunarity: 2.2,
  gain: 0.55,
  amplitude: 1.8,
  warp: 2.0,
  detail: 0.0,
  detailScale: 1.9,
  resolution: 1024,
  demExaggeration: 1.6,
}
if (storedSettings?.worldGeometryReset !== true) {
  Object.assign(params, WORLD_GEOMETRY_DEFAULTS)
  if (storedSettings) {
    storedSettings.params = storedSettings.params || {}
    Object.assign(storedSettings.params, WORLD_GEOMETRY_DEFAULTS)
    storedSettings.worldGeometryReset = true
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(storedSettings))
    } catch {
      // Keep the reset values for this session if browser storage is unavailable.
    }
  }
}

if (storedSettings?.slideBackgroundRevision !== SLIDE_BACKGROUND_REVISION) {
  applyPresentationBackgroundStyle(slidesData)
  const savedBackground = saveSlidesToStorage(slidesData, {
    slideBackgroundRevision: SLIDE_BACKGROUND_REVISION,
  })
  if (savedBackground.ok) storedSettings = loadStoredSettings()
}

// Always apply slides.md as the live source of truth for text, typography, and copied slides
applyPresentationBackgroundStyle(slidesData)
applyMarkdownSlides(slidesData, getSlidesMarkdown(), defaultSlideTemplates)
normalizeSlidesToSixteenByNine(slidesData)

onSlidesMarkdownUpdate((nextMd) => {
  applyPresentationBackgroundStyle(slidesData)
  applyMarkdownSlides(slidesData, nextMd, defaultSlideTemplates)
  normalizeSlidesToSixteenByNine(slidesData)
  saveSlidesToStorage(slidesData, {
    slideBackgroundRevision: SLIDE_BACKGROUND_REVISION,
    slideContentRevision: SLIDE_CONTENT_REVISION,
  })
  schedulePendingSlideSync()
})

let settingsSaveQueued = false
function saveSettings() {
  if (settingsSaveQueued) return
  settingsSaveQueued = true
  queueMicrotask(() => {
    settingsSaveQueued = false
    saveSlidesToStorage(slidesData, {
      params,
      worldGeometryReset: true,
    })
  })
}

let pendingSlideSync = false
let slideSyncScheduled = false
let panelTextureFlushScheduled = false

function applyPendingSlideSyncWhenIdle() {
  assertTerrainReady()
  if (tween.active || tour.active || introCamera.active) {
    pendingSlideSync = true
    return
  }
  pendingSlideSync = false
  panels.syncSlides()
  const activeIdx = presenter?.isOutro?.() ? -1 : (presenter?.getCurrentIndex?.() ?? -1)
  panels.setResolutionWindow(activeIdx)
  panels.prepareTextures()
  panels.updateOcclusionFades(camera, activeIdx, 1, params.slideFade !== 'off')
}

function schedulePendingSlideSync() {
  if (slideSyncScheduled) return
  slideSyncScheduled = true
  const run = () => {
    slideSyncScheduled = false
    if (tween.active || tour.active || introCamera.active) {
      pendingSlideSync = true
      return
    }
    applyPendingSlideSyncWhenIdle()
  }
  if (typeof requestIdleCallback === 'function') requestIdleCallback(run, { timeout: 1000 })
  else setTimeout(run, 100)
}

function schedulePanelTextureFlush() {
  if (panelTextureFlushScheduled) return
  panelTextureFlushScheduled = true
  const run = () => {
    panelTextureFlushScheduled = false
    if (tween.active || tour.active || introCamera.active) return
    assertTerrainReady()
    panels.flushPendingTextureRefreshes()
  }
  if (typeof requestIdleCallback === 'function') requestIdleCallback(run, { timeout: 1000 })
  else setTimeout(run, 100)
}

window.addEventListener('storage', (e) => {
  if (e.key !== SETTINGS_STORAGE_KEY || !e.newValue) return
  try {
    const next = JSON.parse(e.newValue)
    if (next && Array.isArray(next.slides) && restoreSlidesInto(slidesData, next.slides)) {
      normalizeSlidesToSixteenByNine(slidesData)
      pendingSlideSync = true
      schedulePendingSlideSync()
    }
  } catch {
    // Ignore malformed cross-tab storage payloads.
  }
})

// ------------------------------------------------------------------ renderer / scene

const container = document.getElementById('app')
const loadingEl = document.getElementById('loading')

const renderer = new THREE.WebGLRenderer({
  powerPreference: 'high-performance',
  antialias: false, // SMAA runs in the post chain
  stencil: false,
  depth: false,
})
const gpuInfo = (() => {
  try {
    const gl = renderer.getContext()
    const debugInfo = gl.getExtension('WEBGL_debug_renderer_info')
    const rendererName = debugInfo
      ? gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL)
      : 'WEBGL_debug_renderer_info unavailable'
    const vendorName = debugInfo
      ? gl.getParameter(debugInfo.UNMASKED_VENDOR_WEBGL)
      : `${gl.getParameter(gl.VENDOR)} (masked; debug extension unavailable)`
    return {
      renderer: rendererName || 'Renderer unavailable',
      vendor: vendorName || 'Vendor unavailable',
      maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE),
      webglVersion: gl.getParameter(gl.VERSION),
    }
  } catch {
    return {
      renderer: 'WebGL information unavailable',
      vendor: 'Unavailable',
      maxTextureSize: 'Unavailable',
      webglVersion: 'Unavailable',
    }
  }
})()
renderer.setPixelRatio(params.pixelRatio)
renderer.setSize(window.innerWidth, window.innerHeight)
renderer.shadowMap.enabled = true
// VSM so the shadow blur radius is a real, adjustable softness control
renderer.shadowMap.type = THREE.VSMShadowMap
// tone mapping happens in the post chain (three skips renderer tone mapping
// when drawing into the composer's HDR buffer, which is why exposure felt dead)
renderer.toneMapping = THREE.NoToneMapping
container.appendChild(renderer.domElement)

const scene = new THREE.Scene()
scene.background = new THREE.Color(params.fogColor)
// linear fog: near/far give direct control over where the fade starts and
// where the terrain is fully swallowed, hiding the mesh edge
scene.fog = new THREE.Fog(new THREE.Color(params.fogColor), params.fogNear, params.fogFar)

const camera = new THREE.PerspectiveCamera(params.fov, window.innerWidth / window.innerHeight, 0.5, 220)
camera.position.set(0, 18, 19)

const controls = new OrbitControls(camera, renderer.domElement)
controls.target.set(0, -0.3, 0)
controls.enableDamping = true
controls.dampingFactor = 0.06
const DEFAULT_MAX_POLAR_ANGLE = Math.PI * 0.49
controls.maxPolarAngle = DEFAULT_MAX_POLAR_ANGLE
controls.minDistance = 1.0
controls.maxDistance = 60
controls.update()

// image-based lighting for believable PBR speculars
const pmrem = new THREE.PMREMGenerator(renderer)
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
scene.environmentIntensity = params.envLight
pmrem.dispose()

// ------------------------------------------------------------------ lights

const sun = new THREE.DirectionalLight(0xffffff, params.sunIntensity)
sun.castShadow = true
sun.shadow.mapSize.set(2048, 2048)
sun.shadow.camera.left = -26
sun.shadow.camera.right = 26
sun.shadow.camera.top = 26
sun.shadow.camera.bottom = -26
sun.shadow.camera.near = 4
sun.shadow.camera.far = 80
sun.shadow.bias = -0.0001
sun.shadow.normalBias = 0.02
sun.shadow.radius = params.shadowSoftness
sun.shadow.blurSamples = 16
scene.add(sun)

const hemi = new THREE.HemisphereLight(0xdadada, 0x5c5c5c, params.hemiIntensity)
scene.add(hemi)

const _sunDayColor = new THREE.Color(0xffffff)
const _sunSunsetColor = new THREE.Color(0xffbe7b)
const _sunCurrentColor = new THREE.Color(0xffffff)
const presentationSun = {
  wasPresenting: false,
  progress: 0,
}

function applySunAngles(azimuthDeg, elevationDeg, warmth = 0) {
  const az = THREE.MathUtils.degToRad(azimuthDeg)
  const el = THREE.MathUtils.degToRad(elevationDeg)
  const r = 34
  sun.position.set(Math.cos(az) * Math.cos(el) * r, Math.sin(el) * r, Math.sin(az) * Math.cos(el) * r)
  _sunCurrentColor.copy(_sunDayColor).lerp(_sunSunsetColor, warmth)
  sun.color.copy(_sunCurrentColor)
  sun.intensity = params.sunIntensity
  hemi.intensity = params.hemiIntensity
}

function placeSun() {
  applySunAngles(params.sunAzimuth, params.sunElevation, 0)
  if (params.shadowMode === 'static') renderer.shadowMap.needsUpdate = true
}
placeSun()

function applyShadowMode() {
  sun.castShadow = params.shadowMode !== 'off'
  renderer.shadowMap.autoUpdate = params.shadowMode === 'dynamic'
  if (params.shadowMode === 'static') renderer.shadowMap.needsUpdate = true
}

// ------------------------------------------------------------------ world

const terrain = new Terrain(params)
function assertTerrainReady() {
  const position = terrain.mesh.geometry?.getAttribute('position')
  if (typeof terrain.sample !== 'function' || !position || position.count === 0) {
    throw new Error('Terrain geometry is not ready')
  }
}
assertTerrainReady()
scene.add(terrain.mesh)
const openingTitle = createOpeningTitle(scene, terrain, {
  onGeometryChange: () => {
    if (params.shadowMode !== 'off') renderer.shadowMap.needsUpdate = true
  },
})

const cone = createCone()
scene.add(cone.group)

const labelOpts = () => ({ real: params.source === 'real', toFeet: (h) => terrain.heightToFeet(h) })
let labels = createLabels(terrain.sample, params.seed, labelOpts())
labels.visible = params.labels
scene.add(labels)

function regenerateLabels() {
  scene.remove(labels)
  disposeLabels(labels)
  labels = createLabels(terrain.sample, params.seed, labelOpts())
  labels.visible = params.labels
  scene.add(labels)
}

// ------------------------------------------------------------------ HUD + interactivity

const HOME = { pos: new THREE.Vector3(0, 18, 19), target: new THREE.Vector3(0, -0.3, 0) }
const PANEL_HOME_POS = HOME.pos.clone()
const HOME_OFFSET = new THREE.Vector3()
function updateHomePose(resetCamera = false) {
  openingTitle.getFocusPoint(HOME.target)
  HOME_OFFSET.setFromSphericalCoords(
    15.29,
    THREE.MathUtils.degToRad(90 - 48),
    THREE.MathUtils.degToRad(10.5),
  )
  HOME.pos.copy(HOME.target).add(HOME_OFFSET)
  if (resetCamera) {
    camera.position.copy(HOME.pos)
    controls.target.copy(HOME.target)
    controls.update()
    camera.position.copy(HOME.pos)
    camera.lookAt(controls.target)
  }
}
updateHomePose(true)
const introCamera = createIntroCamera({
  camera,
  controls,
  terrain,
  homePosition: HOME.pos,
  homeTarget: HOME.target,
})
const EASINGS = {
  smooth: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2), // cubic in-out
  glide: (t) => 1 - Math.pow(1 - t, 5), // quintic out
  linear: (t) => t,
}
function sampleRetargetCurve(out, from, to, startVelocity, t, duration) {
  const t2 = t * t
  const t3 = t2 * t
  const h00 = 2 * t3 - 3 * t2 + 1
  const h10 = t3 - 2 * t2 + t
  const h01 = -2 * t3 + 3 * t2
  return out.copy(from).multiplyScalar(h00)
    .addScaledVector(startVelocity, h10 * duration)
    .addScaledVector(to, h01)
}
const tween = {
  active: false,
  retarget: false,
  t: 0,
  duration: 1.2,
  p0: new THREE.Vector3(),
  p1: new THREE.Vector3(),
  t0: new THREE.Vector3(),
  t1: new THREE.Vector3(),
  velocity: new THREE.Vector3(),
  targetVelocity: new THREE.Vector3(),
  startVelocity: new THREE.Vector3(),
  startTargetVelocity: new THREE.Vector3(),
  previousPosition: new THREE.Vector3(),
  previousTarget: new THREE.Vector3(),
}
let selectedPoi = -1
let fps = 60
let scanStart = -1

const poiFeet = (h) => terrain.heightToFeet(h)
const NO_VISIBLE_POIS = []
let pois = findPois(terrain.sample, params.seed, poiFeet)
let hud3 = createHud3D(params.seed, NO_VISIBLE_POIS, { ink: params.hudInk, accent: params.hudAccent })
hud3.lines.visible = params.surveyLines
scene.add(hud3.group)

function flyTo(pos, target) {
  const retargeting = tween.active
  recordPerfEvent(1)
  introCamera.cancel()
  slideIdle.departureActive = !retargeting && slideIdle.active && slideIdle.fade > 0 && slideIdle.amount > 0
  if (retargeting) {
    tween.p0.copy(camera.position)
    tween.t0.copy(controls.target)
    tween.startVelocity.copy(tween.velocity)
    tween.startTargetVelocity.copy(tween.targetVelocity)
  } else if (slideIdle.departureActive) {
    tween.p0.copy(slideIdle.basePosition)
    tween.t0.copy(slideIdle.baseTarget)
    tween.startVelocity.set(0, 0, 0)
    tween.startTargetVelocity.set(0, 0, 0)
    getIdleOffset(
      slideIdle.departureOffset,
      slideIdle.basePosition,
      slideIdle.baseTarget,
      slideIdle.elapsed,
      slideIdle.fade,
      slideIdle.amount,
    )
    slideIdle.departureAmount = slideIdle.amount
    slideIdle.departureElapsed = 0
    slideIdle.departureDuration = Math.min(1.5, Math.max(params.flyDuration, 0.001))
  } else {
    tween.p0.copy(camera.position)
    tween.t0.copy(controls.target)
    tween.startVelocity.set(0, 0, 0)
    tween.startTargetVelocity.set(0, 0, 0)
  }
  tween.retarget = retargeting
  slideIdle.active = false
  slideFlightTarget = false
  slideFlightTargetIndex = -1
  slideFlightWait = 0
  for (let i = 0; i < panels.getPanels().length; i++) {
    const panel = panels.getPanels()[i]
    if (panel.mesh.position.distanceToSquared(target) < 1e-6) {
      slideFlightTarget = true
      slideFlightTargetIndex = i
      break
    }
  }
  controls.maxPolarAngle = DEFAULT_MAX_POLAR_ANGLE
  if (slideFlightTarget) {
    const ox = pos.x - target.x
    const oy = pos.y - target.y
    const oz = pos.z - target.z
    const distance = Math.hypot(ox, oy, oz)
    const upDot = (ox * camera.up.x + oy * camera.up.y + oz * camera.up.z) / distance
    const arrivalPolar = Math.acos(THREE.MathUtils.clamp(upDot, -1, 1))
    controls.maxPolarAngle = Math.max(DEFAULT_MAX_POLAR_ANGLE, arrivalPolar + 0.01)
  }
  tween.p1.copy(pos)
  tween.t1.copy(target)
  tween.duration = Math.max(0.4, params.flyDuration)
  if (retargeting) {
    const maxCameraVelocity = tween.p0.distanceTo(tween.p1) * 1.25 / tween.duration
    const maxTargetVelocity = tween.t0.distanceTo(tween.t1) * 1.25 / tween.duration
    tween.startVelocity.clampLength(0, maxCameraVelocity)
    tween.startTargetVelocity.clampLength(0, maxTargetVelocity)
  }
  tween.t = 0
  tween.active = true
  tween.previousPosition.copy(camera.position)
  tween.previousTarget.copy(controls.target)
  slideIdle.followActive = false
}

function syncOrbitControlsAfterFlight() {
  const damping = controls.enableDamping
  controls.enableDamping = false
  controls.update()
  controls.enableDamping = damping
  camera.position.copy(tween.p1)
  controls.target.copy(tween.t1)
  camera.lookAt(controls.target)
}

// pose to restore when a selection is closed: wherever the camera was pre-click
const returnPose = { saved: false, pos: new THREE.Vector3(), target: new THREE.Vector3() }

assertTerrainReady()
const panels = createSlidePanels({
  slides: slidesData,
  terrain,
  camera,
  homePos: PANEL_HOME_POS,
  scene,
  renderer,
  controls,
  flyTo,
  initialBrightness: params.slideTextBrightness,
  initialSharpness: params.slideTextSharpness,
  onSlidesChange: (_slides, index) => {
    saveSettings()
    followEditedSlide(index)
  },
  onTextureUpload: (detail) => recordPerfEvent(5, performance.now(), detail),
  onTextureRefresh: (detail) => recordPerfEvent(10, performance.now(), detail),
  isCameraMoving: () => tween.active || tour.active || introCamera.active,
})

const gpuTextureSeen = new Set()
function addPanelTextureMemory(texture) {
  if (!texture || gpuTextureSeen.has(texture)) return 0
  gpuTextureSeen.add(texture)
  const image = texture.image
  return (image?.width || 0) * (image?.height || 0) * 4 * 1.33
}
function estimatePanelTextureMemoryMB() {
  gpuTextureSeen.clear()
  let bytes = 0
  for (const panel of panels.getPanels()) {
    bytes += addPanelTextureMemory(panel.editTexture)
    bytes += addPanelTextureMemory(panel.presentTexture)
    bytes += addPanelTextureMemory(panel.presentContentTexture)
    bytes += addPanelTextureMemory(panel.numberTexture)
  }
  return bytes / (1024 * 1024)
}
const gpuDisplay = {
  renderer: gpuInfo.renderer,
  vendor: gpuInfo.vendor,
  maxTextureSize: String(gpuInfo.maxTextureSize),
  webglVersion: gpuInfo.webglVersion,
  textureMemory: `${estimatePanelTextureMemoryMB().toFixed(1)} MB (estimate)`,
}

// ------------------------------------------------------------------ tour mode

// One continuous Catmull-Rom spline: current camera pose → above the FROM poi →
// arc across the terrain → standoff short of the TO poi. Sampled by ARC LENGTH
// (uniform speed), driven by a trapezoidal velocity profile, with all rotation
// going through a damped "gimbal" controller so snaps are impossible.

const TOUR_N = 240
const tour = {
  active: false,
  t: 0,
  bank: 0,
  uA: 0.2, // arc-length fraction where the path passes over the FROM poi
  curve: null,
  aTop: new THREE.Vector3(),
  bTop: new THREE.Vector3(),
}
const _tp = new THREE.Vector3()
const _tg = new THREE.Vector3()
const _tt0 = new THREE.Vector3()
const _tt1 = new THREE.Vector3()
const _tm = new THREE.Matrix4()
const _tq = new THREE.Quaternion()
const _tqr = new THREE.Quaternion()
const _cameraOffset = new THREE.Vector3()
const _cameraSpherical = new THREE.Spherical()
const _focusTarget = new THREE.Vector3()
const _hudFrameData = {
  conePoint: null,
  pois: NO_VISIBLE_POIS,
  az: 0,
  el: 0,
  focus: 0,
  fps: 0,
  clock: '00:00',
  coneAlt: 0,
  spin: 0,
}
let _lastHudClockSecond = -1
const Z_AXIS = new THREE.Vector3(0, 0, 1)
const UP = new THREE.Vector3(0, 1, 0)
const slideIdle = {
  active: false,
  elapsed: 0,
  fade: 0,
  basePosition: new THREE.Vector3(),
  baseTarget: new THREE.Vector3(),
  followPosition: new THREE.Vector3(),
  followTarget: new THREE.Vector3(),
  followUp: new THREE.Vector3(0, 1, 0),
  followFocusDistance: 0,
  followActive: false,
  amount: 0,
  focusDistance: 0,
  departureActive: false,
  departureElapsed: 0,
  departureDuration: 1.5,
  departureOffset: new THREE.Vector3(),
}
const _slideFollowPose = {
  position: new THREE.Vector3(),
  target: new THREE.Vector3(),
  up: new THREE.Vector3(),
}

function followEditedSlide(index) {
  if (index < 0 || index !== presenter.getCurrentIndex()) return
  if (presenter.getMode() !== 'edit' || tween.active || tour.active) return
  const pose = panels.getPose(index, _slideFollowPose)
  if (!pose) return
  slideIdle.followPosition.copy(pose.position)
  slideIdle.followTarget.copy(pose.target)
  slideIdle.followUp.copy(pose.up)
  slideIdle.followFocusDistance = pose.position.distanceTo(pose.target)
  slideIdle.followActive = true
}

let slideFlightTarget = false
let slideFlightTargetIndex = -1
let slideFlightWait = 0
const _idleDirection = new THREE.Vector3()
const _idleSide = new THREE.Vector3()
const _idleOffset = new THREE.Vector3()
const IDLE_PERIOD = 12

function getIdleOffset(out, position, target, elapsed, fade, amount) {
  const distance = _idleDirection.subVectors(target, position).length()
  _idleDirection.normalize()
  _idleSide.set(-_idleDirection.z, 0, _idleDirection.x).normalize()
  const phase = (elapsed / IDLE_PERIOD) * Math.PI * 2
  return out.copy(_idleSide).multiplyScalar(Math.sin(phase) * distance * 0.003 * amount * fade)
    .addScaledVector(UP, Math.sin(phase + Math.PI * 0.5) * distance * 0.003 * amount * fade)
}

function boxBlur(arr, radius, passes = 1) {
  let a = arr
  for (let p = 0; p < passes; p++) {
    const out = new Float32Array(a.length)
    for (let i = 0; i < a.length; i++) {
      let s = 0
      let c = 0
      for (let j = Math.max(0, i - radius); j <= Math.min(a.length - 1, i + radius); j++) {
        s += a[j]
        c++
      }
      out[i] = s / c
    }
    a = out
  }
  return a
}

// trapezoidal velocity: accelerate → cruise at constant speed → decelerate
function trapezoid(t, r) {
  t = THREE.MathUtils.clamp(t, 0, 1)
  if (t < r) return (t * t) / (2 * r * (1 - r))
  if (t > 1 - r) {
    const u = 1 - t
    return 1 - (u * u) / (2 * r * (1 - r))
  }
  return (t - r / 2) / (1 - r)
}

function startTour() {
  const A = pois.find((p) => p.id === params.tourFrom)
  const B = pois.find((p) => p.id === params.tourTo)
  if (!A || !B || A === B) return

  // ground path A → standoff short of B (ending on B itself would degenerate
  // to a vertical view), arced sideways for a more interesting line
  const a = new THREE.Vector3(A.x, 0, A.z)
  const bFull = new THREE.Vector3(B.x, 0, B.z)
  const dist = a.distanceTo(bFull)
  const dirAB = bFull.clone().sub(a).normalize()
  const b = bFull.clone().addScaledVector(dirAB, -Math.min(7, dist * 0.4))
  const mid = a.clone().add(b).multiplyScalar(0.5)
  mid.addScaledVector(new THREE.Vector3(-dirAB.z, 0, dirAB.x), dist * 0.22)

  const px = new Float32Array(TOUR_N)
  const pz = new Float32Array(TOUR_N)
  const ground = new Float32Array(TOUR_N)
  for (let i = 0; i < TOUR_N; i++) {
    const t = i / (TOUR_N - 1)
    const u = 1 - t
    px[i] = u * u * a.x + 2 * u * t * mid.x + t * t * b.x
    pz[i] = u * u * a.z + 2 * u * t * mid.z + t * t * b.z
    ground[i] = terrain.sample(px[i], pz[i])
  }

  // altitude: clearance envelope (rolling max) blurred hard — rises over
  // mountains as one long swell, never tracks bumps
  const radius = Math.round(4 + params.tourSmoothing * 30)
  const envelope = new Float32Array(TOUR_N)
  for (let i = 0; i < TOUR_N; i++) {
    let m = -Infinity
    for (let j = Math.max(0, i - radius); j <= Math.min(TOUR_N - 1, i + radius); j++) m = Math.max(m, ground[j])
    envelope[i] = m
  }
  const smoothY = boxBlur(envelope, radius, 3)

  // one continuous spline starting at the CURRENT camera position — the
  // approach is just the first leg of the same flight, no phase transition
  const pts = [camera.position.clone()]
  for (let i = 0; i < TOUR_N; i += 20) pts.push(new THREE.Vector3(px[i], smoothY[i] + params.tourAltitude, pz[i]))
  pts.push(new THREE.Vector3(px[TOUR_N - 1], smoothY[TOUR_N - 1] + params.tourAltitude, pz[TOUR_N - 1]))
  tour.curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.5)
  tour.curve.arcLengthDivisions = 400
  tour.curve.updateArcLengths()

  // arc-length fraction where we pass over the FROM poi (gaze switches there)
  let bestD = Infinity
  for (let i = 0; i <= 200; i++) {
    const s = i / 200
    tour.curve.getPointAt(s, _tp)
    const d = Math.hypot(_tp.x - A.x, _tp.z - A.z)
    if (d < bestD) {
      bestD = d
      tour.uA = s
    }
  }

  tour.aTop.set(A.x, A.h + 0.6, A.z)
  tour.bTop.set(B.x, B.h + 0.6, B.z)
  tour.bank = 0
  tour.t = 0
  tour.active = true
  tween.active = false
}

// gaze target along the flight: frame the FROM poi on approach, then look
// ahead down the path, converging onto the TO poi at the end
function tourGaze(s, camPos, out) {
  const ahead = Math.min(s + params.tourLook, 1)
  tour.curve.getPointAt(ahead, out)
  out.y -= params.tourAltitude * 0.7 // gaze slightly below the flight line
  // hand the gaze off BEFORE we're overhead the FROM poi — looking straight
  // down while passing over it flips the heading violently
  const fromBlend = THREE.MathUtils.smoothstep(s, tour.uA * 0.15, tour.uA * 0.75)
  out.lerp(tour.aTop, 1 - fromBlend)
  out.lerp(tour.bTop, THREE.MathUtils.smoothstep(s, 0.85, 1))

  // pitch clamp: never look down steeper than ~72°, pushing the gaze point
  // forward instead — guards against gimbal flips in every configuration
  const dx = out.x - camPos.x
  const dz = out.z - camPos.z
  const horiz = Math.hypot(dx, dz)
  const drop = camPos.y - out.y
  const minHoriz = drop * 0.33
  if (drop > 0 && horiz < minHoriz) {
    if (horiz > 1e-4) {
      const k = minHoriz / horiz
      out.x = camPos.x + dx * k
      out.z = camPos.z + dz * k
    } else {
      tour.curve.getTangentAt(s, _tt0)
      out.x = camPos.x + _tt0.x * minHoriz
      out.z = camPos.z + _tt0.z * minHoriz
    }
  }
  return out
}

const hud2 = createHud2D({
  onSelectPoi(i) {
    if (selectedPoi === -1) {
      returnPose.pos.copy(camera.position)
      returnPose.target.copy(controls.target)
      returnPose.saved = true
    }
    selectedPoi = i
    const p = pois[i]
    hud2.setSelected(i, p)
    const dir = new THREE.Vector3(p.x, 0, p.z).normalize()
    flyTo(new THREE.Vector3(p.x + dir.x * 6.5, p.h + 4.2, p.z + dir.z * 6.5), new THREE.Vector3(p.x, p.h + 0.6, p.z))
  },
  onDeselect() {
    selectedPoi = -1
    hud2.setSelected(-1, null)
    flyTo(returnPose.saved ? returnPose.pos : HOME.pos, returnPose.saved ? returnPose.target : HOME.target)
    returnPose.saved = false
  },
  onScan() {
    scanStart = performance.now() / 1000
    cone.kick(3)
  },
})
hud2.setPois(NO_VISIBLE_POIS)
hud2.setStatic(params)
hud2.setVisible(params.hud)
hud2.setOpacity(params.hudOpacity)
document.documentElement.style.setProperty('--hud-accent', params.hudAccent)
document.documentElement.style.setProperty('--hud-ink', params.hudInk)
document.documentElement.style.setProperty('--hud-blur', `${params.uiBlur}px`)
document.documentElement.style.setProperty('--hud-bg-alpha', params.uiBgOpacity)

// user grabbing the camera cancels any fly-to or tour
controls.addEventListener('start', () => {
  tween.active = false
  tour.active = false
  slideIdle.active = false
  slideIdle.departureActive = false
  slideIdle.followActive = false
  camera.up.set(0, 1, 0)
})

// real-world mode strips the fiction: no cone/reticle, no dial platform
function applySourceMode() {
  const real = params.source === 'real'
  cone.group.visible = false
  hud3.platform.position.y = real ? terrain.sample(0, 0) - FLOOR_Y : 0
  hud3.platform.visible = true
  hud2.setReticleVisible(false)
}

function regenerateHud() {
  scene.remove(hud3.group)
  hud3.dispose()
  pois = findPois(terrain.sample, params.seed, poiFeet)
  hud3 = createHud3D(params.seed, NO_VISIBLE_POIS, { ink: params.hudInk, accent: params.hudAccent })
  hud3.lines.visible = params.surveyLines
  scene.add(hud3.group)
  hud2.setPois(NO_VISIBLE_POIS)
  hud2.setStatic(params)
  selectedPoi = -1
  hud2.setSelected(-1, null)
  applySourceMode()
}
applySourceMode()

// ------------------------------------------------------------------ post: real depth-based DOF

const composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType })
composer.addPass(new RenderPass(scene, camera))

const dof = new DepthOfFieldEffect(camera, {
  focusDistance: 0.02,
  focalLength: 0.06,
  bokehScale: params.bokehScale,
  height: 720,
})
// drive the circle-of-confusion in world units so focus params are intuitive
dof.cocMaterial.worldFocusDistance = params.focusDistance
dof.cocMaterial.worldFocusRange = params.focusRange

// pre-tonemap exposure multiplier, operating on the HDR buffer
class ExposureEffect extends Effect {
  constructor(exposure) {
    super(
      'ExposureEffect',
      'uniform float exposure; void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) { outputColor = vec4(inputColor.rgb * exposure, inputColor.a); }',
      { uniforms: new Map([['exposure', new THREE.Uniform(exposure)]]) }
    )
  }
}

const exposureFx = new ExposureEffect(params.exposure)
const toneMap = new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC })
const contrastFx = new BrightnessContrastEffect({ brightness: 0, contrast: params.contrast })
const hueSat = new HueSaturationEffect({ saturation: params.saturation })
const grain = new NoiseEffect({ blendFunction: BlendFunction.OVERLAY, premultiply: false })
grain.blendMode.opacity.value = params.grain
const vignette = new VignetteEffect({ darkness: params.vignette, offset: 0.28 })
const dofPass = new EffectPass(camera, dof)
composer.addPass(dofPass)
composer.addPass(new EffectPass(camera, exposureFx, toneMap, hueSat, contrastFx, grain, vignette))
// skip the whole DOF pass when bokeh is zero — it's pure cost with no visual effect
dofPass.enabled = params.bokehScale > 0

// ------------------------------------------------------------------ pointer

const mouse = new THREE.Vector2(0, 0)
let lastPointer = null
window.addEventListener('pointermove', (e) => {
  const nx = (e.clientX / window.innerWidth) * 2 - 1
  const ny = -((e.clientY / window.innerHeight) * 2 - 1)
  if (lastPointer) {
    const speed = Math.hypot(nx - lastPointer.x, ny - lastPointer.y)
    cone.kick(speed * 6)
  }
  lastPointer = { x: nx, y: ny }
  mouse.set(nx, ny)
})

// ------------------------------------------------------------------ regeneration helpers

// ------------------------------------------------------------------ real-world DEM loading

let dem = null
let demBusy = false
async function loadRealTerrain() {
  if (demBusy) return
  demBusy = true
  let timeoutId = 0
  let controller = null
  loadingEl.textContent = 'fetching elevation tiles…'
  loadingEl.classList.remove('hidden')
  try {
    controller = new AbortController()
    const timeout = new Promise((resolve, reject) => {
      timeoutId = setTimeout(() => {
        controller.abort()
        reject(new Error('Real terrain request timed out after 10 seconds'))
      }, 10000)
    })
    dem = await Promise.race([
      loadDem({ lat: params.demLat, lon: params.demLon, zoom: params.demZoom, signal: controller.signal }),
      timeout,
    ])
    clearTimeout(timeoutId)
    terrain.setDem(dem)
    params.source = 'real'
    gui.controllersRecursive().forEach((c) => c.updateDisplay())
    loadingEl.textContent = 'generating terrain…'
    regenerateTerrain()
  } catch (err) {
    controller?.abort()
    console.error('DEM load failed:', err)
    dem = null
    terrain.setDem(null)
    params.source = 'noise'
    gui.controllersRecursive().forEach((c) => c.updateDisplay())
    saveSettings()
    loadingEl.classList.add('hidden')
    loadingEl.textContent = 'generating terrain…'
    window.__showAppNotice?.('Real terrain failed to load: using procedural')
    regenerateTerrain()
  } finally {
    if (timeoutId) clearTimeout(timeoutId)
    demBusy = false
  }
}

let rebuildPending = false
function regenerateTerrain() {
  if (rebuildPending) return
  rebuildPending = true
  loadingEl.classList.remove('hidden')
  // let the indicator paint before the synchronous rebuild blocks the thread
  requestAnimationFrame(() =>
    setTimeout(() => {
      terrain.rebuild(params)
      assertTerrainReady()
      terrain.rebuildRoughness(params)
      openingTitle.reposition()
      updateHomePose()
      panels.reposition()
      regenerateLabels()
      regenerateHud()
      if (params.shadowMode === 'static') renderer.shadowMap.needsUpdate = true
      rebuildPending = false
      loadingEl.classList.add('hidden')
    }, 30)
  )
}

// ------------------------------------------------------------------ GUI

const gui = new GUI({ title: 'EXPERIMENT / 001' })

const copyCtrl = gui
  .add(
    {
      async copy() {
        const json = JSON.stringify(params, null, 2)
        try {
          await navigator.clipboard.writeText(json)
        } catch {
          const ta = document.createElement('textarea')
          ta.value = json
          document.body.appendChild(ta)
          ta.select()
          document.execCommand('copy')
          ta.remove()
        }
        copyCtrl.name('copied ✓')
        setTimeout(() => copyCtrl.name('copy parameters'), 1200)
      },
    },
    'copy'
  )
  .name('copy parameters')

const fSource = gui.addFolder('Terrain source')
fSource
  .add(params, 'source', { 'procedural noise': 'noise', 'real world (DEM)': 'real' })
  .name('source')
  .onChange((v) => {
    if (v === 'real') loadRealTerrain()
    else regenerateTerrain()
  })
const latCtrl = { lat: null, lon: null }
fSource
  .add(params, 'demLocation', Object.keys(DEM_PRESETS))
  .name('location')
  .onChange((name) => {
    const p = DEM_PRESETS[name]
    if (!p) return // Custom: use the lat/lon fields below
    params.demLat = p[0]
    params.demLon = p[1]
    latCtrl.lat.updateDisplay()
    latCtrl.lon.updateDisplay()
    if (params.source === 'real') loadRealTerrain()
  })
latCtrl.lat = fSource.add(params, 'demLat', -85, 85, 0.0001).name('latitude')
latCtrl.lon = fSource.add(params, 'demLon', -180, 180, 0.0001).name('longitude')
fSource
  .add(params, 'demZoom', [10, 11, 12, 13, 14])
  .name('detail (zoom)')
  .onChange(() => {
    if (params.source === 'real') loadRealTerrain()
  })
fSource
  .add(params, 'demExaggeration', 0.5, 5, 0.1)
  .name('vertical scale')
  .onFinishChange(() => {
    if (params.source === 'real') regenerateTerrain()
  })
fSource.add({ load: () => loadRealTerrain() }, 'load').name('load location ⤓')

const fTerrain = gui.addFolder('Terrain')
fTerrain.add(params, 'seed', 1, 9999, 1).onFinishChange(regenerateTerrain)
fTerrain
  .add(
    {
      randomize() {
        params.seed = Math.floor(Math.random() * 9999) + 1
        gui.controllersRecursive().forEach((c) => c.updateDisplay())
        regenerateTerrain()
      },
    },
    'randomize'
  )
  .name('randomize seed')
fTerrain.add(params, 'scale', 0.04, 0.4, 0.005).onFinishChange(regenerateTerrain)
fTerrain.add(params, 'octaves', 2, 8, 1).onFinishChange(regenerateTerrain)
fTerrain.add(params, 'lacunarity', 1.6, 3.2, 0.05).onFinishChange(regenerateTerrain)
fTerrain.add(params, 'gain', 0.3, 0.7, 0.01).onFinishChange(regenerateTerrain)
fTerrain.add(params, 'amplitude', 0.5, 7, 0.1).onFinishChange(regenerateTerrain)
fTerrain.add(params, 'warp', 0, 6, 0.1).name('domain warp').onFinishChange(regenerateTerrain)
fTerrain.add(params, 'detail', 0, 0.8, 0.01).name('fine detail').onFinishChange(regenerateTerrain)
fTerrain.add(params, 'detailScale', 0.5, 6, 0.1).onFinishChange(regenerateTerrain)
fTerrain.add(params, 'resolution', [256, 384, 512, 768, 1024]).onFinishChange(regenerateTerrain)

const fSurface = gui.addFolder('Surface material')
fSurface.addColor(params, 'color').onChange(() => terrain.updateMaterial(params))
fSurface.add(params, 'roughness', 0, 1, 0.01).onFinishChange(() => terrain.rebuildRoughness(params))
fSurface
  .add(params, 'roughnessVariation', 0, 0.6, 0.01)
  .name('roughness noise')
  .onFinishChange(() => terrain.rebuildRoughness(params))
fSurface
  .add(params, 'roughnessScale', 1, 16, 0.5)
  .name('roughness scale')
  .onFinishChange(() => terrain.rebuildRoughness(params))
fSurface.add(params, 'bumpScale', 0, 2, 0.05).name('micro bump').onChange(() => terrain.updateMaterial(params))
fSurface.add(params, 'envMapIntensity', 0, 1.5, 0.05).name('env reflection').onChange(() => terrain.updateMaterial(params))

const fCamera = gui.addFolder('Camera & focus')
fCamera.add(params, 'fov', 20, 60, 1).onChange((v) => {
  camera.fov = v
  camera.updateProjectionMatrix()
})
fCamera.add(params, 'autoFocus').name('autofocus cone')
fCamera.add(params, 'focusDistance', 5, 60, 0.1).name('focus distance').listen()
fCamera.add(params, 'focusRange', 0.5, 25, 0.1).name('focus range').onChange((v) => {
  dof.cocMaterial.worldFocusRange = v
})
fCamera.add(params, 'bokehScale', 0, 8, 0.1).name('bokeh scale').onChange((v) => {
  dof.bokehScale = v
  dofPass.enabled = v > 0
})

const fMap = gui.addFolder('Map overlay')
fMap.add(params, 'mapTint', 0, 1, 0.02).name('hypsometric tint').onChange((v) => (terrain.mapUniforms.uTint.value = v))
fMap
  .add(params, 'heightContrast', 0.5, 20, 0.1)
  .name('height contrast')
  .onChange((v) => (terrain.mapUniforms.uHeightContrast.value = v))
fMap
  .add(params, 'heightPivot', 0, 1, 0.01)
  .name('height pivot')
  .onChange((v) => (terrain.mapUniforms.uHeightPivot.value = v))
const rebuildRamp = () => terrain.rebuildRamp(params)
fMap.addColor(params, 'gradLow').name('gradient: low').onChange(rebuildRamp)
fMap.addColor(params, 'gradMid1').name('gradient: mid 1').onChange(rebuildRamp)
fMap.addColor(params, 'gradMid2').name('gradient: mid 2').onChange(rebuildRamp)
fMap.addColor(params, 'gradHigh').name('gradient: high').onChange(rebuildRamp)
fMap.add(params, 'gradMid1Pos', 0, 1, 0.01).name('mid 1 position').onChange(rebuildRamp)
fMap.add(params, 'gradMid2Pos', 0, 1, 0.01).name('mid 2 position').onChange(rebuildRamp)
fMap
  .add(params, 'slopeTint', 0, 1, 0.02)
  .name('slope brown')
  .onChange((v) => (terrain.mapUniforms.uSlopeTint.value = v))
fMap
  .add(params, 'contourInterval', 0.04, 0.6, 0.01)
  .name('contour interval')
  .onChange((v) => (terrain.mapUniforms.uContourInterval.value = v))
fMap
  .add(params, 'contourOpacity', 0, 1, 0.02)
  .name('contour opacity')
  .onChange((v) => (terrain.mapUniforms.uContourOpacity.value = v))
fMap
  .addColor(params, 'contourColor')
  .name('contour color')
  .onChange((v) => terrain.mapUniforms.uContourColor.value.set(v))
fMap.add(params, 'gridStep', 2, 14, 0.5).name('grid size').onChange((v) => (terrain.mapUniforms.uGridStep.value = v))
fMap.add(params, 'gridOpacity', 0, 1, 0.02).name('grid opacity').onChange((v) => (terrain.mapUniforms.uGridOpacity.value = v))
fMap.add(params, 'labels').name('place labels').onChange((v) => (labels.visible = v))

const fLook = gui.addFolder('Look')
fLook.add(params, 'exposure', 0.2, 3, 0.02).onChange((v) => (exposureFx.uniforms.get('exposure').value = v))
fLook.add(params, 'contrast', -0.2, 0.5, 0.01).onChange((v) => (contrastFx.uniforms.get('contrast').value = v))
fLook.add(params, 'saturation', -1, 0, 0.02).onChange((v) => (hueSat.saturation = v))
fLook.add(params, 'vignette', 0, 1, 0.02).onChange((v) => (vignette.darkness = v))
fLook.add(params, 'grain', 0, 0.5, 0.01).onChange((v) => (grain.blendMode.opacity.value = v))
fLook.add(params, 'fogNear', 5, 60, 0.5).name('fog start').onChange((v) => (scene.fog.near = v))
fLook.add(params, 'fogFar', 15, 90, 0.5).name('fog end').onChange((v) => (scene.fog.far = v))
fLook.addColor(params, 'fogColor').onChange((v) => {
  scene.fog.color.set(v)
  scene.background.set(v)
})
fLook.add(params, 'surveyLines').name('survey circles').onChange((v) => (hud3.lines.visible = v))

const fHud = gui.addFolder('HUD')
fHud.add(params, 'hud').name('show HUD').onChange((v) => hud2.setVisible(v))
fHud.add(params, 'hudOpacity', 0, 1, 0.02).name('HUD opacity').onChange((v) => hud2.setOpacity(v))
fHud
  .add(params, 'uiBlur', 0, 30, 1)
  .name('panel blur')
  .onChange((v) => document.documentElement.style.setProperty('--hud-blur', `${v}px`))
fHud
  .add(params, 'uiBgOpacity', 0, 1, 0.02)
  .name('panel bg opacity')
  .onChange((v) => document.documentElement.style.setProperty('--hud-bg-alpha', v))
fHud
  .addColor(params, 'hudAccent')
  .name('accent color')
  .onChange((v) => {
    document.documentElement.style.setProperty('--hud-accent', v)
    regenerateHud()
  })
fHud
  .addColor(params, 'hudInk')
  .name('ink color')
  .onChange((v) => {
    document.documentElement.style.setProperty('--hud-ink', v)
    regenerateHud()
  })
fHud.add(params, 'sweepSpeed', 0, 3, 0.05).name('sweep speed')
fHud
  .addColor(params, 'scanColor')
  .name('scan color')
  .onChange((v) => terrain.mapUniforms.uScanColor.value.set(v))
fHud.add(params, 'scanDuration', 1, 8, 0.1).name('scan duration')
fHud
  .add(params, 'scanWidth', 0.05, 4, 0.05)
  .name('scan width')
  .onChange((v) => (terrain.mapUniforms.uScanWidth.value = v))
fHud
  .add(params, 'scanBlur', 0, 3, 0.02)
  .name('scan blur')
  .onChange((v) => (terrain.mapUniforms.uScanBlur.value = v))
fHud
  .add(params, 'scanDispHeight', 0, 2, 0.02)
  .name('wave height')
  .onChange((v) => (terrain.mapUniforms.uScanDispH.value = v))
fHud
  .add(params, 'scanDispFalloff', 0.1, 6, 0.05)
  .name('wave falloff')
  .onChange((v) => (terrain.mapUniforms.uScanDispW.value = v))
fHud.add({ scan: () => (scanStart = performance.now() / 1000) }, 'scan').name('trigger scan')

const fMotion = gui.addFolder('Motion')
fMotion.add(params, 'coneSpin', 0, 3, 0.05).name('cone spin')
fMotion.add(params, 'coneTilt', 0, 0.5, 0.01).name('cursor tilt')
fMotion.add(params, 'coneDrift', 0, 2, 0.05).name('cursor drift')
fMotion.add(params, 'idleMotion', 0, 1, 0.05).name('idle motion')
fMotion.add(params, 'bob', 0, 0.3, 0.01).name('hover bob')
fMotion.add(params, 'ringSpeed', 0, 6, 0.1).name('ring speed')
fMotion.add(params, 'flyDuration', 0.4, 4, 0.1).name('fly duration')
fMotion.add(params, 'flyEasing', ['smooth', 'glide', 'linear']).name('fly easing')

const POI_IDS = ['PK-01', 'PK-02', 'PK-03', 'PK-04', 'DEP-05']
const fTour = gui.addFolder('Tour')
fTour.add(params, 'tourFrom', POI_IDS).name('from')
fTour.add(params, 'tourTo', POI_IDS).name('to')
fTour.add(params, 'tourDuration', 4, 40, 0.5).name('duration (s)')
fTour.add(params, 'tourAltitude', 0.8, 10, 0.1).name('altitude')
fTour.add(params, 'tourSmoothing', 0, 1, 0.02).name('path smoothing')
fTour.add(params, 'tourLook', 0.02, 0.3, 0.01).name('look ahead')
fTour.add(params, 'tourBank', 0, 3, 0.05).name('bank into turns')
fTour.add({ start: startTour }, 'start').name('▶ start tour')
fTour.add(
  {
    stop: () => {
      tour.active = false
      camera.up.set(0, 1, 0)
    },
  },
  'stop'
).name('■ stop')

const fPerf = gui.addFolder('Performance')
updateFrameDivisor()
fPerf
  .add(params, 'pixelRatio', 0.5, 2, 0.05)
  .name('render scale')
  .onChange((v) => {
    renderer.setPixelRatio(v)
    composer.setSize(window.innerWidth, window.innerHeight)
  })
fPerf.add(params, 'shadowMode', ['dynamic', 'static', 'off']).name('shadows').onChange(applyShadowMode)
fPerf.add(params, 'shadowUpdatesInFlight', ['normal', 'frozen']).name('shadow updates in flight')
fPerf.add(params, 'slideFade', ['normal', 'off']).name('slide fade')
fPerf.add(params, 'frameRateCap', { Auto: 'auto', '30': 30, '36': 36, '48': 48, '60': 60, Unlimited: 0 })
  .name('frame rate cap')
  .onChange(updateFrameDivisor)
performanceInfoControllers = {
  refresh: fPerf.add(performanceDisplay, 'refreshRate').name('detected refresh'),
  cap: fPerf.add(performanceDisplay, 'chosenCap').name('effective cap'),
}
performanceInfoControllers.refresh.disable()
performanceInfoControllers.cap.disable()
const gpuInfoControllers = {
  renderer: fPerf.add(gpuDisplay, 'renderer').name('GPU renderer'),
  vendor: fPerf.add(gpuDisplay, 'vendor').name('GPU vendor'),
  maxTextureSize: fPerf.add(gpuDisplay, 'maxTextureSize').name('max texture size'),
  webglVersion: fPerf.add(gpuDisplay, 'webglVersion').name('WebGL version'),
  textureMemory: fPerf.add(gpuDisplay, 'textureMemory').name('panel texture memory (estimate)'),
}
for (const controller of Object.values(gpuInfoControllers)) controller.disable()
fPerf.add({ copyPerformanceLog }, 'copyPerformanceLog').name('copy performance log')
fPerf
  .add(params, 'shadowRes', [1024, 2048, 4096])
  .name('shadow resolution')
  .onChange((v) => {
    sun.shadow.mapSize.set(v, v)
    if (sun.shadow.map) {
      sun.shadow.map.dispose()
      sun.shadow.map = null
    }
    if (params.shadowMode === 'static') renderer.shadowMap.needsUpdate = true
  })
fMotion.add(params, 'paused')

const fLight = gui.addFolder('Light')
fLight.add(params, 'sunIntensity', 0, 16, 0.1).onChange(placeSun)
fLight.add(params, 'sunAzimuth', 0, 360, 1).onChange(placeSun)
fLight.add(params, 'sunElevation', 5, 85, 1).onChange(placeSun)
fLight.add(params, 'hemiIntensity', 0, 2, 0.05).name('ambient').onChange(placeSun)
fLight
  .add(params, 'envLight', 0, 1.5, 0.02)
  .name('env light (shadow fill)')
  .onChange((v) => (scene.environmentIntensity = v))
fLight
  .add(params, 'shadowSoftness', 0, 30, 0.5)
  .name('shadow softness')
  .onChange((v) => (sun.shadow.radius = v))

const fSlides = gui.addFolder('Slide panels')
fSlides
  .add(params, 'slideTextBrightness', 0.5, 2.5, 0.05)
  .name('text brightness')
  .onChange((v) => panels.setTextBrightness(v))
fSlides
  .add(params, 'slideTextSharpness', 0.8, 2.0, 0.1)
  .name('text sharpness')
  .onFinishChange((v) => panels.setTextSharpness(v))

panels.setupGui(gui, fSlides)

// only Terrain source and Tour start expanded
fTerrain.close()
fSurface.close()
fCamera.close()
fMap.close()
fLook.close()
fHud.close()
fMotion.close()
fPerf.close()
fLight.close()
fSlides.close()

let gpuStartupNotice = null
const resourceQr = document.getElementById('resource-qr')
let resourceQrState = 'hidden'
function syncResourceQr() {
  const state = presenter.getMode() !== 'present'
    ? 'hidden'
    : presenter.isOutro()
      ? 'outro'
      : presenter.getCurrentIndex() === panels.count - 1
        ? 'slide'
        : 'hidden'
  if (state !== resourceQrState) {
    resourceQrState = state
    resourceQr?.classList.toggle('is-visible', state !== 'hidden')
    resourceQr?.classList.toggle('is-outro', state === 'outro')
    resourceQr?.classList.toggle('is-slide', state === 'slide')
    resourceQr?.setAttribute('aria-hidden', state === 'hidden' ? 'true' : 'false')
  }
  const qrPanel = panels.getPanels()[panels.count - 1]
  const showQrPanel = state === 'hidden' && qrPanel?.presentationVisible !== false
  if (qrPanel?.mesh && qrPanel.mesh.visible !== showQrPanel) {
    qrPanel.mesh.visible = showQrPanel
  }
  if (qrPanel?.shadow && qrPanel.shadow.visible !== showQrPanel) {
    qrPanel.shadow.visible = showQrPanel
  }
}
let introPreviewsVisible = false
const presenter = initPresenter({
  panels,
  flyTo,
  controls,
  gui,
  hud2,
  labels,
  hud3,
  cone,
  params,
  onStartIntro: () => {
    panels.setResolutionWindow(-1)
    introPreviewsVisible = true
    openingTitle.setVariant('intro')
    introCamera.startIntro()
    syncResourceQr()
  },
  onStartOutro: () => {
    panels.setResolutionWindow(-1, false)
    introPreviewsVisible = false
    tween.active = false
    tour.active = false
    slideIdle.active = false
    slideIdle.departureActive = false
    slideIdle.followActive = false
    openingTitle.setVariant('outro')
    introCamera.startOutro()
    syncResourceQr()
  },
  onReturnToIntro: () => {
    panels.setResolutionWindow(-1, false)
    introPreviewsVisible = false
    tween.active = false
    tour.active = false
    slideIdle.active = false
    slideIdle.departureActive = false
    slideIdle.followActive = false
    openingTitle.setVariant('intro')
    introCamera.startOutro()
    syncResourceQr()
  },
  onModeSwitch: () => {
    recordPerfEvent(7)
    resetPerformanceBreakdown()
    syncResourceQr()
    if (gpuStartupNotice) {
      gpuStartupNotice.remove()
      gpuStartupNotice = null
    }
  },
  onCancelCameraMotion: () => {
    openingTitle.setVariant('intro')
    introCamera.cancel()
  },
  getLabels: () => labels,
  getHud3: () => hud3,
})

gui.onChange(({ object }) => {
  if (object === params) saveSettings()
})

// ------------------------------------------------------------------ loop

// console access for debugging/scripting
window.__exp = { THREE, scene, camera, controls, params, terrain, loadRealTerrain, panels, presenter, gui, tour, startTour, get labels() { return labels }, get hud3() { return hud3 } }

// The presentation launcher skips straight into presentation mode.
const presentationLaunch = new URLSearchParams(window.location.search).get('presentation') === '1'
if (presentationLaunch) presenter.setMode(true)
else if (presenter.getMode() !== 'present') gpuStartupNotice = window.__showAppNotice?.(`GPU: ${gpuInfo.renderer}`, 6000) || null

// Presentation mode stays local and keeps the procedural terrain generated at startup.
if (!presentationLaunch && params.source === 'real') loadRealTerrain()

const readout = document.createElement('div')
readout.className = 'dev-readout'
readout.textContent = 'FPS -- · avg -- ms · p95 -- ms · worst -- ms · >1.5× -- · CPU/frame fade -- ms, shadow -- ms · shadow maps --/s · GPU time not measured'
document.body.appendChild(readout)
let readoutEnabled = false
let readoutUpdateElapsed = 0
let hudUpdateElapsed = 0
let lastRenderTimestamp = null
let savedShadowMode = null
let readoutVisible = false

function resetPerformanceBreakdown() {
  perfFadeCpuMs = 0
  perfShadowCpuMs = 0
  perfShadowMapRenderCount = 0
  perfBreakdownFrameCount = 0
  perfBreakdownElapsed = 0
}

const originalShadowMapRender = renderer.shadowMap.render
renderer.shadowMap.render = function (lights, shadowScene, shadowCamera) {
  if (freezeShadowPassesThisFrame) return

  let mapRenderCount = 0
  if (readoutEnabled && this.enabled && (this.autoUpdate || this.needsUpdate)) {
    for (let i = 0; i < lights.length; i++) {
      const shadow = lights[i].shadow
      if (shadow && (shadow.autoUpdate || shadow.needsUpdate)) mapRenderCount++
    }
  }
  const startedAt = mapRenderCount > 0 ? performance.now() : 0
  originalShadowMapRender.call(this, lights, shadowScene, shadowCamera)
  if (mapRenderCount > 0) {
    perfShadowCpuMs += performance.now() - startedAt
    perfShadowMapRenderCount += mapRenderCount
  }
}

function updateShadowFreezeForFrame() {
  const shouldFreeze = params.shadowUpdatesInFlight === 'frozen'
    && (tween.active || tour.active || introCamera.active || presentationLightTransitionActive || presentationShadowSettleAt >= 0)
  freezeShadowPassesThisFrame = shouldFreeze
  if (shouldFreeze) {
    shadowFreezeWasActive = true
  } else if (shadowFreezeWasActive) {
    renderer.shadowMap.needsUpdate = true
    sun.shadow.needsUpdate = true
    shadowFreezeWasActive = false
  }
}

function collectRefreshSample(timestamp) {
  if (lastRefreshSampleTimestamp === null) {
    lastRefreshSampleTimestamp = timestamp
    return
  }
  const interval = timestamp - lastRefreshSampleTimestamp
  lastRefreshSampleTimestamp = timestamp
  if (interval <= 0 || interval > 100) return
  refreshSampleElapsed += interval
  if (refreshSampleCount < refreshSamples.length) refreshSamples[refreshSampleCount++] = interval
  if (refreshSampleElapsed < 1000 || refreshSampleCount < 8 || refreshRateMeasured) return

  for (let i = 1; i < refreshSampleCount; i++) {
    const value = refreshSamples[i]
    let j = i - 1
    while (j >= 0 && refreshSamples[j] > value) {
      refreshSamples[j + 1] = refreshSamples[j]
      j--
    }
    refreshSamples[j + 1] = value
  }
  const medianInterval = refreshSamples[Math.floor(refreshSampleCount / 2)]
  detectedRefreshHz = Math.max(1, Math.round(1000 / medianInterval))
  refreshRateMeasured = true
  updateFrameDivisor()
}

function updatePerformanceReadout(timestamp) {
  const cutoff = timestamp - 5000
  const oldest = (perfFrameWrite - perfFrameCount + PERF_FRAME_CAPACITY) % PERF_FRAME_CAPACITY
  let count = 0
  let total = 0
  let worst = 0
  let overTarget = 0
  const targetMs = 1500 / Math.max(1, detectedRefreshHz / refreshDivisor)
  for (let i = 0; i < perfFrameCount; i++) {
    const index = (oldest + i) % PERF_FRAME_CAPACITY
    const stamp = perfFrameStamps[index]
    if (stamp < cutoff) continue
    const value = perfFrameTimes[index]
    perfMetricScratch[count++] = value
    total += value
    if (value > worst) worst = value
    if (value > targetMs) overTarget++
  }
  if (count === 0) return
  for (let i = 1; i < count; i++) {
    const value = perfMetricScratch[i]
    let j = i - 1
    while (j >= 0 && perfMetricScratch[j] > value) {
      perfMetricScratch[j + 1] = perfMetricScratch[j]
      j--
    }
    perfMetricScratch[j + 1] = value
  }
  const first = perfFrameStamps[oldest]
  const elapsed = Math.max(1, Math.min(5000, timestamp - Math.max(first, cutoff)))
  const fps = count * 1000 / elapsed
  const p95 = perfMetricScratch[Math.max(0, Math.ceil(count * 0.95) - 1)]
  const breakdownFrames = Math.max(1, perfBreakdownFrameCount)
  const breakdownSeconds = Math.max(0.001, perfBreakdownElapsed)
  const fadeCpu = perfFadeCpuMs / breakdownFrames
  const shadowCpu = perfShadowCpuMs / breakdownFrames
  const shadowRate = perfShadowMapRenderCount / breakdownSeconds
  gpuDisplay.textureMemory = `${estimatePanelTextureMemoryMB().toFixed(1)} MB (estimate)`
  gpuInfoControllers.textureMemory.updateDisplay()
  readout.textContent = `FPS ${fps.toFixed(1)} · avg ${(total / count).toFixed(1)} ms · p95 ${p95.toFixed(1)} ms · worst ${worst.toFixed(1)} ms · >1.5× ${overTarget} · CPU/frame fade ${fadeCpu.toFixed(2)} ms, shadow ${shadowCpu.toFixed(2)} ms · shadow maps ${shadowRate.toFixed(1)}/s · GPU time not measured\nGPU: ${gpuInfo.renderer} · vendor ${gpuInfo.vendor} · max texture ${gpuInfo.maxTextureSize} · ${gpuInfo.webglVersion}\nPanel textures: ${gpuDisplay.textureMemory}`
  resetPerformanceBreakdown()
}

async function copyPerformanceLog() {
  const now = performance.now()
  const cutoff = now - 10000
  const frames = []
  const events = []
  const firstFrame = (perfFrameWrite - perfFrameCount + PERF_FRAME_CAPACITY) % PERF_FRAME_CAPACITY
  for (let i = 0; i < perfFrameCount; i++) {
    const index = (firstFrame + i) % PERF_FRAME_CAPACITY
    if (perfFrameStamps[index] >= cutoff) {
      frames.push({ timeMs: Number(perfFrameStamps[index].toFixed(2)), frameTimeMs: Number(perfFrameTimes[index].toFixed(2)) })
    }
  }
  const firstEvent = (perfEventWrite - perfEventCount + PERF_EVENT_CAPACITY) % PERF_EVENT_CAPACITY
  for (let i = 0; i < perfEventCount; i++) {
    const index = (firstEvent + i) % PERF_EVENT_CAPACITY
    if (perfEventTimes[index] >= cutoff) {
      const event = { timeMs: Number(perfEventTimes[index].toFixed(2)), event: PERF_EVENT_NAMES[perfEventTypes[index]] }
      if (perfEventDetails[index]) event.detail = perfEventDetails[index]
      events.push(event)
    }
  }
  const json = JSON.stringify({ windowMs: 10000, detectedRefreshHz, chosenCap: detectedRefreshHz / refreshDivisor, frames, events })
  try {
    await navigator.clipboard.writeText(json)
  } catch {
    const textarea = document.createElement('textarea')
    textarea.value = json
    textarea.style.position = 'fixed'
    textarea.style.opacity = '0'
    document.body.appendChild(textarea)
    textarea.select()
    document.execCommand('copy')
    textarea.remove()
  }
}

window.addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.shiftKey && e.code === 'KeyL') {
    e.preventDefault()
    copyPerformanceLog()
    return
  }
  if (e.key.toLowerCase() !== 'k' || e.defaultPrevented) return
  const tag = document.activeElement?.tagName
  if (['INPUT', 'SELECT', 'TEXTAREA'].includes(tag)) return
  readoutEnabled = !readoutEnabled
  resetPerformanceBreakdown()
  const shouldShow = readoutEnabled && presenter.getMode() !== 'present'
  if (readoutVisible !== shouldShow) {
    readoutVisible = shouldShow
    readout.style.display = shouldShow ? 'block' : 'none'
  }
})

function tick(timestamp) {
  try {
    requestAnimationFrame(tick)
  } catch (error) {
    reportFrameStepError(0, error)
  }
  if (!frameStepFailed[0]) try {
    collectRefreshSample(timestamp)
    rafCallbackCount++
  } catch (error) {
    reportFrameStepError(0, error)
  }
  if (refreshDivisor > 1 && !panels?.isAnyVisualAnimating?.() && rafCallbackCount % refreshDivisor !== 0) return
  const dt = lastRenderTimestamp === null ? 0 : Math.max(0, (timestamp - lastRenderTimestamp) / 1000)
  lastRenderTimestamp = timestamp
  const frameTimeMs = dt * 1000
  if (frameTimeMs > 0) {
    recordDeliveredFrame(timestamp, frameTimeMs)
    if (frameTimeMs > 50) recordPerfEvent(8, timestamp)
  }
  const t = timestamp / 1000
  let presenting = false
  let staticShadowPresentation = false
  if (!frameStepFailed[0]) try {
    presenting = panels.getMode() === 'present'
    staticShadowPresentation = presenter.getMode() === 'present'
    syncResourceQr()
  } catch (error) {
    reportFrameStepError(0, error)
  }

  if (!frameStepFailed[1]) try {
  if (staticShadowPresentation && savedShadowMode === null) {
    savedShadowMode = params.shadowMode
    sun.castShadow = savedShadowMode !== 'off'
    renderer.shadowMap.autoUpdate = false
    renderer.shadowMap.needsUpdate = true
  } else if (!staticShadowPresentation && savedShadowMode !== null) {
    sun.castShadow = savedShadowMode !== 'off'
    renderer.shadowMap.autoUpdate = savedShadowMode === 'dynamic'
    renderer.shadowMap.needsUpdate = savedShadowMode === 'static'
    savedShadowMode = null
  }

  if (staticShadowPresentation) {
    const totalSteps = Math.max(1, panels.count + 1)
    const stepIndex = presenter.isOutro() ? totalSteps : Math.max(0, presenter.getCurrentIndex() + 1)
    const targetProgress = Math.min(1, Math.max(0, stepIndex / totalSteps))
    if (!presentationSun.wasPresenting) {
      presentationSun.progress = targetProgress
      presentationSun.wasPresenting = true
    } else {
      const sunBlend = 1 - Math.exp(-3.5 * Math.max(0, dt))
      presentationSun.progress += (targetProgress - presentationSun.progress) * sunBlend
      const lightStillMoving = Math.abs(targetProgress - presentationSun.progress) >= 0.0005
      if (!lightStillMoving) {
        presentationSun.progress = targetProgress
      } else {
        presentationShadowAwaitingArrival = true
        presentationShadowSettleAt = -1
        if (sun.castShadow && timestamp - lastPresentationShadowRefresh >= PRESENTATION_SHADOW_REFRESH_INTERVAL_MS) {
          renderer.shadowMap.needsUpdate = true
          lastPresentationShadowRefresh = timestamp
        }
      }
      presentationLightTransitionActive = lightStillMoving
      const cameraInTransit = tween.active || tour.active || (introCamera.active && !introCamera.introActive)
      if (lightStillMoving || cameraInTransit) {
        presentationShadowSettleAt = -1
      } else if (presentationShadowAwaitingArrival && presentationShadowSettleAt < 0) {
        presentationShadowSettleAt = timestamp + PRESENTATION_SHADOW_SETTLE_DELAY_MS
      }
      if (presentationShadowSettleAt >= 0 && timestamp >= presentationShadowSettleAt) {
        if (sun.castShadow) renderer.shadowMap.needsUpdate = true
        lastPresentationShadowRefresh = timestamp
        presentationShadowSettleAt = -1
        presentationShadowAwaitingArrival = false
      }
    }
    const p = presentationSun.progress
    const az = THREE.MathUtils.lerp(28, 196, p)
    const el = THREE.MathUtils.lerp(14, 8, p) + Math.sin(p * Math.PI) * 35
    const warmth = Math.min(1, Math.pow(1 - p, 3) * 0.28 + Math.pow(p, 1.8) * 0.75)
    applySunAngles(az, el, warmth)
  } else {
    presentationLightTransitionActive = false
    presentationShadowSettleAt = -1
    presentationShadowAwaitingArrival = false
    if (presentationSun.wasPresenting) {
      presentationSun.wasPresenting = false
      placeSun()
    }
  }
  } catch (error) {
    reportFrameStepError(1, error)
  }

  // cinematic tour: arc-length uniform speed + trapezoid profile + damped gimbal
  if (!frameStepFailed[2]) try {
  if (introCamera.update(dt)) {
    // Intro and outro movements are independent of slide flight timing.
    if (introCamera.introActive
      && presenter.getMode() === 'present'
      && (presenter.getCurrentIndex() < 0 || presenter.isOutro())
      && !introPreviewsVisible) {
      panels.setResolutionWindow(-1)
      introPreviewsVisible = true
      syncResourceQr()
    }
  } else if (tour.active) {
    tour.t = Math.min(1, tour.t + dt / params.tourDuration)
    const s = trapezoid(tour.t, 0.18)

    // position: exact on the spline, constant speed thanks to getPointAt
    tour.curve.getPointAt(s, _tp)
    camera.position.copy(_tp)

    // desired orientation: look at the gaze target, rolled into the turn
    tourGaze(s, _tp, _tg)
    controls.target.copy(_tg)
    _tm.lookAt(camera.position, _tg, UP)
    _tq.setFromRotationMatrix(_tm)
    tour.curve.getTangentAt(s, _tt0)
    tour.curve.getTangentAt(Math.min(s + 0.02, 1), _tt1)
    const curl = _tt0.x * _tt1.z - _tt0.z * _tt1.x // signed xz turn over the window
    const arrived = tour.t >= 1
    // after arrival: settle — unwind the bank and let the gimbal fully converge
    // before handing off, so OrbitControls has nothing to snap to
    const bankTarget = arrived ? 0 : THREE.MathUtils.clamp(curl * 15 * params.tourBank, -0.5, 0.5)
    tour.bank = THREE.MathUtils.damp(tour.bank, bankTarget, 2.5, dt)
    _tq.multiply(_tqr.setFromAxisAngle(Z_AXIS, tour.bank))

    // gimbal: rotation chases the desired orientation with a max slew rate,
    // so it can never jump — 80°/s hard ceiling
    const angle = camera.quaternion.angleTo(_tq)
    if (angle > 1e-5) {
      const f = Math.min(1 - Math.exp(-3.2 * dt), (1.4 * dt) / angle)
      camera.quaternion.slerp(_tq, f)
    }

    if (arrived && angle < 0.001 && Math.abs(tour.bank) < 0.001) tour.active = false
  } else if (tween.active) {
    tween.t = Math.min(1, tween.t + dt / tween.duration)
    if (tween.retarget) {
      sampleRetargetCurve(camera.position, tween.p0, tween.p1, tween.startVelocity, tween.t, tween.duration)
      sampleRetargetCurve(controls.target, tween.t0, tween.t1, tween.startTargetVelocity, tween.t, tween.duration)
    } else {
      const e = EASINGS[params.flyEasing](tween.t)
      camera.position.lerpVectors(tween.p0, tween.p1, e)
      controls.target.lerpVectors(tween.t0, tween.t1, e)
    }
    camera.lookAt(controls.target)
    if (slideIdle.departureActive) {
      slideIdle.departureElapsed += dt
      const fadeT = Math.min(1, slideIdle.departureElapsed / slideIdle.departureDuration)
      const fade = 1 - fadeT * fadeT * (3 - 2 * fadeT)
      camera.position.addScaledVector(slideIdle.departureOffset, fade)
      if (fadeT >= 1) slideIdle.departureActive = false
    }
    if (tween.t >= 1) {
      const waitForSharpSlide = slideFlightTarget
        && !panels.isFullResolutionReady(slideFlightTargetIndex)
        && slideFlightWait < 0.24
      if (waitForSharpSlide) {
        // Buffer during the flight; if the GPU is still preparing the target
        // at arrival, hold briefly while its preview remains visible.
        slideFlightWait += dt
        tween.velocity.set(0, 0, 0)
        tween.targetVelocity.set(0, 0, 0)
      } else {
        tween.active = false
        tween.retarget = false
        tween.velocity.set(0, 0, 0)
        tween.targetVelocity.set(0, 0, 0)
        slideIdle.departureActive = false
        syncOrbitControlsAfterFlight()
        recordPerfEvent(2)
        if (slideFlightTarget) {
          recordPerfEvent(3)
          recordPerfEvent(4)
          slideIdle.active = true
          slideIdle.elapsed = 0
          slideIdle.fade = 0
          slideIdle.amount = params.idleMotion
          slideIdle.basePosition.copy(camera.position)
          slideIdle.baseTarget.copy(controls.target)
          slideIdle.focusDistance = camera.position.distanceTo(controls.target)
          slideIdle.followPosition.copy(slideIdle.basePosition)
          slideIdle.followTarget.copy(slideIdle.baseTarget)
          slideIdle.followUp.copy(camera.up)
          slideIdle.followFocusDistance = slideIdle.focusDistance
          slideIdle.followActive = false
        }
        slideFlightTarget = false
        slideFlightTargetIndex = -1
      }
    }
    if (tween.active) {
      if (tween.t >= 1) {
        tween.velocity.set(0, 0, 0)
        tween.targetVelocity.set(0, 0, 0)
      } else {
        const safeDt = Math.max(dt, 1e-4)
        tween.velocity.subVectors(camera.position, tween.previousPosition).multiplyScalar(1 / safeDt)
        tween.targetVelocity.subVectors(controls.target, tween.previousTarget).multiplyScalar(1 / safeDt)
      }
      tween.previousPosition.copy(camera.position)
      tween.previousTarget.copy(controls.target)
    }
  } else {
    controls.update()
  }

  if (slideIdle.active && !tween.active && !tour.active) {
    slideIdle.elapsed += dt
    const fadeT = Math.min(1, slideIdle.elapsed / 1.5)
    slideIdle.fade = fadeT * fadeT * (3 - 2 * fadeT)
    slideIdle.amount += (params.idleMotion - slideIdle.amount) * (1 - Math.exp(-dt / 1.5))
    if (Math.abs(slideIdle.amount - params.idleMotion) < 1e-4) slideIdle.amount = params.idleMotion
    if (slideIdle.followActive) {
      const followBlend = 1 - Math.exp(-dt * 20)
      slideIdle.basePosition.lerp(slideIdle.followPosition, followBlend)
      slideIdle.baseTarget.lerp(slideIdle.followTarget, followBlend)
      camera.up.lerp(slideIdle.followUp, followBlend).normalize()
      slideIdle.focusDistance += (slideIdle.followFocusDistance - slideIdle.focusDistance) * followBlend
      if (slideIdle.basePosition.distanceToSquared(slideIdle.followPosition) < 1e-5
        && slideIdle.baseTarget.distanceToSquared(slideIdle.followTarget) < 1e-5
        && camera.up.distanceToSquared(slideIdle.followUp) < 1e-5) {
        slideIdle.basePosition.copy(slideIdle.followPosition)
        slideIdle.baseTarget.copy(slideIdle.followTarget)
        camera.up.copy(slideIdle.followUp)
        slideIdle.focusDistance = slideIdle.followFocusDistance
        slideIdle.followActive = false
      }
    }
    controls.target.copy(slideIdle.baseTarget)
    camera.position.copy(slideIdle.basePosition)
    camera.position.add(getIdleOffset(
      _idleOffset,
      slideIdle.basePosition,
      slideIdle.baseTarget,
      slideIdle.elapsed,
      slideIdle.fade,
      slideIdle.amount,
    ))
    camera.lookAt(controls.target)
  }

  if (slideIdle.followActive && !slideIdle.active && !tween.active && !tour.active) {
    const followBlend = 1 - Math.exp(-dt * 20)
    camera.position.lerp(slideIdle.followPosition, followBlend)
    controls.target.lerp(slideIdle.followTarget, followBlend)
    camera.up.lerp(slideIdle.followUp, followBlend).normalize()
    camera.lookAt(controls.target)
    if (camera.position.distanceToSquared(slideIdle.followPosition) < 1e-5
      && controls.target.distanceToSquared(slideIdle.followTarget) < 1e-5
      && camera.up.distanceToSquared(slideIdle.followUp) < 1e-5) {
      camera.position.copy(slideIdle.followPosition)
      controls.target.copy(slideIdle.followTarget)
      camera.up.copy(slideIdle.followUp)
      camera.lookAt(controls.target)
      slideIdle.followActive = false
    }
  }
  } catch (error) {
    reportFrameStepError(2, error)
  }

  // refresh camera matrices NOW so DOM projections match this frame's render
  // (otherwise labels are projected with last frame's matrices and lag behind)
  if (!frameStepFailed[3]) try {
  camera.updateMatrixWorld()
  const activeSlideIndex = presenter.isOutro() ? -1 : presenter.getCurrentIndex()
  if (readoutEnabled) {
    const fadeStartedAt = performance.now()
    panels.updateOcclusionFades(camera, activeSlideIndex, dt, params.slideFade !== 'off')
    perfFadeCpuMs += performance.now() - fadeStartedAt
    perfBreakdownFrameCount++
    perfBreakdownElapsed += dt
  } else {
    panels.updateOcclusionFades(camera, activeSlideIndex, dt, params.slideFade !== 'off')
  }
  panels.updateFloatingCards(dt, t)
  } catch (error) {
    reportFrameStepError(3, error)
  }

  if (!params.paused && !frameStepFailed[4]) try {
    if (hud3.group.visible && (hud3.platform.visible || hud3.hasPulses)) hud3.update(dt, t, params)
  } catch (error) {
    reportFrameStepError(4, error)
  }
  if (!params.paused && !frameStepFailed[5]) try {
    if (cone.group.visible) cone.update(dt, t, mouse, params)
  } catch (error) {
    reportFrameStepError(5, error)
  }

  // terrain scan ripple progress
  if (!frameStepFailed[6] && scanStart >= 0) try {
    const p = (performance.now() / 1000 - scanStart) / params.scanDuration
    if (p >= 1) {
      scanStart = -1
      terrain.mapUniforms.uScanT.value = -1
    } else {
      terrain.mapUniforms.uScanT.value = p
    }
  } catch (error) {
    reportFrameStepError(6, error)
  }

  if (!frameStepFailed[7]) try {
  const openingTitleFocus = presenter.getMode() === 'present' && (presenter.getCurrentIndex() === -1 || presenter.isOutro())
  if (params.autoFocus || openingTitleFocus) {
    const activeSlideForDof = presenter.isOutro() ? -1 : presenter.getCurrentIndex()
    const cardFocusOffset = activeSlideForDof >= 0 ? panels.getCardFocusZOffset(activeSlideForDof) : 0
    if (slideIdle.active && !tween.active && !tour.active) {
      params.focusDistance = Math.max(0.5, slideIdle.focusDistance - cardFocusOffset)
    } else {
      const slideIndex = activeSlideForDof
      const slideTarget = slideIndex >= 0 ? panels.getPanels()[slideIndex]?.mesh.position : null
      if (slideTarget) {
        params.focusDistance = Math.max(0.5, camera.position.distanceTo(slideTarget) - cardFocusOffset)
      } else if (openingTitleFocus) {
        openingTitle.getFocusPoint(_focusTarget)
        params.focusDistance = camera.position.distanceTo(_focusTarget)
      } else {
        params.focusDistance = camera.position.distanceTo(cone.getFocusPoint())
      }
    }
  }
  dof.cocMaterial.worldFocusDistance = params.focusDistance
  } catch (error) {
    reportFrameStepError(7, error)
  }

  if (!frameStepFailed[8]) try {
  if (hud2.visible) {
    fps += (1 / Math.max(dt, 1e-4) - fps) * 0.05
    const sph = _cameraSpherical.setFromVector3(_cameraOffset.subVectors(camera.position, controls.target))
    const secs = Math.floor(t)
    _hudFrameData.conePoint = cone.getFocusPoint()
    _hudFrameData.az = THREE.MathUtils.radToDeg(sph.theta)
    _hudFrameData.el = 90 - THREE.MathUtils.radToDeg(sph.phi)
    _hudFrameData.focus = params.focusDistance
    _hudFrameData.fps = fps
    if (secs !== _lastHudClockSecond) {
      _lastHudClockSecond = secs
      _hudFrameData.clock = `${String(Math.floor(secs / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}`
    }
    _hudFrameData.coneAlt = cone.group.position.y
    _hudFrameData.spin = params.coneSpin
    hudUpdateElapsed += dt
    if (hudUpdateElapsed >= 0.1) {
      hudUpdateElapsed %= 0.1
      hud2.update(dt, camera, window.innerWidth, window.innerHeight, _hudFrameData)
    }
  } else {
    hudUpdateElapsed = 0
  }
  } catch (error) {
    reportFrameStepError(8, error)
  }

  if (!frameStepFailed[13]) try {
    updateShadowFreezeForFrame()
  } catch (error) {
    reportFrameStepError(13, error)
  }
  if (!frameStepFailed[9]) try {
    // Keep the active slide crisp throughout a presentation flight. Autofocus
    // follows the moving camera, but the depth-of-field pass can still blur the
    // slide while its plane crosses the focus range; resume it after arrival.
    const cameraInTransit = presenter.getMode() === 'present'
      && (tween.active || tour.active || introCamera.active)
    dofPass.enabled = params.bokehScale > 0 && !cameraInTransit
    composer.render(dt)
  } catch (error) {
    reportFrameStepError(9, error)
  }
  if (!frameStepFailed[10]) try {
    if (pendingSlideSync && !tween.active && !tour.active && !introCamera.active) schedulePendingSlideSync()
  } catch (error) {
    reportFrameStepError(10, error)
  }
  if (!frameStepFailed[11]) try {
    if (panels.hasPendingTextureRefresh && !tween.active && !tour.active && !introCamera.active) {
      schedulePanelTextureFlush()
    }
  } catch (error) {
    reportFrameStepError(11, error)
  }
  if (!frameStepFailed[12]) try {
    const shouldShowReadout = readoutEnabled && !presenting
    if (readoutVisible !== shouldShowReadout) {
      readoutVisible = shouldShowReadout
      readout.style.display = shouldShowReadout ? 'block' : 'none'
    }
    if (shouldShowReadout) {
      readoutUpdateElapsed += dt
      if (readoutUpdateElapsed >= 0.25) {
        readoutUpdateElapsed %= 0.25
        updatePerformanceReadout(timestamp)
      }
    }
  } catch (error) {
    reportFrameStepError(12, error)
  }
}

async function warmRendererBeforeAnimation() {
  assertTerrainReady()
  await slideFontReady
  panels.prepareTextures()
  recordPerfEvent(6)
  let warmupTimeoutId = 0
  const warmupTimeout = new Promise((resolve, reject) => {
    warmupTimeoutId = setTimeout(() => reject(new Error('Renderer warm-up did not finish within 15 seconds')), 15000)
  })
  const initialPanelMode = panels.getMode()
  const originalVisibility = []
  scene.traverse((object) => {
    originalVisibility.push([object, object.visible])
    object.visible = true
  })
  try {
    panels.setMode('edit')
    await Promise.race([renderer.compileAsync(scene, camera), warmupTimeout])
    panels.setMode('present')
    await Promise.race([renderer.compileAsync(scene, camera), warmupTimeout])
  } finally {
    clearTimeout(warmupTimeoutId)
    panels.setMode(initialPanelMode)
    for (let i = 0; i < originalVisibility.length; i++) {
      originalVisibility[i][0].visible = originalVisibility[i][1]
    }
  }

  const renderToScreen = composer.renderToScreen
  try {
    composer.renderToScreen = false
    composer.render(0)
  } finally {
    composer.renderToScreen = renderToScreen
  }
  recordPerfEvent(9)
  requestAnimationFrame(tick)
}

warmRendererBeforeAnimation().catch((error) => {
  console.error('Renderer warm-up failed:', error)
  window.__showAppError?.(error)
  requestAnimationFrame(tick)
})

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight
  camera.updateProjectionMatrix()
  renderer.setSize(window.innerWidth, window.innerHeight)
  composer.setSize(window.innerWidth, window.innerHeight)
})
