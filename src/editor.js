import './editor.css'
import defaultSlidesData from './slides.json'
import {
  SETTINGS_STORAGE_KEY,
  SLIDE_BACKGROUND_REVISION,
  SLIDE_CONTENT_REVISION,
  loadStoredSettings,
  isValidSlide,
  restoreSlidesInto,
  applyDefaultSlideContent,
  normalizeSlidesToSixteenByNine,
  renumberSlides,
  saveSlidesToStorage,
  cloneSlideData,
  createNewSlideEntry,
  applyPresentationBackgroundStyle,
  migrateSlidesToV2,
  migrateSlideToElements,
  saveRecoverySnapshot,
  loadRecoverySnapshot,
  applyStyleToAllSlides,
  exportDeckBundle,
  importDeckBundle,
} from './slide-store.js'
import { saveImageAsset, deleteImageAsset } from './asset-store.js'
import { discoverLocalFonts, getCachedLocalFonts } from './system-fonts.js'
import {
  renderSlideToCanvas,
  resolveSlideStyle,
  resolveElementStyle,
  resolveFontCss,
  DEFAULT_TEXT_STYLE,
  DEFAULT_SHAPE_STYLE,
  SLIDE_DEFAULTS,
  PADDING_RATIOS,
} from './slide-renderer.js'

const THEME_PRESETS = [
  {
    name: 'Frosted Dark',
    style: {
      bgType: 'linear',
      bgColor: '#1F1C1A',
      bgColor2: '#171513',
      bgAngle: 180,
      bgAlphaEnabled: true,
      bgAlphaAngle: 180,
      bgAlphaMidpoint: 0.85,
      bgAlphaStartOpacity: 0.78,
      bgAlphaMidOpacity: 0.78,
      bgAlphaEndOpacity: 0.55,
      paperGrain: false,
      contourLines: true,
    },
  },
  {
    name: 'Warm Paper',
    style: {
      bgType: 'solid',
      bgColor: '#dcccae',
      bgAlphaEnabled: false,
      paperGrain: true,
      contourLines: false,
    },
  },
  {
    name: 'Obsidian',
    style: {
      bgType: 'linear',
      bgColor: '#16191f',
      bgColor2: '#232933',
      bgAngle: 145,
      bgAlphaEnabled: false,
      paperGrain: false,
      contourLines: false,
    },
  },
  {
    name: 'Midnight',
    style: {
      bgType: 'linear',
      bgColor: '#0f172a',
      bgColor2: '#1e3a5f',
      bgAngle: 135,
      bgAlphaEnabled: false,
      paperGrain: false,
      contourLines: false,
    },
  },
  {
    name: 'Forest Slate',
    style: {
      bgType: 'linear',
      bgColor: '#172620',
      bgColor2: '#263d33',
      bgAngle: 160,
      bgAlphaEnabled: false,
      paperGrain: false,
      contourLines: false,
    },
  },
  {
    name: 'Minimal Ivory',
    style: {
      bgType: 'solid',
      bgColor: '#f5f3ee',
      bgAlphaEnabled: false,
      paperGrain: false,
      contourLines: false,
    },
  },
]

const OBJECT_LABELS = {
  text: 'Text Box',
  title: 'Text Box',
  subtitle: 'Text Box',
  body: 'Text Box',
  bullets: 'Bullet List',
  rect: 'Rectangle',
  circle: 'Circle',
  triangle: 'Triangle',
  line: 'Line',
  image: 'Image',
}

const TEXT_TYPES = new Set(['text', 'title', 'subtitle', 'body', 'bullets'])
const SHAPE_TYPES = new Set(['rect', 'circle', 'triangle', 'line'])

export function initSlideEditor() {
  document.title = 'MONOLITH — Slide Studio'
  document.body.className = 'se-body'
  document.body.innerHTML = ''

  const slides = defaultSlidesData.map(cloneSlideData)
  const stored = loadStoredSettings()
  if (stored?.slides) {
    restoreSlidesInto(slides, stored.slides)
  }
  if (stored?.slideContentRevision !== SLIDE_CONTENT_REVISION) {
    applyDefaultSlideContent(slides, defaultSlidesData)
    saveSlidesToStorage(slides, { slideContentRevision: SLIDE_CONTENT_REVISION })
  }
  normalizeSlidesToSixteenByNine(slides)
  if (stored?.slideBackgroundRevision !== SLIDE_BACKGROUND_REVISION) {
    applyPresentationBackgroundStyle(slides)
    saveSlidesToStorage(slides, { slideBackgroundRevision: SLIDE_BACKGROUND_REVISION })
  }

  const recoveryCandidate = loadRecoverySnapshot()
  let migrationBackupAt = Number(stored?.slideMigrationBackupAt) || 0
  let recoveryAvailable = recoveryCandidate && (
    recoveryCandidate.savedAt > (Number(stored?.slideSavedAt) || 0)
    || migrationBackupAt === recoveryCandidate.savedAt
  )
    ? recoveryCandidate
    : null
  let migrationBackupFailed = false
  let migrationSaveFailed = false
  const slidesBeforeV2Migration = slides.map(cloneSlideData)
  if (stored?.slideSchemaMigrationDisabled !== true && migrateSlidesToV2(slides)) {
    const backupResult = saveRecoverySnapshot(slidesBeforeV2Migration)
    const migrationBackup = backupResult.ok ? loadRecoverySnapshot() : null
    migrationBackupFailed = !migrationBackup
    if (migrationBackup) {
      recoveryAvailable = migrationBackup
      migrationBackupAt = migrationBackup.savedAt
      const saveResult = saveSlidesToStorage(slides, {
        slideSavedAt: Date.now(),
        slideMigrationBackupAt: migrationBackup.savedAt,
      })
      migrationSaveFailed = !saveResult.ok
    } else {
      slides.splice(0, slides.length, ...slidesBeforeV2Migration.map(cloneSlideData))
    }
  }

  let selectedIndex = slides.length > 0 ? 0 : -1
  const urlSlide = Number(new URLSearchParams(window.location.search).get('slide'))
  if (Number.isInteger(urlSlide) && urlSlide >= 1 && urlSlide <= slides.length) {
    selectedIndex = urlSlide - 1
  }

  let inlineEditingId = null
  let selectedObjectId = null
  let dragState = null
  let insertMode = null
  let replaceImageTargetId = null
  let hasUnsavedChanges = false

  const undoStack = []
  const redoStack = []

  function snapshotState() {
    return {
      slides: slides.map(cloneSlideData),
      selectedIndex,
      selectedObjectId,
    }
  }

  function pushUndoSnapshot() {
    undoStack.push(snapshotState())
    if (undoStack.length > 40) undoStack.shift()
    redoStack.length = 0
    updateHistoryButtons()
  }

  const shell = document.createElement('div')
  shell.className = 'se-shell'
  shell.innerHTML = `
    <header class="se-topbar">
      <div class="se-topbar-left">
        <div class="se-brand">
          <span class="se-brand-sq"></span>
          <span>MONOLITH // STUDIO</span>
        </div>
        <button type="button" class="se-btn" id="se-undo" title="Undo (Ctrl+Z)">↶ Undo</button>
        <button type="button" class="se-btn" id="se-redo" title="Redo (Ctrl+Y)">↷ Redo</button>
      </div>

      <div class="se-topbar-center">
        <button type="button" class="se-btn" id="se-prev" title="Previous slide">← Prev</button>
        <div class="se-slide-counter" id="se-counter">Slide 0 / 0</div>
        <button type="button" class="se-btn" id="se-next" title="Next slide">Next →</button>
      </div>

      <div class="se-topbar-right">
        <span class="se-status is-saved" id="se-status">Saved</span>
        <button type="button" class="se-btn se-btn-primary" id="se-save" title="Save &amp; create recovery point (Ctrl+S)">Save</button>
        <button type="button" class="se-btn" id="se-recover" title="Restore the last recovery point" hidden>Recover saved work</button>
        <button type="button" class="se-btn" id="se-import-btn" title="Open a portable deck backup">Open Backup</button>
        <input type="file" id="se-import-file" accept=".json,application/json" hidden />
        <button type="button" class="se-btn" id="se-export-btn" title="Download a portable deck backup with images">Backup</button>
        <a class="se-btn" href="./" target="_blank" rel="noopener">Dev Mode ↗</a>
        <a class="se-btn" href="./?presentation=1" target="_blank" rel="noopener">Present ↗</a>
      </div>
    </header>

    <div class="se-main">
      <!-- LEFT: SLIDE LIST -->
      <aside class="se-sidebar-left">
        <div class="se-pane-head">
          <span>Slides</span>
          <span id="se-total-count">0</span>
        </div>
        <div class="se-deck-actions">
          <button type="button" class="se-btn se-btn-primary se-btn-sm" id="se-add">+ New</button>
          <button type="button" class="se-btn se-btn-sm" id="se-dup" title="Duplicate slide">Dup</button>
          <button type="button" class="se-btn se-btn-sm" id="se-up" title="Move slide earlier">↑</button>
          <button type="button" class="se-btn se-btn-sm" id="se-down" title="Move slide later">↓</button>
          <button type="button" class="se-btn se-btn-sm se-btn-danger" id="se-del" title="Delete slide">Del</button>
        </div>
        <div class="se-slide-list" id="se-slide-list"></div>
      </aside>

      <!-- CENTER: INSERT BAR + PAPER CANVAS -->
      <main class="se-stage">
        <div class="se-insert-bar" role="toolbar" aria-label="Insert tools">
          <button type="button" class="se-btn se-tool-btn is-active" data-tool="select" title="Select &amp; move objects (Esc)">Select</button>
          <span class="se-bar-sep"></span>
          <button type="button" class="se-btn se-tool-btn" data-tool="text" title="Click or drag on the slide to add text">Text</button>
          <button type="button" class="se-btn" id="se-add-image" title="Insert an image from your computer">Image</button>
          <button type="button" class="se-btn se-tool-btn" data-tool="rect" title="Draw a rectangle">Rectangle</button>
          <button type="button" class="se-btn se-tool-btn" data-tool="circle" title="Draw a circle">Circle</button>
          <button type="button" class="se-btn se-tool-btn" data-tool="triangle" title="Draw a triangle">Triangle</button>
          <button type="button" class="se-btn se-tool-btn" data-tool="line" title="Draw a line or arrow">Line</button>
          <span class="se-bar-sep"></span>
          <button type="button" class="se-btn se-btn-danger" id="se-clear-slide" title="Clear all text, images, and shapes on this slide (undoable)">Clear Slide</button>
          <input type="file" id="se-object-image-file" accept="image/png,image/jpeg,image/webp" hidden />
        </div>

        <div class="se-canvas-wrap" id="se-canvas-wrap">
          <div class="se-canvas-box" id="se-canvas-box">
            <canvas class="se-preview-canvas" id="se-preview-canvas"></canvas>
            <div class="se-hit-layer" id="se-hit-layer"></div>
          </div>
        </div>

        <div class="se-stage-footer">
          <span class="se-stage-hint" id="se-stage-hint">Click any object to select · Double-click text to edit · Ctrl+S to save</span>
          <div class="se-pose-bar" id="se-pose-bar"></div>
        </div>
      </main>

      <!-- RIGHT: CONTEXTUAL INSPECTOR -->
      <aside class="se-inspector">
        <div class="se-pane-head">
          <span id="se-inspector-title">Slide &amp; Background</span>
          <button type="button" class="se-btn se-btn-sm" id="se-deselect-btn" hidden>Done</button>
        </div>

        <div class="se-inspector-body">
          <!-- ARRANGE (shown for any selected object) -->
          <section class="se-insp-section" id="se-sec-arrange" hidden>
            <div class="se-insp-title">Arrange</div>
            <div class="se-insp-row">
              <button type="button" class="se-btn se-btn-sm" id="se-send-back">Send Back</button>
              <button type="button" class="se-btn se-btn-sm" id="se-bring-front">Bring Forward</button>
              <button type="button" class="se-btn se-btn-sm se-btn-danger" id="se-remove-object">Remove</button>
            </div>
          </section>

          <!-- TEXT INSPECTOR -->
          <section class="se-insp-section" id="se-sec-text" hidden>
            <div class="se-insp-title">Typography</div>
            <div class="se-insp-row">
              <input class="se-input se-grow" id="se-el-font" list="se-font-options" aria-label="Font family" placeholder="Font family" />
              <datalist id="se-font-options"></datalist>
              <button type="button" class="se-btn se-btn-sm" id="se-find-fonts" title="Load installed system fonts">Scan</button>
            </div>
            <div class="se-insp-row">
              <label class="se-field-inline">Size
                <input class="se-input se-num-input" id="se-font-size" type="number" min="10" max="220" step="1" />
              </label>
              <div class="se-btn-group">
                <button type="button" class="se-btn se-btn-sm" id="se-el-bold" title="Bold"><b>B</b></button>
                <button type="button" class="se-btn se-btn-sm" id="se-el-italic" title="Italic"><i>I</i></button>
                <button type="button" class="se-btn se-btn-sm" id="se-el-underline" title="Underline"><u>U</u></button>
              </div>
            </div>
            <div class="se-insp-row">
              <div class="se-btn-group se-grow">
                <button type="button" class="se-btn se-btn-sm se-grow" data-el-align="left">Left</button>
                <button type="button" class="se-btn se-btn-sm se-grow" data-el-align="center">Center</button>
                <button type="button" class="se-btn se-btn-sm se-grow" data-el-align="right">Right</button>
              </div>
            </div>

            <div class="se-insp-subtitle">Color &amp; Effects</div>
            <div class="se-insp-row">
              <label class="se-field-inline">Text <input type="color" class="se-color-btn" id="se-el-color" /></label>
              <label class="se-field-inline">Opacity <input type="range" class="se-range-sm" id="se-el-opacity" min="0" max="1" step="0.05" /></label>
            </div>
            <div class="se-insp-row">
              <label class="se-field-inline">Outline <input type="color" class="se-color-btn" id="se-el-outline-color" /></label>
              <input type="range" class="se-range-sm se-grow" id="se-el-outline-width" min="0" max="0.10" step="0.004" title="Outline thickness (0 = off)" />
            </div>
            <div class="se-insp-row">
              <button type="button" class="se-btn se-btn-sm" id="se-el-grad-toggle">Gradient</button>
              <input type="color" class="se-color-btn" id="se-el-grad-color2" title="Gradient end color" />
              <button type="button" class="se-btn se-btn-sm" id="se-el-shadow-toggle">Shadow</button>
              <input type="color" class="se-color-btn" id="se-el-shadow-color" title="Shadow color" />
            </div>
            <div class="se-insp-row">
              <span class="se-mini-label">Shadow Blur</span>
              <input type="range" class="se-range-sm se-grow" id="se-el-shadow-blur" min="0" max="40" step="2" />
              <span class="se-mini-label se-val" id="se-el-shadow-blur-val">12px</span>
            </div>
          </section>

          <!-- SHAPE INSPECTOR -->
          <section class="se-insp-section" id="se-sec-shape" hidden>
            <div class="se-insp-title">Shape Style</div>
            <div class="se-insp-row" id="se-shape-fill-row">
              <label class="se-field-inline">Fill <input type="color" class="se-color-btn" id="se-shape-fill" /></label>
              <label class="se-field-inline se-grow">Opacity <input type="range" class="se-range-sm se-grow" id="se-shape-fill-opacity" min="0" max="1" step="0.01" /></label>
            </div>
            <div class="se-insp-row">
              <label class="se-field-inline">Line <input type="color" class="se-color-btn" id="se-shape-stroke" /></label>
              <label class="se-field-inline">Width <input type="number" class="se-input se-num-input" id="se-shape-stroke-width" min="0" max="20" step="0.5" /></label>
            </div>
            <div class="se-insp-row">
              <span class="se-mini-label">Line Opacity</span>
              <input type="range" class="se-range-sm se-grow" id="se-shape-stroke-opacity" min="0" max="1" step="0.01" />
            </div>
            <div class="se-insp-row" id="se-shape-radius-row">
              <span class="se-mini-label">Corners</span>
              <input type="range" class="se-range-sm se-grow" id="se-shape-radius" min="0" max="0.5" step="0.01" />
            </div>
            <div class="se-insp-row" id="se-line-arrow-row">
              <span class="se-mini-label">Arrow</span>
              <select class="se-select se-grow" id="se-line-arrow">
                <option value="none">No arrow</option>
                <option value="end">Arrow at end</option>
                <option value="both">Arrows at both ends</option>
              </select>
            </div>
          </section>

          <!-- IMAGE INSPECTOR -->
          <section class="se-insp-section" id="se-sec-image" hidden>
            <div class="se-insp-title">Image</div>
            <div class="se-insp-row">
              <button type="button" class="se-btn se-btn-sm se-grow" id="se-replace-image">Replace Image…</button>
              <select class="se-select" id="se-object-image-fit" title="Image fit mode">
                <option value="contain">Contain</option>
                <option value="cover">Cover</option>
                <option value="stretch">Stretch</option>
              </select>
            </div>
            <div class="se-insp-row">
              <span class="se-mini-label">Opacity</span>
              <input type="range" class="se-range-sm se-grow" id="se-object-image-opacity" min="0" max="1" step="0.01" />
            </div>
            <div class="se-insp-row">
              <span class="se-mini-label">Corners</span>
              <input type="range" class="se-range-sm se-grow" id="se-object-image-radius" min="0" max="0.5" step="0.01" />
            </div>
          </section>

          <!-- SLIDE & BACKGROUND INSPECTOR -->
          <section class="se-insp-section" id="se-sec-slide">
            <div class="se-insp-title">Themes</div>
            <div class="se-preset-grid" id="se-preset-row"></div>

            <div class="se-insp-subtitle">Background Fill</div>
            <div class="se-insp-row">
              <select class="se-select se-grow" id="se-bg-type">
                <option value="solid">Solid Color</option>
                <option value="linear">Linear Gradient</option>
                <option value="radial">Radial Gradient</option>
              </select>
              <input type="color" class="se-color-btn" id="se-bg-color" title="Base color" />
              <input type="color" class="se-color-btn" id="se-bg-color2" title="Blend color" />
            </div>
            <div class="se-insp-row">
              <span class="se-mini-label">Angle</span>
              <input type="range" class="se-range-sm se-grow" id="se-bg-angle" min="0" max="360" step="5" />
              <span class="se-mini-label se-val" id="se-bg-angle-val">135°</span>
              <button type="button" class="se-btn se-btn-sm" id="se-paper-grain">Grain</button>
            </div>

            <div class="se-insp-subtitle">Transparency Fade</div>
            <div class="se-insp-row">
              <button type="button" class="se-btn se-btn-sm" id="se-bg-fade-toggle">Fade Overlay</button>
              <input type="color" class="se-color-btn" id="se-bg-fade-color" title="Fade tint" />
              <input type="range" class="se-range-sm se-grow" id="se-bg-fade-angle" min="0" max="360" step="5" title="Fade angle" />
              <span class="se-mini-label se-val" id="se-bg-fade-angle-val">90°</span>
            </div>
            <div class="se-insp-row">
              <span class="se-mini-label">Start</span>
              <input type="range" class="se-range-sm se-grow" id="se-bg-fade-start" min="0" max="1" step="0.01" />
              <span class="se-mini-label se-val" id="se-bg-fade-start-val">0%</span>
            </div>
            <div class="se-insp-row">
              <span class="se-mini-label">End</span>
              <input type="range" class="se-range-sm se-grow" id="se-bg-fade-end" min="0" max="1" step="0.01" />
              <span class="se-mini-label se-val" id="se-bg-fade-end-val">22%</span>
            </div>

            <div class="se-insp-subtitle">Background Image</div>
            <div class="se-insp-row">
              <button type="button" class="se-btn se-btn-sm se-btn-primary se-grow" id="se-bg-img-upload">Upload…</button>
              <input type="file" id="se-bg-img-file" accept="image/png,image/jpeg,image/webp" hidden />
              <select class="se-select" id="se-bg-img-fit">
                <option value="cover">Cover</option>
                <option value="contain">Contain</option>
                <option value="stretch">Stretch</option>
              </select>
              <button type="button" class="se-btn se-btn-sm se-btn-danger" id="se-bg-img-remove">Remove</button>
            </div>
            <div class="se-insp-row">
              <span class="se-mini-label">Opacity</span>
              <input type="range" class="se-range-sm se-grow" id="se-bg-img-opacity" min="0.1" max="1" step="0.05" />
            </div>
            <div class="se-insp-row">
              <span class="se-mini-label">Dim</span>
              <input type="range" class="se-range-sm se-grow" id="se-bg-overlay-opacity" min="0" max="0.85" step="0.05" />
              <input type="color" class="se-color-btn" id="se-bg-overlay-color" title="Overlay tint" />
            </div>

            <div class="se-insp-subtitle">Apply Style to All Slides</div>
            <div class="se-insp-row">
              <button type="button" class="se-btn se-btn-sm se-grow" id="se-apply-bg-all">Background</button>
              <button type="button" class="se-btn se-btn-sm se-grow" id="se-apply-text-all">Text Style</button>
              <button type="button" class="se-btn se-btn-sm se-grow" id="se-apply-both-all">Both</button>
            </div>
            <div class="se-insp-row">
              <button type="button" class="se-btn se-btn-sm se-grow" id="se-reset-style">Reset Slide Style</button>
            </div>
          </section>
        </div>
      </aside>
    </div>
  `
  document.body.appendChild(shell)

  const el = {
    undo: document.getElementById('se-undo'),
    redo: document.getElementById('se-redo'),
    prev: document.getElementById('se-prev'),
    next: document.getElementById('se-next'),
    counter: document.getElementById('se-counter'),
    status: document.getElementById('se-status'),
    saveBtn: document.getElementById('se-save'),
    recoverBtn: document.getElementById('se-recover'),
    importBtn: document.getElementById('se-import-btn'),
    importFile: document.getElementById('se-import-file'),
    exportBtn: document.getElementById('se-export-btn'),
    add: document.getElementById('se-add'),
    dup: document.getElementById('se-dup'),
    up: document.getElementById('se-up'),
    down: document.getElementById('se-down'),
    del: document.getElementById('se-del'),
    totalCount: document.getElementById('se-total-count'),
    list: document.getElementById('se-slide-list'),
    toolBtns: Array.from(document.querySelectorAll('[data-tool]')),
    addImage: document.getElementById('se-add-image'),
    clearSlide: document.getElementById('se-clear-slide'),
    objectImageFile: document.getElementById('se-object-image-file'),
    canvasWrap: document.getElementById('se-canvas-wrap'),
    canvasBox: document.getElementById('se-canvas-box'),
    canvas: document.getElementById('se-preview-canvas'),
    hitLayer: document.getElementById('se-hit-layer'),
    stageHint: document.getElementById('se-stage-hint'),
    poseBar: document.getElementById('se-pose-bar'),
    inspectorTitle: document.getElementById('se-inspector-title'),
    deselectBtn: document.getElementById('se-deselect-btn'),
    secArrange: document.getElementById('se-sec-arrange'),
    secText: document.getElementById('se-sec-text'),
    secShape: document.getElementById('se-sec-shape'),
    secImage: document.getElementById('se-sec-image'),
    secSlide: document.getElementById('se-sec-slide'),
    sendBack: document.getElementById('se-send-back'),
    bringFront: document.getElementById('se-bring-front'),
    removeObject: document.getElementById('se-remove-object'),
    elFont: document.getElementById('se-el-font'),
    fontOptions: document.getElementById('se-font-options'),
    findFonts: document.getElementById('se-find-fonts'),
    fontSize: document.getElementById('se-font-size'),
    elBold: document.getElementById('se-el-bold'),
    elItalic: document.getElementById('se-el-italic'),
    elUnderline: document.getElementById('se-el-underline'),
    elAlignBtns: Array.from(document.querySelectorAll('[data-el-align]')),
    elColor: document.getElementById('se-el-color'),
    elOpacity: document.getElementById('se-el-opacity'),
    elOutlineColor: document.getElementById('se-el-outline-color'),
    elOutlineWidth: document.getElementById('se-el-outline-width'),
    elGradToggle: document.getElementById('se-el-grad-toggle'),
    elGradColor2: document.getElementById('se-el-grad-color2'),
    elShadowToggle: document.getElementById('se-el-shadow-toggle'),
    elShadowColor: document.getElementById('se-el-shadow-color'),
    elShadowBlur: document.getElementById('se-el-shadow-blur'),
    elShadowBlurVal: document.getElementById('se-el-shadow-blur-val'),
    shapeFillRow: document.getElementById('se-shape-fill-row'),
    shapeFill: document.getElementById('se-shape-fill'),
    shapeFillOpacity: document.getElementById('se-shape-fill-opacity'),
    shapeStroke: document.getElementById('se-shape-stroke'),
    shapeStrokeWidth: document.getElementById('se-shape-stroke-width'),
    shapeStrokeOpacity: document.getElementById('se-shape-stroke-opacity'),
    shapeRadiusRow: document.getElementById('se-shape-radius-row'),
    shapeRadius: document.getElementById('se-shape-radius'),
    lineArrowRow: document.getElementById('se-line-arrow-row'),
    lineArrow: document.getElementById('se-line-arrow'),
    replaceImage: document.getElementById('se-replace-image'),
    objectImageFit: document.getElementById('se-object-image-fit'),
    objectImageOpacity: document.getElementById('se-object-image-opacity'),
    objectImageRadius: document.getElementById('se-object-image-radius'),
    presetRow: document.getElementById('se-preset-row'),
    bgType: document.getElementById('se-bg-type'),
    bgColor: document.getElementById('se-bg-color'),
    bgColor2: document.getElementById('se-bg-color2'),
    bgAngle: document.getElementById('se-bg-angle'),
    bgAngleVal: document.getElementById('se-bg-angle-val'),
    paperGrain: document.getElementById('se-paper-grain'),
    bgFadeToggle: document.getElementById('se-bg-fade-toggle'),
    bgFadeColor: document.getElementById('se-bg-fade-color'),
    bgFadeAngle: document.getElementById('se-bg-fade-angle'),
    bgFadeAngleVal: document.getElementById('se-bg-fade-angle-val'),
    bgFadeStart: document.getElementById('se-bg-fade-start'),
    bgFadeStartVal: document.getElementById('se-bg-fade-start-val'),
    bgFadeEnd: document.getElementById('se-bg-fade-end'),
    bgFadeEndVal: document.getElementById('se-bg-fade-end-val'),
    bgImgUpload: document.getElementById('se-bg-img-upload'),
    bgImgFile: document.getElementById('se-bg-img-file'),
    bgImgFit: document.getElementById('se-bg-img-fit'),
    bgImgRemove: document.getElementById('se-bg-img-remove'),
    bgImgOpacity: document.getElementById('se-bg-img-opacity'),
    bgOverlayOpacity: document.getElementById('se-bg-overlay-opacity'),
    bgOverlayColor: document.getElementById('se-bg-overlay-color'),
    applyBgAll: document.getElementById('se-apply-bg-all'),
    applyTextAll: document.getElementById('se-apply-text-all'),
    applyBothAll: document.getElementById('se-apply-both-all'),
    resetStyle: document.getElementById('se-reset-style'),
  }

  function populateFontDatalist(families) {
    el.fontOptions.replaceChildren()
    for (const family of families) {
      const option = document.createElement('option')
      option.value = family
      el.fontOptions.appendChild(option)
    }
  }
  populateFontDatalist(getCachedLocalFonts())

  function setStatus(text, state = 'saved') {
    el.status.textContent = text
    el.status.classList.toggle('is-saved', state === 'saved')
    el.status.classList.toggle('is-unsaved', state === 'unsaved')
    el.status.classList.toggle('is-error', state === 'error')
  }

  function markUnsaved(message = 'Unsaved changes') {
    hasUnsavedChanges = true
    setStatus(message, 'unsaved')
  }

  function persistSlides(explicitSave = false) {
    const extra = { slideSavedAt: Date.now() }
    const res = saveSlidesToStorage(slides, extra)
    if (res.ok) {
      hasUnsavedChanges = false
      if (explicitSave) setStatus('Saved (Ctrl+S)', 'saved')
      else setStatus('Saved automatically', 'saved')
    } else {
      hasUnsavedChanges = true
      setStatus('Unsaved — save failed (use Backup)', 'error')
    }
    return res
  }

  function saveNow() {
    const recovery = saveRecoverySnapshot(slides)
    const saved = persistSlides(true)
    if (!saved.ok) {
      if (recovery.ok) {
        recoveryAvailable = loadRecoverySnapshot()
        el.recoverBtn.hidden = !recoveryAvailable
      }
      setStatus('Unsaved — save failed (use Backup)', 'error')
    } else if (!recovery.ok) {
      setStatus('Saved (recovery copy unavailable)', 'saved')
    } else {
      recoveryAvailable = null
      el.recoverBtn.hidden = true
      setStatus('Saved (Ctrl+S)', 'saved')
    }
  }

  el.saveBtn.addEventListener('click', saveNow)

  if (recoveryAvailable) {
    el.recoverBtn.hidden = false
  }
  if (migrationBackupFailed) {
    setStatus('Original slides kept; recovery storage unavailable', 'error')
  } else if (migrationSaveFailed) {
    setStatus('Converted in memory — press Ctrl+S or Backup', 'error')
  }

  el.recoverBtn.addEventListener('click', () => {
    const snapshot = loadRecoverySnapshot() || recoveryAvailable
    if (!snapshot?.slides) return
    pushUndoSnapshot()
    const hasLegacySlides = snapshot.slides.some((item) => !(item?.schemaVersion >= 2 && Array.isArray(item?.elements)))
    restoreSlidesInto(slides, snapshot.slides)
    normalizeSlidesToSixteenByNine(slides)
    renumberSlides(slides)
    const result = saveSlidesToStorage(slides, {
      slideSavedAt: Date.now(),
      slideMigrationBackupAt: 0,
      slideSchemaMigrationDisabled: hasLegacySlides,
    })
    selectSlide(0)
    if (result.ok) {
      hasUnsavedChanges = false
      migrationBackupAt = 0
      recoveryAvailable = null
      el.recoverBtn.hidden = true
      setStatus(hasLegacySlides ? 'Original slides restored' : 'Recovery copy restored', 'saved')
    } else {
      markUnsaved('Restored in window — press Ctrl+S')
    }
  })

  function setTool(tool) {
    insertMode = tool === 'select' ? null : tool
    el.toolBtns.forEach((btn) => {
      const active = (btn.dataset.tool === 'select' && !insertMode) || btn.dataset.tool === insertMode
      btn.classList.toggle('is-active', active)
    })
    el.canvasBox.classList.toggle('is-inserting', Boolean(insertMode))
    if (insertMode === 'text') {
      el.stageHint.textContent = 'Click or drag on the slide to add text, then type immediately · Esc to cancel'
    } else if (insertMode) {
      el.stageHint.textContent = `Click or drag on the slide to draw a ${insertMode} · Esc to cancel`
    } else {
      el.stageHint.textContent = 'Click any object to select · Double-click text to edit · Ctrl+S to save'
    }
  }

  el.toolBtns.forEach((btn) => {
    btn.addEventListener('click', () => setTool(btn.dataset.tool))
  })

  function updateHistoryButtons() {
    el.undo.disabled = undoStack.length === 0
    el.redo.disabled = redoStack.length === 0
  }

  function currentSlide() {
    return selectedIndex >= 0 && selectedIndex < slides.length ? slides[selectedIndex] : null
  }

  function selectedObject() {
    const slide = currentSlide()
    return slide?.elements?.find((item) => item.id === selectedObjectId) || null
  }

  function ensureElements(slide) {
    if (!slide) return []
    if (!Array.isArray(slide.elements)) {
      migrateSlideToElements(slide, el.canvas)
    }
    return slide.elements
  }

  function getFontSizeFraction(style) {
    if (Number.isFinite(style?.fontSize) && style.fontSize > 0) return style.fontSize
    return 0.04 * (Number(style?.sizeScale) || 1)
  }

  function createFreeformElement(type, { x = 0.12, y = 0.14, w, h, openEditor = false, persist = true } = {}) {
    const slide = currentSlide()
    if (!slide) return null
    if (persist) pushUndoSnapshot()
    const items = ensureElements(slide)
    const id = `el_${Date.now().toString(36)}_${items.length}_${Math.random().toString(36).slice(2, 5)}`

    let element
    if (type === 'line') {
      const x1 = x
      const y1 = y
      const x2 = Math.min(0.96, x1 + (w || 0.22))
      const y2 = Math.min(0.96, y1 + (h || 0.0))
      element = {
        id,
        type: 'line',
        x: Math.min(x1, x2),
        y: Math.min(y1, y2),
        w: Math.max(0.02, Math.abs(x2 - x1)),
        h: Math.max(0.02, Math.abs(y2 - y1)),
        x1,
        y1,
        x2,
        y2,
        style: {
          strokeColor: DEFAULT_SHAPE_STYLE.strokeColor,
          strokeOpacity: 0.75,
          strokeWidth: 3,
          arrowEnd: 'none',
          opacity: 1,
        },
      }
    } else if (SHAPE_TYPES.has(type)) {
      const boxW = w || (type === 'circle' ? 0.14 : 0.24)
      const boxH = h || (type === 'circle' ? boxW * 16 / 9 : 0.18)
      element = {
        id,
        type,
        x: Math.min(x, 1 - boxW),
        y: Math.min(y, 1 - boxH),
        w: boxW,
        h: boxH,
        style: { ...DEFAULT_SHAPE_STYLE },
      }
    } else {
      const boxW = w || 0.46
      const boxH = h || 0.14
      element = {
        id,
        type: 'text',
        x: Math.min(x, 1 - boxW),
        y: Math.min(y, 1 - boxH),
        w: boxW,
        h: boxH,
        text: '',
        style: { ...DEFAULT_TEXT_STYLE },
      }
    }

    items.push(element)
    selectedObjectId = element.id
    if (persist) {
      persistSlides()
      syncInspector()
      renderPreview()
      if (openEditor && TEXT_TYPES.has(element.type)) openInlineEditor(element.id)
    }
    return element
  }

  // Theme Presets
  THEME_PRESETS.forEach((preset) => {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'se-btn se-btn-sm se-preset-btn'
    btn.innerHTML = `<span class="se-swatch" style="background:${preset.style.bgColor}"></span><span>${preset.name}</span>`
    btn.addEventListener('click', () => {
      const slide = currentSlide()
      if (!slide) return
      pushUndoSnapshot()
      slide.style = { ...(slide.style || {}), ...preset.style }
      persistSlides()
      syncInspector()
      renderPreview()
      renderSlideList()
    })
    el.presetRow.appendChild(btn)
  })

  function ensureSlideStyle(slide) {
    if (!slide.style || typeof slide.style !== 'object') slide.style = {}
    return slide.style
  }

  function updateSlideStyleProp(key, value) {
    const slide = currentSlide()
    if (!slide) return
    const s = ensureSlideStyle(slide)
    if (value === SLIDE_DEFAULTS[key]) delete s[key]
    else s[key] = value
    if (Object.keys(s).length === 0) delete slide.style
    persistSlides()
    syncInspector()
    renderPreview()
    renderSlideList()
  }

  function updateSelectedStyleProp(prop, value) {
    const slide = currentSlide()
    const selected = selectedObject()
    if (!slide || !selected) return
    if (!selected.style || typeof selected.style !== 'object') selected.style = {}
    selected.style[prop] = value
    persistSlides()
    syncInspector()
    renderPreview()
    if (TEXT_TYPES.has(selected.type)) renderSlideList()
  }

  function sizeCanvasBox() {
    const slide = currentSlide()
    const aspect = slide ? slide.w / slide.h : 16 / 9
    const wrapW = Math.max(200, el.canvasWrap.clientWidth - 20)
    const wrapH = Math.max(150, el.canvasWrap.clientHeight - 20)
    let boxW = wrapW
    let boxH = boxW / aspect
    if (boxH > wrapH) {
      boxH = wrapH
      boxW = boxH * aspect
    }
    el.canvasBox.style.width = `${Math.round(boxW)}px`
    el.canvasBox.style.height = `${Math.round(boxH)}px`
  }

  window.addEventListener('resize', sizeCanvasBox)

  function getTextStyleForElement(slide, item) {
    const baseKey = item?.type === 'title' || item?.type === 'subtitle' || item?.type === 'bullets'
      ? item.type
      : 'body'
    return { ...resolveElementStyle(slide, baseKey), ...(item?.style || {}) }
  }

  function computeInplaceStyle(item) {
    const slide = currentSlide()
    if (!slide || !item) return null
    const elStyle = getTextStyleForElement(slide, item)
    const boxH = el.canvasBox.clientHeight
    if (!boxH) return null

    const defaultFactor = item.type === 'title' ? 0.068 : item.type === 'subtitle' ? 0.044 : 0.04
    const fontFraction = Number.isFinite(elStyle.fontSize) && elStyle.fontSize > 0
      ? elStyle.fontSize
      : defaultFactor * (Number(elStyle.sizeScale) || 1)
    const cssFontSize = Math.max(10, boxH * fontFraction)
    const lineHeight = Number.isFinite(elStyle.lineHeight) && elStyle.lineHeight > 0 ? elStyle.lineHeight : 1.35
    const outlineWidthPx = Number.isFinite(elStyle.outlineWidth) ? cssFontSize * elStyle.outlineWidth : cssFontSize * 0.032

    return {
      fontSize: cssFontSize,
      lineHeight,
      fontStack: resolveFontCss(elStyle.fontFamily),
      fontWeight: elStyle.bold ? 'bold' : '500',
      fontStyle: elStyle.italic ? 'italic' : 'normal',
      color: elStyle.color || '#000000',
      textAlign: elStyle.align || 'left',
      textDecoration: elStyle.underline ? 'underline' : 'none',
      opacity: Number.isFinite(elStyle.opacity) ? elStyle.opacity : 1,
      outline: outlineWidthPx > 0 ? `${Math.max(0.5, outlineWidthPx).toFixed(2)}px ${elStyle.outlineColor || '#ffffff'}` : '0',
      shadow: elStyle.shadowEnabled ? `0 1px ${Number(elStyle.shadowBlur) || 0}px ${elStyle.shadowColor || '#000000'}` : 'none',
    }
  }

  function renderHitBoxes() {
    el.hitLayer.innerHTML = ''
    if (inlineEditingId) return
    const slide = currentSlide()
    if (!slide) return
    const items = Array.isArray(slide.elements) ? slide.elements : []

    for (const item of items) {
      const box = document.createElement('div')
      const isSelected = selectedObjectId === item.id
      box.className = `se-hit-box${isSelected ? ' is-active' : ''}${item.type === 'image' ? ' is-image-item' : ''}`
      const left = item.type === 'line' && Number.isFinite(item.x1) ? Math.min(item.x1, item.x2) : item.x
      const top = item.type === 'line' && Number.isFinite(item.y1) ? Math.min(item.y1, item.y2) : item.y
      const width = item.type === 'line' && Number.isFinite(item.x1) ? Math.max(0.02, Math.abs(item.x2 - item.x1)) : item.w
      const height = item.type === 'line' && Number.isFinite(item.y1) ? Math.max(0.02, Math.abs(item.y2 - item.y1)) : item.h

      box.style.left = `${(left * 100).toFixed(2)}%`
      box.style.top = `${(top * 100).toFixed(2)}%`
      box.style.width = `${(width * 100).toFixed(2)}%`
      box.style.height = `${(height * 100).toFixed(2)}%`

      box.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || inlineEditingId || insertMode) return
        e.stopPropagation()
        const isResize = e.target.classList.contains('se-resize-handle')
        selectedObjectId = item.id
        dragState = {
          id: item.id,
          pointerX: e.clientX,
          pointerY: e.clientY,
          startX: left,
          startY: top,
          startW: width,
          startH: height,
          startX1: item.x1,
          startY1: item.y1,
          startX2: item.x2,
          startY2: item.y2,
          mode: isResize ? 'resize' : 'move',
          moved: false,
          undoPushed: false,
        }
        syncInspector()
        renderHitBoxes()
      })

      box.addEventListener('dblclick', (e) => {
        if (insertMode) return
        e.stopPropagation()
        if (TEXT_TYPES.has(item.type)) openInlineEditor(item.id)
      })

      if (isSelected) {
        const handle = document.createElement('span')
        handle.className = 'se-resize-handle'
        handle.title = 'Drag to resize'
        box.appendChild(handle)
      }
      el.hitLayer.appendChild(box)
    }
  }

  // Click / drag on paper canvas
  el.canvasBox.addEventListener('pointerdown', (e) => {
    if (inlineEditingId || e.button !== 0) return

    if (!insertMode) {
      if (e.target === el.canvas || e.target === el.canvasBox || e.target === el.hitLayer) {
        selectedObjectId = null
        syncInspector()
        renderHitBoxes()
      }
      return
    }

    const rect = el.canvasBox.getBoundingClientRect()
    const x = Math.max(0, Math.min(0.96, (e.clientX - rect.left) / Math.max(1, rect.width)))
    const y = Math.max(0, Math.min(0.96, (e.clientY - rect.top) / Math.max(1, rect.height)))
    const type = insertMode
    pushUndoSnapshot()
    const item = createFreeformElement(type, { x, y, w: 0.02, h: 0.02, openEditor: false, persist: false })
    if (!item) return

    dragState = {
      id: item.id,
      pointerX: e.clientX,
      pointerY: e.clientY,
      startX: x,
      startY: y,
      startW: item.w,
      startH: item.h,
      mode: 'create',
      moved: false,
      undoPushed: true,
    }
    renderPreview()
    e.preventDefault()
  })

  window.addEventListener('pointermove', (e) => {
    if (!dragState) return
    const slide = currentSlide()
    const item = slide?.elements?.find((candidate) => candidate.id === dragState.id)
    if (!item) return
    const rect = el.canvasBox.getBoundingClientRect()
    const dx = (e.clientX - dragState.pointerX) / Math.max(1, rect.width)
    const dy = (e.clientY - dragState.pointerY) / Math.max(1, rect.height)
    if (!dragState.moved && Math.hypot(dx, dy) < 0.004) return

    if (!dragState.moved && !dragState.undoPushed) {
      pushUndoSnapshot()
      dragState.undoPushed = true
    }
    dragState.moved = true
    markUnsaved()

    if (dragState.mode === 'create') {
      const nowX = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)))
      const nowY = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)))
      if (item.type === 'line') {
        item.x1 = dragState.startX
        item.y1 = dragState.startY
        item.x2 = nowX
        item.y2 = nowY
        item.x = Math.min(item.x1, item.x2)
        item.y = Math.min(item.y1, item.y2)
        item.w = Math.max(0.02, Math.abs(item.x2 - item.x1))
        item.h = Math.max(0.02, Math.abs(item.y2 - item.y1))
      } else {
        item.x = Math.min(dragState.startX, nowX)
        item.y = Math.min(dragState.startY, nowY)
        item.w = Math.max(0.04, Math.abs(nowX - dragState.startX))
        item.h = Math.max(0.04, Math.abs(nowY - dragState.startY))
        if (item.type === 'circle') {
          const sizeW = Math.max(item.w, item.h * 9 / 16)
          const endX = dragState.startX + Math.sign(nowX - dragState.startX || 1) * sizeW
          const endY = dragState.startY + Math.sign(nowY - dragState.startY || 1) * sizeW * 16 / 9
          item.x = Math.max(0, Math.min(dragState.startX, endX))
          item.y = Math.max(0, Math.min(dragState.startY, endY))
          item.w = Math.min(sizeW, 1 - item.x, (1 - item.y) * 9 / 16)
          item.h = item.w * 16 / 9
        }
      }
    } else if (item.type === 'line') {
      if (dragState.mode === 'resize') {
        const sx = Math.max(0.02, dragState.startW + dx) / Math.max(0.02, dragState.startW)
        const sy = Math.max(0.02, dragState.startH + dy) / Math.max(0.02, dragState.startH)
        item.x1 = dragState.startX + (dragState.startX1 - dragState.startX) * sx
        item.y1 = dragState.startY + (dragState.startY1 - dragState.startY) * sy
        item.x2 = dragState.startX + (dragState.startX2 - dragState.startX) * sx
        item.y2 = dragState.startY + (dragState.startY2 - dragState.startY) * sy
      } else {
        item.x1 = Math.max(0, Math.min(1, dragState.startX1 + dx))
        item.y1 = Math.max(0, Math.min(1, dragState.startY1 + dy))
        item.x2 = Math.max(0, Math.min(1, dragState.startX2 + dx))
        item.y2 = Math.max(0, Math.min(1, dragState.startY2 + dy))
      }
      item.x = Math.min(item.x1, item.x2)
      item.y = Math.min(item.y1, item.y2)
      item.w = Math.max(0.02, Math.abs(item.x2 - item.x1))
      item.h = Math.max(0.02, Math.abs(item.y2 - item.y1))
    } else if (dragState.mode === 'resize') {
      item.w = Math.max(0.05, Math.min(1 - dragState.startX, dragState.startW + dx))
      item.h = Math.max(0.04, Math.min(1 - dragState.startY, dragState.startH + dy))
      if (item.type === 'circle') {
        item.w = Math.min(Math.max(item.w, item.h * 9 / 16), 1 - item.x, (1 - item.y) * 9 / 16)
        item.h = item.w * 16 / 9
      }
    } else {
      item.x = Math.max(0, Math.min(1 - item.w, dragState.startX + dx))
      item.y = Math.max(0, Math.min(1 - item.h, dragState.startY + dy))
    }
    renderPreview()
  })

  window.addEventListener('pointerup', () => {
    if (!dragState) return
    const finished = dragState
    dragState = null

    if (finished.mode === 'create') {
      const slide = currentSlide()
      const item = slide?.elements?.find((candidate) => candidate.id === finished.id)
      if (item) {
        if (!finished.moved) {
          if (item.type === 'line') {
            item.x2 = Math.min(0.96, item.x1 + 0.22)
            item.y2 = item.y1
            item.w = item.x2 - item.x1
            item.h = 0.02
          } else if (item.type === 'text') {
            item.w = Math.min(0.46, 1 - item.x)
            item.h = Math.min(0.14, 1 - item.y)
          } else if (item.type === 'circle') {
            item.w = Math.min(0.14, 1 - item.x, (1 - item.y) * 9 / 16)
            item.h = item.w * 16 / 9
          } else {
            item.w = Math.min(0.24, 1 - item.x)
            item.h = Math.min(0.18, 1 - item.y)
          }
        } else if (item.type === 'text') {
          item.w = Math.max(0.14, item.w)
          item.h = Math.max(0.08, item.h)
        }
        setTool('select')
        persistSlides()
        syncInspector()
        renderPreview()
        if (item.type === 'text') {
          openInlineEditor(item.id)
        }
      }
    } else if (finished.moved) {
      persistSlides()
      renderPreview()
    }
  })

  /* ─── In-Place Text Editing ─── */
  function openInlineEditor(itemId) {
    const slide = currentSlide()
    const item = slide?.elements?.find((candidate) => candidate.id === itemId)
    if (!slide || !item || !TEXT_TYPES.has(item.type)) return

    selectedObjectId = item.id
    inlineEditingId = item.id
    syncInspector()
    el.hitLayer.innerHTML = ''

    const renderWithoutTarget = () => {
      renderSlideToCanvas(el.canvas, slide, slide.w, slide.h, {
        longSideTarget: 1440,
        skipElement: item.id,
        onImageReady: () => renderWithoutTarget(),
      })
    }
    renderWithoutTarget()

    const inplace = computeInplaceStyle(item)
    const overlay = document.createElement('div')
    overlay.className = 'se-inplace-edit'
    overlay.style.left = `${(item.x * 100).toFixed(2)}%`
    overlay.style.top = `${(item.y * 100).toFixed(2)}%`
    overlay.style.width = `${(item.w * 100).toFixed(2)}%`
    overlay.style.minHeight = `${(item.h * 100).toFixed(2)}%`

    if (inplace) {
      overlay.style.fontSize = `${inplace.fontSize.toFixed(1)}px`
      overlay.style.lineHeight = String(inplace.lineHeight)
      overlay.style.fontFamily = inplace.fontStack
      overlay.style.fontWeight = inplace.fontWeight
      overlay.style.fontStyle = inplace.fontStyle
      overlay.style.color = inplace.color
      overlay.style.textAlign = inplace.textAlign
      overlay.style.textDecoration = inplace.textDecoration
      overlay.style.opacity = String(inplace.opacity)
      overlay.style.webkitTextStroke = inplace.outline
      overlay.style.textShadow = inplace.shadow
    }

    overlay.setAttribute('contenteditable', 'true')
    overlay.setAttribute('spellcheck', 'false')
    overlay.setAttribute('data-placeholder', 'Type here…')

    const initialVal = item.type === 'bullets'
      ? (Array.isArray(item.items) ? item.items.join('\n') : '')
      : (item.text || '')
    if (initialVal) overlay.innerText = initialVal

    el.hitLayer.appendChild(overlay)
    el.hitLayer.style.pointerEvents = 'auto'

    overlay.focus()
    const range = document.createRange()
    range.selectNodeContents(overlay)
    range.collapse(false)
    const sel = window.getSelection()
    sel.removeAllRanges()
    sel.addRange(range)

    pushUndoSnapshot()

    let saveTimer = null
    const flushText = () => {
      const val = overlay.innerText || ''
      if (item.type === 'bullets') {
        item.items = val.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
      } else {
        item.text = val
      }
      renderSlideList()
      renderWithoutTarget()
    }

    overlay.addEventListener('input', () => {
      markUnsaved()
      flushText()
      if (saveTimer) window.clearTimeout(saveTimer)
      saveTimer = window.setTimeout(() => {
        saveTimer = null
        persistSlides()
      }, 280)
    })

    const closeInline = () => {
      if (!inlineEditingId) return
      if (saveTimer) {
        window.clearTimeout(saveTimer)
        saveTimer = null
      }
      document.removeEventListener('mousedown', onOutsideClick, true)
      // Remove empty newly created text boxes if left completely blank
      const val = (overlay.innerText || '').trim()
      if (!val && slide.elements) {
        const idx = slide.elements.findIndex((c) => c.id === item.id)
        if (idx >= 0) {
          slide.elements.splice(idx, 1)
          if (selectedObjectId === item.id) selectedObjectId = null
        }
      }
      inlineEditingId = null
      el.hitLayer.style.pointerEvents = 'none'
      persistSlides()
      renderSlideList()
      syncInspector()
      renderPreview()
    }

    overlay.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) {
        e.preventDefault()
        closeInline()
      }
    })

    const onOutsideClick = (e) => {
      if (!el.hitLayer.contains(e.target)) {
        closeInline()
      }
    }
    requestAnimationFrame(() => {
      document.addEventListener('mousedown', onOutsideClick, true)
    })
  }

  function renderPreview() {
    sizeCanvasBox()
    const slide = currentSlide()
    if (!slide) {
      el.poseBar.innerHTML = '<span>No slide selected</span>'
      return
    }
    renderSlideToCanvas(el.canvas, slide, slide.w, slide.h, {
      longSideTarget: 1440,
      skipElement: inlineEditingId,
      onImageReady: () => renderPreview(),
    })
    renderHitBoxes()

    const heightLabel = slide.yAbsolute
      ? `y: <b>${Number(slide.y || 0).toFixed(2)}</b>`
      : `lift: <b>${Number(slide.lift ?? 3).toFixed(2)}</b>`
    el.poseBar.innerHTML = `
      <span>#${String(slide.n).padStart(2, '0')}</span>
      <span>${Number(slide.w).toFixed(2)}×${Number(slide.h).toFixed(2)}</span>
      <span>Pos ${Number(slide.x).toFixed(2)}, ${Number(slide.z).toFixed(2)}</span>
      <span>${heightLabel}</span>
      <span>RotY ${Number(slide.rotY || 0).toFixed(1)}°</span>
    `
  }

  function renderSlideList() {
    el.totalCount.textContent = String(slides.length)
    el.list.innerHTML = ''
    slides.forEach((slide, idx) => {
      const style = resolveSlideStyle(slide)
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = `se-slide-item${idx === selectedIndex ? ' is-selected' : ''}`
      const textItems = Array.isArray(slide.elements)
        ? slide.elements.filter((item) => TEXT_TYPES.has(item.type))
        : []
      const firstTitle = textItems[0]?.text?.trim() || slide.title?.trim() || ''
      const secondText = textItems[1]?.text?.trim().split(/\r?\n/)[0]
        || slide.subtitle?.trim()
        || `${slide.elements?.length || 0} item${(slide.elements?.length || 0) === 1 ? '' : 's'}`

      const thumbBg = style.bgType === 'linear'
        ? `linear-gradient(${style.bgAngle}deg, ${style.bgColor}, ${style.bgColor2})`
        : style.bgColor

      btn.innerHTML = `
        <span class="se-slide-thumb" style="background:${thumbBg}">${String(slide.n).padStart(2, '0')}</span>
        <span class="se-slide-meta">
          <div class="se-slide-title${firstTitle ? '' : ' is-blank'}"></div>
          <div class="se-slide-sub"></div>
        </span>
      `
      btn.querySelector('.se-slide-title').textContent = firstTitle || 'Blank slide'
      btn.querySelector('.se-slide-sub').textContent = secondText
      btn.addEventListener('click', () => selectSlide(idx))
      el.list.appendChild(btn)
    })

    const activeBtn = el.list.children[selectedIndex]
    if (activeBtn) activeBtn.scrollIntoView({ block: 'nearest' })
  }

  function syncInspector() {
    const slide = currentSlide()
    const hasSlide = Boolean(slide)

    el.prev.disabled = !hasSlide || selectedIndex <= 0
    el.next.disabled = !hasSlide || selectedIndex >= slides.length - 1
    el.dup.disabled = !hasSlide
    el.up.disabled = !hasSlide || selectedIndex <= 0
    el.down.disabled = !hasSlide || selectedIndex >= slides.length - 1
    el.del.disabled = !hasSlide || slides.length <= 1
    el.clearSlide.disabled = !hasSlide
    el.counter.textContent = hasSlide ? `Slide ${selectedIndex + 1} / ${slides.length}` : 'Slide 0 / 0'

    const selected = selectedObject()
    const isText = Boolean(selected && TEXT_TYPES.has(selected.type))
    const isShape = Boolean(selected && SHAPE_TYPES.has(selected.type))
    const isImage = Boolean(selected && selected.type === 'image')

    el.deselectBtn.hidden = !selected
    el.secArrange.hidden = !selected
    el.secText.hidden = !isText
    el.secShape.hidden = !isShape
    el.secImage.hidden = !isImage
    el.secSlide.hidden = Boolean(selected)

    el.inspectorTitle.textContent = selected
      ? (OBJECT_LABELS[selected.type] || 'Object')
      : 'Slide & Background'

    if (!slide) return

    if (isText) {
      const st = getTextStyleForElement(slide, selected)
      el.elFont.value = st.fontFamily || 'sans'
      el.fontSize.value = String(Math.round(getFontSizeFraction(st) * 1080))
      el.elBold.classList.toggle('is-active', Boolean(st.bold))
      el.elItalic.classList.toggle('is-active', Boolean(st.italic))
      el.elUnderline.classList.toggle('is-active', Boolean(st.underline))
      el.elAlignBtns.forEach((b) => b.classList.toggle('is-active', b.dataset.elAlign === (st.align || 'left')))
      el.elColor.value = st.color || '#000000'
      el.elOpacity.value = String(Number.isFinite(st.opacity) ? st.opacity : 1)
      el.elOutlineColor.value = st.outlineColor || '#ffffff'
      el.elOutlineWidth.value = String(Number.isFinite(st.outlineWidth) ? st.outlineWidth : 0.032)
      el.elGradToggle.classList.toggle('is-active', Boolean(st.gradientEnabled))
      el.elGradColor2.value = st.gradientColor2 || '#4FB3A9'
      el.elShadowToggle.classList.toggle('is-active', Boolean(st.shadowEnabled))
      el.elShadowColor.value = st.shadowColor || '#000000'
      el.elShadowBlur.value = String(Number.isFinite(st.shadowBlur) ? st.shadowBlur : 12)
      el.elShadowBlurVal.textContent = `${Number.isFinite(st.shadowBlur) ? st.shadowBlur : 12}px`
      return
    }

    if (isShape) {
      const st = { ...DEFAULT_SHAPE_STYLE, ...(selected.style || {}) }
      const isLine = selected.type === 'line'
      el.shapeFillRow.hidden = isLine
      el.shapeRadiusRow.hidden = selected.type !== 'rect'
      el.lineArrowRow.hidden = !isLine
      el.shapeFill.value = st.fillColor
      el.shapeFillOpacity.value = String(st.fillOpacity)
      el.shapeStroke.value = st.strokeColor
      el.shapeStrokeWidth.value = String(st.strokeWidth)
      el.shapeStrokeOpacity.value = String(st.strokeOpacity)
      el.shapeRadius.value = String(st.cornerRadius)
      el.lineArrow.value = st.arrowEnd || 'none'
      return
    }

    if (isImage) {
      const st = selected.style || {}
      el.objectImageFit.value = selected.fit || 'contain'
      el.objectImageOpacity.value = String(Number.isFinite(st.opacity) ? st.opacity : 1)
      el.objectImageRadius.value = String(Number.isFinite(st.cornerRadius) ? st.cornerRadius : 0)
      return
    }

    const style = resolveSlideStyle(slide)
    el.bgType.value = style.bgType
    el.bgColor.value = style.bgColor
    el.bgColor2.value = style.bgColor2
    el.bgAngle.value = String(style.bgAngle)
    el.bgAngleVal.textContent = `${style.bgAngle}°`
    el.paperGrain.classList.toggle('is-active', style.paperGrain)
    el.bgFadeToggle.classList.toggle('is-active', style.bgFadeEnabled)
    el.bgFadeColor.value = style.bgFadeColor
    el.bgFadeAngle.value = String(style.bgFadeAngle)
    el.bgFadeAngleVal.textContent = `${style.bgFadeAngle}°`
    el.bgFadeStart.value = String(style.bgFadeStartOpacity)
    el.bgFadeStartVal.textContent = `${Math.round(style.bgFadeStartOpacity * 100)}%`
    el.bgFadeEnd.value = String(style.bgFadeEndOpacity)
    el.bgFadeEndVal.textContent = `${Math.round(style.bgFadeEndOpacity * 100)}%`
    el.bgImgFit.value = style.bgImageFit
    el.bgImgOpacity.value = String(style.bgImageOpacity)
    el.bgOverlayOpacity.value = String(style.bgOverlayOpacity)
    el.bgOverlayColor.value = style.bgOverlayColor
    el.bgImgRemove.disabled = !style.bgImageId
  }

  function selectSlide(index) {
    inlineEditingId = null
    selectedObjectId = null
    dragState = null
    el.hitLayer.style.pointerEvents = 'none'
    selectedIndex = slides.length === 0 ? -1 : Math.max(0, Math.min(slides.length - 1, index))
    renderSlideList()
    syncInspector()
    renderPreview()
  }

  // Clear current slide content (undoable, preserves background/style & 3D pose)
  el.clearSlide.addEventListener('click', () => {
    const slide = currentSlide()
    if (!slide) return
    const hasContent = (Array.isArray(slide.elements) && slide.elements.length > 0)
      || Boolean(slide.title || slide.subtitle || slide.body || (Array.isArray(slide.bullets) && slide.bullets.length))
    if (!hasContent) {
      setStatus('Slide is already blank', 'saved')
      return
    }
    pushUndoSnapshot()
    slide.schemaVersion = 2
    slide.elements = []
    delete slide.title
    delete slide.subtitle
    delete slide.body
    delete slide.bullets
    delete slide.legacyContent
    selectedObjectId = null
    inlineEditingId = null
    persistSlides()
    renderSlideList()
    syncInspector()
    renderPreview()
    setStatus('Slide cleared (Ctrl+Z to undo)', 'saved')
  })

  // Inspector Deselect
  el.deselectBtn.addEventListener('click', () => {
    selectedObjectId = null
    syncInspector()
    renderHitBoxes()
  })

  // Arrange
  function moveSelectedLayer(direction) {
    const slide = currentSlide()
    if (!slide?.elements || !selectedObjectId) return
    const index = slide.elements.findIndex((item) => item.id === selectedObjectId)
    const nextIndex = Math.max(0, Math.min(slide.elements.length - 1, index + direction))
    if (index < 0 || nextIndex === index) return
    pushUndoSnapshot()
    const [item] = slide.elements.splice(index, 1)
    slide.elements.splice(nextIndex, 0, item)
    persistSlides()
    renderPreview()
    syncInspector()
  }
  el.sendBack.addEventListener('click', () => moveSelectedLayer(-1))
  el.bringFront.addEventListener('click', () => moveSelectedLayer(1))

  function removeSelectedObject() {
    const slide = currentSlide()
    if (!slide?.elements || !selectedObjectId) return
    const index = slide.elements.findIndex((item) => item.id === selectedObjectId)
    if (index < 0) return
    pushUndoSnapshot()
    slide.elements.splice(index, 1)
    selectedObjectId = null
    persistSlides()
    renderSlideList()
    syncInspector()
    renderPreview()
  }
  el.removeObject.addEventListener('click', removeSelectedObject)

  // Typography controls
  el.elFont.addEventListener('change', () => {
    const font = el.elFont.value.trim()
    if (!font) return
    pushUndoSnapshot()
    updateSelectedStyleProp('fontFamily', font)
  })
  el.findFonts.addEventListener('click', async () => {
    setStatus('Checking system fonts…', 'saved')
    const result = await discoverLocalFonts()
    populateFontDatalist(result.fonts)
    setStatus(
      result.granted
        ? `${result.fonts.length} fonts loaded`
        : 'Type any font name or allow font access',
      result.granted ? 'saved' : 'unsaved',
    )
  })
  el.fontSize.addEventListener('change', () => {
    const px = Math.max(10, Math.min(220, Number(el.fontSize.value) || 43))
    pushUndoSnapshot()
    updateSelectedStyleProp('fontSize', Number((px / 1080).toFixed(4)))
  })
  el.elBold.addEventListener('click', () => {
    const slide = currentSlide()
    const selected = selectedObject()
    if (!slide || !selected) return
    pushUndoSnapshot()
    updateSelectedStyleProp('bold', !getTextStyleForElement(slide, selected).bold)
  })
  el.elItalic.addEventListener('click', () => {
    const slide = currentSlide()
    const selected = selectedObject()
    if (!slide || !selected) return
    pushUndoSnapshot()
    updateSelectedStyleProp('italic', !getTextStyleForElement(slide, selected).italic)
  })
  el.elUnderline.addEventListener('click', () => {
    const slide = currentSlide()
    const selected = selectedObject()
    if (!slide || !selected) return
    pushUndoSnapshot()
    updateSelectedStyleProp('underline', !getTextStyleForElement(slide, selected).underline)
  })
  el.elAlignBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      pushUndoSnapshot()
      updateSelectedStyleProp('align', btn.dataset.elAlign)
    })
  })
  el.elColor.addEventListener('input', () => updateSelectedStyleProp('color', el.elColor.value))
  el.elOpacity.addEventListener('input', () => updateSelectedStyleProp('opacity', Number(el.elOpacity.value)))
  el.elOutlineColor.addEventListener('input', () => updateSelectedStyleProp('outlineColor', el.elOutlineColor.value))
  el.elOutlineWidth.addEventListener('input', () => updateSelectedStyleProp('outlineWidth', Number(el.elOutlineWidth.value)))
  el.elGradToggle.addEventListener('click', () => {
    const slide = currentSlide()
    const selected = selectedObject()
    if (!slide || !selected) return
    pushUndoSnapshot()
    updateSelectedStyleProp('gradientEnabled', !getTextStyleForElement(slide, selected).gradientEnabled)
  })
  el.elGradColor2.addEventListener('input', () => {
    updateSelectedStyleProp('gradientColor2', el.elGradColor2.value)
    updateSelectedStyleProp('gradientEnabled', true)
  })
  el.elShadowToggle.addEventListener('click', () => {
    const slide = currentSlide()
    const selected = selectedObject()
    if (!slide || !selected) return
    pushUndoSnapshot()
    updateSelectedStyleProp('shadowEnabled', !getTextStyleForElement(slide, selected).shadowEnabled)
  })
  el.elShadowColor.addEventListener('input', () => {
    updateSelectedStyleProp('shadowColor', el.elShadowColor.value)
    updateSelectedStyleProp('shadowEnabled', true)
  })
  el.elShadowBlur.addEventListener('input', () => {
    updateSelectedStyleProp('shadowBlur', Number(el.elShadowBlur.value))
    updateSelectedStyleProp('shadowEnabled', true)
  })

  // Shape controls
  el.shapeFill.addEventListener('input', () => updateSelectedStyleProp('fillColor', el.shapeFill.value))
  el.shapeFillOpacity.addEventListener('input', () => updateSelectedStyleProp('fillOpacity', Number(el.shapeFillOpacity.value)))
  el.shapeStroke.addEventListener('input', () => updateSelectedStyleProp('strokeColor', el.shapeStroke.value))
  el.shapeStrokeWidth.addEventListener('change', () => updateSelectedStyleProp('strokeWidth', Math.max(0, Number(el.shapeStrokeWidth.value) || 0)))
  el.shapeStrokeOpacity.addEventListener('input', () => updateSelectedStyleProp('strokeOpacity', Number(el.shapeStrokeOpacity.value)))
  el.shapeRadius.addEventListener('input', () => updateSelectedStyleProp('cornerRadius', Number(el.shapeRadius.value)))
  el.lineArrow.addEventListener('change', () => {
    pushUndoSnapshot()
    updateSelectedStyleProp('arrowEnd', el.lineArrow.value)
  })

  // Image element controls
  el.addImage.addEventListener('click', () => {
    replaceImageTargetId = null
    el.objectImageFile.click()
  })
  el.replaceImage.addEventListener('click', () => {
    if (!selectedObjectId) return
    replaceImageTargetId = selectedObjectId
    el.objectImageFile.click()
  })
  el.objectImageFile.addEventListener('change', async () => {
    const file = el.objectImageFile.files?.[0]
    el.objectImageFile.value = ''
    const slide = currentSlide()
    if (!file || !slide) return
    try {
      pushUndoSnapshot()
      const assetId = await saveImageAsset(file)
      const items = ensureElements(slide)
      if (replaceImageTargetId) {
        const target = items.find((c) => c.id === replaceImageTargetId && c.type === 'image')
        replaceImageTargetId = null
        if (target) {
          target.assetId = assetId
          persistSlides()
          syncInspector()
          renderPreview()
          setStatus('Image replaced', 'saved')
          return
        }
      }
      const item = {
        id: `el_${Date.now().toString(36)}_${items.length}`,
        type: 'image',
        assetId,
        fit: 'contain',
        x: 0.30,
        y: 0.24,
        w: 0.40,
        h: 0.44,
        style: { opacity: 1, cornerRadius: 0 },
      }
      items.push(item)
      selectedObjectId = item.id
      setTool('select')
      persistSlides()
      renderSlideList()
      syncInspector()
      renderPreview()
      setStatus('Image added to slide', 'saved')
    } catch {
      setStatus('Could not save image offline', 'error')
    }
  })

  el.objectImageFit.addEventListener('change', () => {
    const selected = selectedObject()
    if (!selected || selected.type !== 'image') return
    pushUndoSnapshot()
    selected.fit = el.objectImageFit.value
    persistSlides()
    renderPreview()
  })
  el.objectImageOpacity.addEventListener('input', () => updateSelectedStyleProp('opacity', Number(el.objectImageOpacity.value)))
  el.objectImageRadius.addEventListener('input', () => updateSelectedStyleProp('cornerRadius', Number(el.objectImageRadius.value)))

  // Background controls
  el.bgType.addEventListener('change', () => { pushUndoSnapshot(); updateSlideStyleProp('bgType', el.bgType.value) })
  el.bgColor.addEventListener('input', () => updateSlideStyleProp('bgColor', el.bgColor.value))
  el.bgColor2.addEventListener('input', () => updateSlideStyleProp('bgColor2', el.bgColor2.value))
  el.bgAngle.addEventListener('input', () => updateSlideStyleProp('bgAngle', Number(el.bgAngle.value)))
  el.bgFadeToggle.addEventListener('click', () => {
    const style = resolveSlideStyle(currentSlide())
    pushUndoSnapshot()
    updateSlideStyleProp('bgFadeEnabled', !style.bgFadeEnabled)
  })
  el.bgFadeColor.addEventListener('input', () => updateSlideStyleProp('bgFadeColor', el.bgFadeColor.value))
  el.bgFadeAngle.addEventListener('input', () => updateSlideStyleProp('bgFadeAngle', Number(el.bgFadeAngle.value)))
  el.bgFadeStart.addEventListener('input', () => updateSlideStyleProp('bgFadeStartOpacity', Number(el.bgFadeStart.value)))
  el.bgFadeEnd.addEventListener('input', () => updateSlideStyleProp('bgFadeEndOpacity', Number(el.bgFadeEnd.value)))
  el.paperGrain.addEventListener('click', () => {
    const slide = currentSlide()
    if (!slide) return
    pushUndoSnapshot()
    updateSlideStyleProp('paperGrain', !resolveSlideStyle(slide).paperGrain)
  })

  el.bgImgUpload.addEventListener('click', () => el.bgImgFile.click())
  el.bgImgFile.addEventListener('change', async () => {
    const file = el.bgImgFile.files?.[0]
    el.bgImgFile.value = ''
    const slide = currentSlide()
    if (!file || !slide) return
    try {
      pushUndoSnapshot()
      const assetId = await saveImageAsset(file)
      const s = ensureSlideStyle(slide)
      s.bgImageId = assetId
      persistSlides()
      syncInspector()
      renderPreview()
      setStatus('Background image saved offline', 'saved')
    } catch {
      setStatus('Could not save image offline', 'error')
    }
  })

  el.bgImgFit.addEventListener('change', () => { pushUndoSnapshot(); updateSlideStyleProp('bgImageFit', el.bgImgFit.value) })
  el.bgImgOpacity.addEventListener('input', () => updateSlideStyleProp('bgImageOpacity', Number(el.bgImgOpacity.value)))
  el.bgOverlayOpacity.addEventListener('input', () => updateSlideStyleProp('bgOverlayOpacity', Number(el.bgOverlayOpacity.value)))
  el.bgOverlayColor.addEventListener('input', () => updateSlideStyleProp('bgOverlayColor', el.bgOverlayColor.value))
  el.bgImgRemove.addEventListener('click', () => {
    const slide = currentSlide()
    if (!slide || !slide.style?.bgImageId) return
    pushUndoSnapshot()
    const oldId = slide.style.bgImageId
    delete slide.style.bgImageId
    persistSlides()
    syncInspector()
    renderPreview()
    const stillUsed = slides.some((s) => s.style?.bgImageId === oldId)
    if (!stillUsed) deleteImageAsset(oldId)
  })

  // Apply style to all slides (undoable)
  function applyStyleToDeck(scope) {
    const slide = currentSlide()
    if (!slide) return
    const selected = selectedObject()
    const sourceTextStyle = selected && TEXT_TYPES.has(selected.type) ? selected.style : null
    pushUndoSnapshot()
    applyStyleToAllSlides(slides, slide, scope, sourceTextStyle)
    persistSlides()
    renderSlideList()
    syncInspector()
    renderPreview()
    const msg = scope === 'all'
      ? 'Background & text style applied to all slides'
      : scope === 'background' ? 'Background applied to all slides' : 'Text style applied to all slides'
    setStatus(msg, 'saved')
  }
  el.applyBgAll.addEventListener('click', () => applyStyleToDeck('background'))
  el.applyTextAll.addEventListener('click', () => applyStyleToDeck('text'))
  el.applyBothAll.addEventListener('click', () => applyStyleToDeck('all'))

  el.resetStyle.addEventListener('click', () => {
    const slide = currentSlide()
    if (!slide) return
    pushUndoSnapshot()
    delete slide.style
    persistSlides()
    syncInspector()
    renderPreview()
    renderSlideList()
  })

  // Capture undo snapshot once before continuous slider/color drags
  let inputSnapshotPending = false
  const snapshotInputs = [
    el.elColor, el.elOpacity, el.elOutlineColor, el.elOutlineWidth, el.elGradColor2, el.elShadowColor, el.elShadowBlur,
    el.shapeFill, el.shapeFillOpacity, el.shapeStroke, el.shapeStrokeWidth, el.shapeStrokeOpacity, el.shapeRadius,
    el.objectImageOpacity, el.objectImageRadius,
    el.bgColor, el.bgColor2, el.bgAngle, el.bgFadeColor, el.bgFadeAngle,
    el.bgFadeStart, el.bgFadeEnd, el.bgImgOpacity, el.bgOverlayOpacity, el.bgOverlayColor,
  ]
  const captureInputUndo = () => {
    if (inputSnapshotPending) return
    pushUndoSnapshot()
    inputSnapshotPending = true
  }
  for (const input of snapshotInputs) {
    input.addEventListener('pointerdown', captureInputUndo)
    input.addEventListener('focus', captureInputUndo)
    input.addEventListener('change', () => { inputSnapshotPending = false })
  }

  // Deck Actions
  el.prev.addEventListener('click', () => selectSlide(selectedIndex - 1))
  el.next.addEventListener('click', () => selectSlide(selectedIndex + 1))

  el.add.addEventListener('click', () => {
    pushUndoSnapshot()
    const insertAt = selectedIndex >= 0 ? selectedIndex + 1 : slides.length
    const entry = createNewSlideEntry(slides, selectedIndex)
    entry.schemaVersion = 2
    entry.elements = []
    applyPresentationBackgroundStyle([entry])
    slides.splice(insertAt, 0, entry)
    renumberSlides(slides)
    persistSlides()
    selectSlide(insertAt)
  })

  el.dup.addEventListener('click', () => {
    const slide = currentSlide()
    if (!slide) return
    pushUndoSnapshot()
    const copy = cloneSlideData(slide)
    const yawRad = ((copy.rotY || 0) * Math.PI) / 180
    copy.x = Number((copy.x + Math.cos(yawRad) * 1.4).toFixed(3))
    copy.z = Number((copy.z - Math.sin(yawRad) * 1.4).toFixed(3))
    const insertAt = selectedIndex + 1
    slides.splice(insertAt, 0, copy)
    renumberSlides(slides)
    persistSlides()
    selectSlide(insertAt)
  })

  el.up.addEventListener('click', () => {
    if (selectedIndex <= 0) return
    pushUndoSnapshot()
    const [moved] = slides.splice(selectedIndex, 1)
    slides.splice(selectedIndex - 1, 0, moved)
    renumberSlides(slides)
    persistSlides()
    selectSlide(selectedIndex - 1)
  })

  el.down.addEventListener('click', () => {
    if (selectedIndex < 0 || selectedIndex >= slides.length - 1) return
    pushUndoSnapshot()
    const [moved] = slides.splice(selectedIndex, 1)
    slides.splice(selectedIndex + 1, 0, moved)
    renumberSlides(slides)
    persistSlides()
    selectSlide(selectedIndex + 1)
  })

  el.del.addEventListener('click', () => {
    if (slides.length <= 1 || selectedIndex < 0) return
    pushUndoSnapshot()
    slides.splice(selectedIndex, 1)
    renumberSlides(slides)
    persistSlides()
    selectSlide(Math.min(selectedIndex, slides.length - 1))
  })

  // Undo / Redo
  function performUndo() {
    if (undoStack.length === 0) return
    redoStack.push(snapshotState())
    const prev = undoStack.pop()
    slides.splice(0, slides.length, ...prev.slides)
    persistSlides()
    updateHistoryButtons()
    selectSlide(prev.selectedIndex)
    if (prev.selectedObjectId) {
      selectedObjectId = prev.selectedObjectId
      syncInspector()
      renderHitBoxes()
    }
  }

  function performRedo() {
    if (redoStack.length === 0) return
    undoStack.push(snapshotState())
    const next = redoStack.pop()
    slides.splice(0, slides.length, ...next.slides)
    persistSlides()
    updateHistoryButtons()
    selectSlide(next.selectedIndex)
    if (next.selectedObjectId) {
      selectedObjectId = next.selectedObjectId
      syncInspector()
      renderHitBoxes()
    }
  }

  el.undo.addEventListener('click', performUndo)
  el.redo.addEventListener('click', performRedo)

  // Portable Backup Export / Import
  el.exportBtn.addEventListener('click', async () => {
    setStatus('Preparing deck backup…', 'saved')
    const result = await exportDeckBundle(slides)
    if (!result.ok) {
      setStatus(`Backup incomplete: missing image data (${result.missingAssetIds.join(', ')})`, 'error')
      return
    }
    const blob = new Blob([JSON.stringify(result.bundle)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'monolith-deck-backup.json'
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    setStatus('Portable deck backup downloaded', 'saved')
  })

  el.importBtn.addEventListener('click', () => el.importFile.click())
  el.importFile.addEventListener('change', async () => {
    const file = el.importFile.files?.[0]
    el.importFile.value = ''
    if (!file) return
    try {
      const text = await file.text()
      const parsed = JSON.parse(text)
      const result = await importDeckBundle(parsed)
      if (!result.ok) {
        setStatus(result.error || 'Could not import this deck backup', 'error')
        return
      }
      migrateSlidesToV2(result.slides)
      const saveResult = saveSlidesToStorage(result.slides, { slideSavedAt: Date.now() })
      if (!saveResult.ok) {
        setStatus('Could not save imported deck; current deck unchanged', 'error')
        return
      }
      pushUndoSnapshot()
      slides.splice(0, slides.length, ...result.slides.map(cloneSlideData))
      hasUnsavedChanges = false
      selectSlide(0)
      setStatus('Deck backup opened and saved', 'saved')
    } catch {
      setStatus('Could not read or restore this backup', 'error')
    }
  })

  // Keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    const isEditable = document.activeElement?.isContentEditable
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault()
      saveNow()
      return
    }
    if (e.key === 'Escape' && insertMode) {
      setTool('select')
      return
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      const tag = document.activeElement?.tagName
      if (['INPUT', 'TEXTAREA'].includes(tag) || isEditable) return
      e.preventDefault()
      if (e.shiftKey) performRedo()
      else performUndo()
      return
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
      const tag = document.activeElement?.tagName
      if (['INPUT', 'TEXTAREA'].includes(tag) || isEditable) return
      e.preventDefault()
      performRedo()
      return
    }

    const tag = document.activeElement?.tagName
    if (['INPUT', 'SELECT', 'TEXTAREA'].includes(tag) || isEditable) return

    if ((e.key === 'Delete' || e.key === 'Backspace') && selectedObjectId) {
      e.preventDefault()
      removeSelectedObject()
      return
    }

    if (selectedObjectId && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
      const item = selectedObject()
      if (!item) return
      e.preventDefault()
      pushUndoSnapshot()
      const step = e.shiftKey ? 0.025 : 0.005
      const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0
      const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0
      if (item.type === 'line' && Number.isFinite(item.x1)) {
        item.x1 = Math.max(0, Math.min(1, item.x1 + dx))
        item.y1 = Math.max(0, Math.min(1, item.y1 + dy))
        item.x2 = Math.max(0, Math.min(1, item.x2 + dx))
        item.y2 = Math.max(0, Math.min(1, item.y2 + dy))
        item.x = Math.min(item.x1, item.x2)
        item.y = Math.min(item.y1, item.y2)
      } else {
        item.x = Math.max(0, Math.min(1 - item.w, item.x + dx))
        item.y = Math.max(0, Math.min(1 - item.h, item.y + dy))
      }
      persistSlides()
      renderPreview()
      return
    }

    if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
      e.preventDefault()
      selectSlide(selectedIndex - 1)
    } else if (e.key === 'ArrowRight' || e.key === 'PageDown') {
      e.preventDefault()
      selectSlide(selectedIndex + 1)
    }
  })

  // Cross-tab sync with Dev Mode
  window.addEventListener('storage', (e) => {
    if (e.key !== SETTINGS_STORAGE_KEY || !e.newValue) return
    try {
      const next = JSON.parse(e.newValue)
      if (next && Array.isArray(next.slides) && restoreSlidesInto(slides, next.slides)) {
        normalizeSlidesToSixteenByNine(slides)
        selectSlide(selectedIndex)
        setStatus('Updated from another MONOLITH window', 'saved')
      }
    } catch {
      // Ignore malformed payloads
    }
  })

  updateHistoryButtons()
  selectSlide(selectedIndex)
}
