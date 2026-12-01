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
} from './slide-store.js'
import { saveImageAsset, deleteImageAsset } from './asset-store.js'
import {
  renderSlideToCanvas,
  resolveSlideStyle,
  resolveElementStyle,
  SLIDE_DEFAULTS,
  FONT_FAMILIES,
  PADDING_RATIOS,
} from './slide-renderer.js'

const THEME_PRESETS = [
  {
    name: 'Warm Paper',
    style: {
      bgType: 'solid',
      bgColor: '#dcccae',
      titleColor: '#33291f',
      bodyColor: '#42372b',
      accentColor: '#ff4d00',
      paperGrain: true,
    },
  },
  {
    name: 'Obsidian Dark',
    style: {
      bgType: 'linear',
      bgColor: '#16191f',
      bgColor2: '#232933',
      bgAngle: 145,
      titleColor: '#f5f4f0',
      bodyColor: '#c9ced6',
      accentColor: '#ff5c1a',
      paperGrain: false,
    },
  },
  {
    name: 'Midnight Gradient',
    style: {
      bgType: 'linear',
      bgColor: '#0f172a',
      bgColor2: '#1e3a5f',
      bgAngle: 135,
      titleColor: '#f8fafc',
      bodyColor: '#cbd5e1',
      accentColor: '#38bdf8',
      paperGrain: false,
    },
  },
  {
    name: 'Monolith Ember',
    style: {
      bgType: 'radial',
      bgColor: '#2d1c16',
      bgColor2: '#120d0c',
      titleColor: '#fff4ec',
      bodyColor: '#e2c8ba',
      accentColor: '#ff6b2b',
      paperGrain: true,
    },
  },
  {
    name: 'Forest Slate',
    style: {
      bgType: 'linear',
      bgColor: '#172620',
      bgColor2: '#263d33',
      bgAngle: 160,
      titleColor: '#f0f7f4',
      bodyColor: '#c4dbd1',
      accentColor: '#6ee7b7',
      paperGrain: false,
    },
  },
  {
    name: 'Minimal Ivory',
    style: {
      bgType: 'solid',
      bgColor: '#f5f3ee',
      titleColor: '#18181b',
      bodyColor: '#3f3f46',
      accentColor: '#2563eb',
      paperGrain: false,
    },
  },
]

const ELEMENT_LABELS = {
  title: 'Title',
  subtitle: 'Subtitle',
  body: 'Body Text',
  bullets: 'Bullet List',
  background: 'Slide Background',
}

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

  let selectedIndex = slides.length > 0 ? 0 : -1
  const urlSlide = Number(new URLSearchParams(window.location.search).get('slide'))
  if (Number.isInteger(urlSlide) && urlSlide >= 1 && urlSlide <= slides.length) {
    selectedIndex = urlSlide - 1
  }

  let activeTab = 'home'
  let activeElement = 'title' // 'title' | 'subtitle' | 'body' | 'bullets' | 'background'
  let inlineEditingKey = null
  let lastRegions = { title: null, subtitle: null, body: null, bullets: null }
  let selectedObjectId = null
  let dragState = null

  const undoStack = []
  const redoStack = []

  function snapshotState() {
    return {
      slides: slides.map(cloneSlideData),
      selectedIndex,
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
          <span>MONOLITH // SLIDE STUDIO</span>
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
        <span class="se-status" id="se-status">Saved automatically</span>
        <button type="button" class="se-btn" id="se-import-btn" title="Import slides.json">Import</button>
        <input type="file" id="se-import-file" accept=".json,application/json" hidden />
        <button type="button" class="se-btn" id="se-export-btn" title="Download slides.json">Export</button>
        <a class="se-btn" href="./" target="_blank" rel="noopener">Dev Mode ↗</a>
        <a class="se-btn se-btn-primary" href="./?presentation=1" target="_blank" rel="noopener">Present ↗</a>
      </div>
    </header>

    <section class="se-ribbon">
      <div class="se-ribbon-tabs">
        <button type="button" class="se-ribbon-tab is-active" data-tab="home">Home</button>
        <button type="button" class="se-ribbon-tab" data-tab="background">Background &amp; Images</button>
        <button type="button" class="se-ribbon-tab" data-tab="themes">Themes &amp; Effects</button>
        <span class="se-ribbon-target-pill" id="se-target-pill">Editing: Title</span>
      </div>

      <!-- HOME TAB -->
      <div class="se-ribbon-body" data-panel="home">
        <div class="se-ribbon-group">
          <div class="se-ribbon-controls">
            <div class="se-ribbon-row">
              <button type="button" class="se-btn se-btn-primary" id="se-add">+ New</button>
              <button type="button" class="se-btn" id="se-dup">Duplicate</button>
              <button type="button" class="se-btn" id="se-up" title="Move slide earlier">↑</button>
              <button type="button" class="se-btn" id="se-down" title="Move slide later">↓</button>
              <button type="button" class="se-btn se-btn-danger" id="se-del">Delete</button>
            </div>
            <div class="se-ribbon-row">
              <span class="se-mini-label">Layout</span>
              <select class="se-select" id="se-layout">
                <option value="top">Top-Aligned</option>
                <option value="center">Centered</option>
                <option value="split">Two-Column Split</option>
                <option value="title-only">Title Only</option>
              </select>
              <select class="se-select" id="se-padding" title="Slide margins">
                <option value="compact">Compact</option>
                <option value="normal">Normal Margins</option>
                <option value="spacious">Spacious</option>
              </select>
            </div>
          </div>
          <div class="se-ribbon-label">Slides &amp; Layout</div>
        </div>

        <div class="se-ribbon-group">
          <div class="se-ribbon-controls">
            <div class="se-ribbon-row">
              <select class="se-select" id="se-el-font" title="Font family">
                <option value="cinzel">Cinzel</option>
                <option value="mono">SF Mono</option>
                <option value="sans">Inter / Sans</option>
                <option value="serif">Georgia Serif</option>
                <option value="display">Trebuchet Display</option>
                <option value="slab">Rockwell Slab</option>
              </select>
              <button type="button" class="se-btn" id="se-size-dec" title="Decrease font size">A-</button>
              <input type="range" class="se-range-sm" id="se-el-size" min="0.5" max="2.5" step="0.05" title="Font size scale" />
              <button type="button" class="se-btn" id="se-size-inc" title="Increase font size">A+</button>
              <span class="se-mini-label" id="se-el-size-val">1.00×</span>
            </div>
            <div class="se-ribbon-row">
              <button type="button" class="se-btn" id="se-el-bold" title="Bold"><b>B</b></button>
              <button type="button" class="se-btn" id="se-el-italic" title="Italic"><i>I</i></button>
              <button type="button" class="se-btn" id="se-el-underline" title="Underline"><u>U</u></button>
              <span class="se-mini-label">Color</span>
              <input type="color" class="se-color-btn" id="se-el-color" title="Text color" />
              <button type="button" class="se-btn" id="se-el-grad-toggle" title="Toggle text color gradient">Gradient</button>
              <input type="color" class="se-color-btn" id="se-el-grad-color2" title="Gradient end color" />
              <button type="button" class="se-btn" id="se-el-shadow-toggle" title="Toggle text drop shadow">Shadow</button>
              <input type="color" class="se-color-btn" id="se-el-shadow-color" title="Shadow color" />
            </div>
          </div>
          <div class="se-ribbon-label">Font &amp; Text Effects</div>
        </div>

        <div class="se-ribbon-group">
          <div class="se-ribbon-controls">
            <div class="se-ribbon-row">
              <button type="button" class="se-btn" data-el-align="left" title="Align Left">◧ Left</button>
              <button type="button" class="se-btn" data-el-align="center" title="Align Center">◫ Center</button>
              <button type="button" class="se-btn" data-el-align="right" title="Align Right">◨ Right</button>
            </div>
            <div class="se-ribbon-row">
              <button type="button" class="se-btn" id="se-divider-toggle" title="Show accent divider line">Accent Line</button>
              <input type="color" class="se-color-btn" id="se-accent-color" title="Accent color" />
              <button type="button" class="se-btn" id="se-edit-active-text" title="Edit selected text in-place on the slide">✎ Edit In-Place</button>
            </div>
          </div>
          <div class="se-ribbon-label">Paragraph &amp; Accent</div>
        </div>
      </div>

      <!-- BACKGROUND & IMAGES TAB -->
      <div class="se-ribbon-body" data-panel="background" hidden>
        <div class="se-ribbon-group">
          <div class="se-ribbon-controls">
            <div class="se-ribbon-row">
              <select class="se-select" id="se-bg-type">
                <option value="solid">Solid Color</option>
                <option value="linear">Linear Gradient</option>
                <option value="radial">Radial Gradient</option>
              </select>
              <label class="se-control-label">Base <input type="color" class="se-color-btn" id="se-bg-color" title="Base background color" /></label>
              <label class="se-control-label">Blend <input type="color" class="se-color-btn" id="se-bg-color2" title="Gradient blend color" /></label>
            </div>
            <div class="se-ribbon-row">
              <span class="se-mini-label">Angle</span>
              <input type="range" class="se-range-sm" id="se-bg-angle" min="0" max="360" step="5" />
              <span class="se-mini-label" id="se-bg-angle-val">135°</span>
              <button type="button" class="se-btn" id="se-paper-grain">Paper Grain</button>
            </div>
          </div>
          <div class="se-ribbon-label">Background Fill</div>
        </div>

        <div class="se-ribbon-group se-fade-group">
          <div class="se-ribbon-controls">
            <div class="se-ribbon-row">
              <button type="button" class="se-btn" id="se-bg-fade-toggle">Transparency Fade</button>
              <label class="se-control-label">Tint <input type="color" class="se-color-btn" id="se-bg-fade-color" title="Fade tint" /></label>
              <span class="se-mini-label">Angle</span>
              <input type="range" class="se-range-sm" id="se-bg-fade-angle" min="0" max="360" step="5" />
              <span class="se-mini-label" id="se-bg-fade-angle-val">90°</span>
            </div>
            <div class="se-ribbon-row">
              <span class="se-mini-label">Start opacity</span>
              <input type="range" class="se-range-sm" id="se-bg-fade-start" min="0" max="1" step="0.01" />
              <span class="se-mini-label se-value-label" id="se-bg-fade-start-val">0%</span>
              <span class="se-mini-label">End opacity</span>
              <input type="range" class="se-range-sm" id="se-bg-fade-end" min="0" max="1" step="0.01" />
              <span class="se-mini-label se-value-label" id="se-bg-fade-end-val">22%</span>
            </div>
          </div>
          <div class="se-ribbon-label">Directional Transparency Gradient</div>
        </div>

        <div class="se-ribbon-group">
          <div class="se-ribbon-controls">
            <div class="se-ribbon-row">
              <button type="button" class="se-btn se-btn-primary" id="se-bg-img-upload">Upload Image…</button>
              <input type="file" id="se-bg-img-file" accept="image/png,image/jpeg,image/webp" hidden />
              <select class="se-select" id="se-bg-img-fit" title="Image fit mode">
                <option value="cover">Cover</option>
                <option value="contain">Contain</option>
                <option value="stretch">Stretch</option>
              </select>
              <button type="button" class="se-btn se-btn-danger" id="se-bg-img-remove">Remove</button>
            </div>
            <div class="se-ribbon-row">
              <span class="se-mini-label">Img Opacity</span>
              <input type="range" class="se-range-sm" id="se-bg-img-opacity" min="0.1" max="1" step="0.05" />
              <span class="se-mini-label">Dim</span>
              <input type="range" class="se-range-sm" id="se-bg-overlay-opacity" min="0" max="0.85" step="0.05" />
              <input type="color" class="se-color-btn" id="se-bg-overlay-color" title="Overlay tint color" />
            </div>
          </div>
          <div class="se-ribbon-label">Background Image &amp; Overlay</div>
        </div>
      </div>

      <!-- THEMES & EFFECTS TAB -->
      <div class="se-ribbon-body" data-panel="themes" hidden>
        <div class="se-ribbon-group">
          <div class="se-ribbon-controls">
            <div class="se-ribbon-row" id="se-preset-row"></div>
          </div>
          <div class="se-ribbon-label">One-Click Slide Themes</div>
        </div>

        <div class="se-ribbon-group">
          <div class="se-ribbon-controls">
            <div class="se-ribbon-row">
              <span class="se-mini-label">Shadow Blur</span>
              <input type="range" class="se-range-sm" id="se-el-shadow-blur" min="0" max="40" step="2" />
              <span class="se-mini-label" id="se-el-shadow-blur-val">12px</span>
            </div>
            <div class="se-ribbon-row">
              <button type="button" class="se-btn" id="se-reset-style">Reset Slide Style</button>
            </div>
          </div>
          <div class="se-ribbon-label">Shadow Tuning &amp; Reset</div>
        </div>
      </div>
    </section>

    <div class="se-main">
      <aside class="se-sidebar-left">
        <div class="se-pane-head">
          <span>Slides</span>
          <span id="se-total-count">0</span>
        </div>
        <div class="se-slide-list" id="se-slide-list"></div>
      </aside>

      <main class="se-stage">
        <div class="se-canvas-wrap" id="se-canvas-wrap">
          <div class="se-canvas-box" id="se-canvas-box">
            <canvas class="se-preview-canvas" id="se-preview-canvas"></canvas>
            <div class="se-hit-layer" id="se-hit-layer"></div>
          </div>
        </div>

        <div class="se-stage-footer">
          <div class="se-quick-elements">
            <span class="se-mini-label">Add to slide</span>
            <button type="button" class="se-btn se-btn-sm" data-quick-el="title">Title</button>
            <button type="button" class="se-btn se-btn-sm" data-quick-el="subtitle">Subtitle</button>
            <button type="button" class="se-btn se-btn-sm" data-quick-el="text">Text box</button>
            <button type="button" class="se-btn se-btn-sm" data-quick-el="bullets">Bullets</button>
            <button type="button" class="se-btn se-btn-sm" id="se-add-image">Image</button>
            <button type="button" class="se-btn se-btn-sm se-btn-danger" id="se-remove-object">Remove item</button>
            <input type="file" id="se-object-image-file" accept="image/png,image/jpeg,image/webp" hidden />
          </div>
          <div class="se-pose-bar" id="se-pose-bar"></div>
        </div>
      </main>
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
    importBtn: document.getElementById('se-import-btn'),
    importFile: document.getElementById('se-import-file'),
    exportBtn: document.getElementById('se-export-btn'),
    tabs: Array.from(document.querySelectorAll('.se-ribbon-tab')),
    panels: Array.from(document.querySelectorAll('.se-ribbon-body')),
    targetPill: document.getElementById('se-target-pill'),
    add: document.getElementById('se-add'),
    dup: document.getElementById('se-dup'),
    up: document.getElementById('se-up'),
    down: document.getElementById('se-down'),
    del: document.getElementById('se-del'),
    layout: document.getElementById('se-layout'),
    padding: document.getElementById('se-padding'),
    elFont: document.getElementById('se-el-font'),
    sizeDec: document.getElementById('se-size-dec'),
    elSize: document.getElementById('se-el-size'),
    sizeInc: document.getElementById('se-size-inc'),
    elSizeVal: document.getElementById('se-el-size-val'),
    elBold: document.getElementById('se-el-bold'),
    elItalic: document.getElementById('se-el-italic'),
    elUnderline: document.getElementById('se-el-underline'),
    elColor: document.getElementById('se-el-color'),
    elGradToggle: document.getElementById('se-el-grad-toggle'),
    elGradColor2: document.getElementById('se-el-grad-color2'),
    elShadowToggle: document.getElementById('se-el-shadow-toggle'),
    elShadowColor: document.getElementById('se-el-shadow-color'),
    elShadowBlur: document.getElementById('se-el-shadow-blur'),
    elShadowBlurVal: document.getElementById('se-el-shadow-blur-val'),
    elAlignBtns: Array.from(document.querySelectorAll('[data-el-align]')),
    dividerToggle: document.getElementById('se-divider-toggle'),
    accentColor: document.getElementById('se-accent-color'),
    editActiveText: document.getElementById('se-edit-active-text'),
    bgType: document.getElementById('se-bg-type'),
    bgColor: document.getElementById('se-bg-color'),
    bgColor2: document.getElementById('se-bg-color2'),
    bgAngle: document.getElementById('se-bg-angle'),
    bgAngleVal: document.getElementById('se-bg-angle-val'),
    bgFadeToggle: document.getElementById('se-bg-fade-toggle'),
    bgFadeColor: document.getElementById('se-bg-fade-color'),
    bgFadeAngle: document.getElementById('se-bg-fade-angle'),
    bgFadeAngleVal: document.getElementById('se-bg-fade-angle-val'),
    bgFadeStart: document.getElementById('se-bg-fade-start'),
    bgFadeStartVal: document.getElementById('se-bg-fade-start-val'),
    bgFadeEnd: document.getElementById('se-bg-fade-end'),
    bgFadeEndVal: document.getElementById('se-bg-fade-end-val'),
    paperGrain: document.getElementById('se-paper-grain'),
    bgImgUpload: document.getElementById('se-bg-img-upload'),
    bgImgFile: document.getElementById('se-bg-img-file'),
    bgImgFit: document.getElementById('se-bg-img-fit'),
    bgImgRemove: document.getElementById('se-bg-img-remove'),
    bgImgOpacity: document.getElementById('se-bg-img-opacity'),
    bgOverlayOpacity: document.getElementById('se-bg-overlay-opacity'),
    bgOverlayColor: document.getElementById('se-bg-overlay-color'),
    presetRow: document.getElementById('se-preset-row'),
    resetStyle: document.getElementById('se-reset-style'),
    totalCount: document.getElementById('se-total-count'),
    list: document.getElementById('se-slide-list'),
    canvasWrap: document.getElementById('se-canvas-wrap'),
    canvasBox: document.getElementById('se-canvas-box'),
    canvas: document.getElementById('se-preview-canvas'),
    hitLayer: document.getElementById('se-hit-layer'),
    poseBar: document.getElementById('se-pose-bar'),
    quickBtns: Array.from(document.querySelectorAll('[data-quick-el]')),
    addImage: document.getElementById('se-add-image'),
    objectImageFile: document.getElementById('se-object-image-file'),
    removeObject: document.getElementById('se-remove-object'),
  }

  // Build Theme Presets
  THEME_PRESETS.forEach((preset) => {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'se-btn se-preset-btn'
    btn.innerHTML = `<span class="se-swatch" style="background:${preset.style.bgColor}"></span><span>${preset.name}</span>`
    btn.addEventListener('click', () => {
      const slide = currentSlide()
      if (!slide) return
      pushUndoSnapshot()
      slide.style = { ...(slide.style || {}), ...preset.style }
      delete slide.style.titleStyle
      delete slide.style.subtitleStyle
      delete slide.style.bodyStyle
      delete slide.style.bulletsStyle
      persistSlides()
      syncRibbon()
      renderPreview()
      renderSlideList()
    })
    el.presetRow.appendChild(btn)
  })

  function setStatus(text, isError = false) {
    el.status.textContent = text
    el.status.classList.toggle('is-error', isError)
  }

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

  function ensureFreeformElements(slide) {
    if (Array.isArray(slide.elements)) return slide.elements
    const result = renderSlideToCanvas(el.canvas, slide, slide.w, slide.h, { longSideTarget: 1440 })
    const migrated = []
    const legacyContent = {
      title: slide.title || '',
      subtitle: slide.subtitle || '',
      body: slide.body || '',
      bullets: Array.isArray(slide.bullets) ? slide.bullets.slice() : [],
    }
    for (const key of ['title', 'subtitle', 'body', 'bullets']) {
      const value = key === 'bullets'
        ? (Array.isArray(slide.bullets) ? slide.bullets.filter(Boolean) : [])
        : (slide[key] ? String(slide[key]) : '')
      if (!value || (Array.isArray(value) && value.length === 0)) continue
      const region = result.regions[key] || getPlaceholderRegion(key) || { x: 0.08, y: 0.16, w: 0.84, h: 0.15 }
      migrated.push({
        id: `item_${Date.now().toString(36)}_${migrated.length}`,
        type: key === 'body' ? 'text' : key,
        legacy: true,
        legacyKey: key,
        text: Array.isArray(value) ? '' : value,
        items: Array.isArray(value) ? value : undefined,
        x: region.x,
        y: region.y,
        w: region.w,
        h: Math.max(region.h, key === 'title' ? 0.12 : 0.10),
        style: { ...(slide.style?.[`${key}Style`] || {}) },
      })
    }
    slide.legacyContent = legacyContent
    slide.elements = migrated
    return migrated
  }

  function createFreeformElement(type) {
    const slide = currentSlide()
    if (!slide) return
    pushUndoSnapshot()
    const items = ensureFreeformElements(slide)
    const index = items.length
    const element = {
      id: `item_${Date.now().toString(36)}_${index}`,
      type,
      text: '',
      x: 0.10 + (index % 3) * 0.04,
      y: 0.14 + (index % 5) * 0.12,
      w: type === 'title' ? 0.72 : 0.52,
      h: type === 'title' ? 0.16 : 0.14,
      style: {},
    }
    if (type === 'bullets') {
      element.items = ['']
      element.h = 0.28
    }
    if (type === 'image') {
      element.assetId = ''
      element.w = 0.34
      element.h = 0.34
    }
    items.push(element)
    selectedObjectId = element.id
    activeElement = type === 'text' ? 'body' : type
    persistSlides()
    syncRibbon()
    renderPreview()
    if (type !== 'image') openInlineEditor(element.id)
  }

  function getActiveElementStyle(slide = currentSlide()) {
    const selected = selectedObject()
    return selected
      ? { ...resolveElementStyle(slide, selected.type === 'bullets' ? 'bullets' : selected.type === 'title' ? 'title' : selected.type === 'subtitle' ? 'subtitle' : 'body'), ...(selected.style || {}) }
      : resolveElementStyle(slide, getTargetTextKey())
  }

  function persistSlides() {
    const res = saveSlidesToStorage(slides)
    setStatus(res.ok ? 'Saved automatically' : 'Storage unavailable — export JSON', !res.ok)
  }

  window.addEventListener('storage', (event) => {
    if (event.key !== SETTINGS_STORAGE_KEY || !event.newValue) return
    try {
      const data = JSON.parse(event.newValue)
      if (!restoreSlidesInto(slides, data?.slides)) return
      selectedIndex = slides.length ? Math.min(Math.max(0, selectedIndex), slides.length - 1) : -1
      selectedObjectId = null
      syncRibbon()
      renderSlideList()
      renderPreview()
      setStatus('Updated from another MONOLITH window', false)
    } catch {
      setStatus('Could not read changes from another window', true)
    }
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
    syncRibbon()
    renderPreview()
    renderSlideList()
  }

  function getTargetTextKey() {
    return activeElement === 'background' ? 'title' : activeElement
  }

  function updateElementStyleProp(prop, value) {
    const slide = currentSlide()
    if (!slide) return
    const selected = selectedObject()
    if (selected) {
      if (!selected.style || typeof selected.style !== 'object') selected.style = {}
      selected.style[prop] = value
      if (selected.legacy) {
        const s = ensureSlideStyle(slide)
        const styleKey = `${selected.legacyKey}Style`
        if (!s[styleKey]) s[styleKey] = {}
        s[styleKey][prop] = value
      }
      persistSlides()
      syncRibbon()
      renderPreview()
      return
    }
    const targetKey = getTargetTextKey()
    const s = ensureSlideStyle(slide)
    const styleKey = `${targetKey}Style`
    if (!s[styleKey] || typeof s[styleKey] !== 'object') s[styleKey] = {}
    s[styleKey][prop] = value
    persistSlides()
    syncRibbon()
    renderPreview()
  }

  function switchTab(tabName) {
    activeTab = tabName
    el.tabs.forEach((t) => t.classList.toggle('is-active', t.dataset.tab === tabName))
    el.panels.forEach((p) => { p.hidden = p.dataset.panel !== tabName })
  }

  el.tabs.forEach((t) => t.addEventListener('click', () => switchTab(t.dataset.tab)))

  function sizeCanvasBox() {
    const slide = currentSlide()
    const aspect = slide ? slide.w / slide.h : 16 / 9
    const wrapW = Math.max(200, el.canvasWrap.clientWidth - 16)
    const wrapH = Math.max(150, el.canvasWrap.clientHeight - 16)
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

  /* ─── Compute CSS font size for in-place overlay to match the canvas ─── */
  function computeInplaceStyle(key) {
    const slide = currentSlide()
    if (!slide) return null
    const style = resolveSlideStyle(slide)
    const selected = selectedObject()
    const baseKey = selected?.type === 'title' || selected?.type === 'subtitle' ? selected.type
      : selected?.type === 'bullets' ? 'bullets' : 'body'
    const elStyle = selected
      ? { ...resolveElementStyle(slide, baseKey), ...(selected.style || {}) }
      : resolveElementStyle(slide, key)
    const pad = PADDING_RATIOS[style.padding] || PADDING_RATIOS.normal
    const boxH = el.canvasBox.clientHeight
    const boxW = el.canvasBox.clientWidth
    if (!boxH || !boxW) return null

    const isTitleOnly = style.layout === 'title-only'
    const baseFactor = key === 'title'
      ? (isTitleOnly ? 0.088 : 0.068)
      : key === 'subtitle' ? 0.044 : 0.040

    const cssFontSize = boxH * baseFactor * elStyle.sizeScale
    const lineHeight = key === 'title' ? 1.30 : key === 'subtitle' ? 1.40 : 1.55
    const fontStack = FONT_FAMILIES[elStyle.fontFamily] || FONT_FAMILIES.mono

    return {
      fontSize: Math.max(10, cssFontSize),
      lineHeight,
      fontStack,
      fontWeight: elStyle.bold ? 'bold' : '500',
      fontStyle: elStyle.italic ? 'italic' : 'normal',
      color: elStyle.color,
      textAlign: elStyle.align,
      textDecoration: elStyle.underline ? 'underline' : 'none',
      paddingLeft: pad.x * boxW,
      paddingTop: pad.y * boxH,
    }
  }

  /* ─── Hit-box overlays (PowerPoint-style: invisible until hover) ─── */
  function renderHitBoxes() {
    el.hitLayer.innerHTML = ''
    if (inlineEditingKey) return
    const slide = currentSlide()
    if (Array.isArray(slide?.elements)) {
      for (const item of slide.elements) {
        const box = document.createElement('div')
        box.className = `se-hit-box se-freeform-item${selectedObjectId === item.id ? ' is-active' : ''}${item.type === 'image' ? ' is-image-item' : ''}`
        box.style.left = `${(item.x * 100).toFixed(2)}%`
        box.style.top = `${(item.y * 100).toFixed(2)}%`
        box.style.width = `${(item.w * 100).toFixed(2)}%`
        box.style.height = `${(item.h * 100).toFixed(2)}%`
        if (item.type === 'image' && !item.assetId) box.textContent = 'Add image'
        box.addEventListener('pointerdown', (e) => {
          if (e.button !== 0 || inlineEditingKey) return
          e.stopPropagation()
          const isResize = e.target.classList.contains('se-resize-handle')
          selectedObjectId = item.id
          activeElement = item.type === 'text' ? 'body' : item.type
          dragState = {
            id: item.id,
            pointerX: e.clientX,
            pointerY: e.clientY,
            startX: item.x,
            startY: item.y,
            startW: item.w,
            startH: item.h,
            mode: isResize ? 'resize' : 'move',
            moved: false,
          }
          syncRibbon()
          el.hitLayer.querySelectorAll('.se-freeform-item').forEach((node) => node.classList.toggle('is-active', node === box))
          if (isResize && !box.querySelector('.se-resize-handle')) {
            const handle = document.createElement('span')
            handle.className = 'se-resize-handle'
            box.appendChild(handle)
          }
          el.removeObject.disabled = false
        })
        box.addEventListener('dblclick', (e) => {
          e.stopPropagation()
          if (item.type !== 'image') openInlineEditor(item.id)
        })
        if (selectedObjectId === item.id) {
          const handle = document.createElement('span')
          handle.className = 'se-resize-handle'
          box.appendChild(handle)
        }
        el.hitLayer.appendChild(box)
      }
      el.removeObject.disabled = !selectedObjectId
      return
    }
    const keys = ['title', 'subtitle', 'body', 'bullets']
    for (const key of keys) {
      const reg = lastRegions[key]
      // For empty elements, show a placeholder region
      const hasContent = slide && (key === 'bullets'
        ? (Array.isArray(slide.bullets) && slide.bullets.filter(Boolean).length > 0)
        : Boolean(slide[key]))
      if (!reg && !hasContent) {
        // Show a placeholder if the element is empty and we can compute a sensible region
        const phRegion = getPlaceholderRegion(key)
        if (!phRegion) continue
        const box = document.createElement('div')
        box.className = `se-hit-box se-hit-placeholder${activeElement === key ? ' is-active' : ''}`
        box.style.left = `${(phRegion.x * 100).toFixed(2)}%`
        box.style.top = `${(phRegion.y * 100).toFixed(2)}%`
        box.style.width = `${(phRegion.w * 100).toFixed(2)}%`
        box.style.height = `${(phRegion.h * 100).toFixed(2)}%`
        const phLabel = `Click to add ${ELEMENT_LABELS[key].toLowerCase()}`
        box.innerHTML = `<span class="se-hit-placeholder-text">${phLabel}</span>`
        box.addEventListener('click', (e) => {
          e.stopPropagation()
          activeElement = key
          switchTab('home')
          syncRibbon()
          createFreeformElement(key === 'body' ? 'text' : key)
        })
        el.hitLayer.appendChild(box)
        continue
      }
      if (!reg) continue
      const box = document.createElement('div')
      box.className = `se-hit-box${activeElement === key ? ' is-active' : ''}`
      box.style.left = `${(reg.x * 100).toFixed(2)}%`
      box.style.top = `${(reg.y * 100).toFixed(2)}%`
      box.style.width = `${(reg.w * 100).toFixed(2)}%`
      box.style.height = `${(reg.h * 100).toFixed(2)}%`

      box.addEventListener('click', (e) => {
        e.stopPropagation()
        activeElement = key
        switchTab('home')
        syncRibbon()
        if (Array.isArray(slide.elements)) {
          window.setTimeout(() => {
            if (!inlineEditingKey && currentSlide() === slide) renderHitBoxes()
          }, 300)
        } else {
          renderHitBoxes()
        }
      })
      box.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || inlineEditingKey) return
        e.stopPropagation()
        const items = ensureFreeformElements(slide)
        const item = items.find((candidate) => candidate.legacy && candidate.legacyKey === key)
        if (!item) return
        selectedObjectId = item.id
        activeElement = item.type === 'text' ? 'body' : item.type
        dragState = {
          id: item.id,
          pointerX: e.clientX,
          pointerY: e.clientY,
          startX: item.x,
          startY: item.y,
          startW: item.w,
          startH: item.h,
          mode: 'move',
          moved: false,
        }
        syncRibbon()
        el.hitLayer.querySelectorAll('.se-hit-box').forEach((node) => node.classList.toggle('is-active', node === box))
        el.removeObject.disabled = false
      })
      box.addEventListener('dblclick', (e) => {
        e.stopPropagation()
        openInlineEditor(key)
      })
      el.hitLayer.appendChild(box)
    }
  }

  window.addEventListener('pointermove', (e) => {
    if (!dragState) return
    const slide = currentSlide()
    const item = slide?.elements?.find((candidate) => candidate.id === dragState.id)
    if (!item) return
    const rect = el.canvasBox.getBoundingClientRect()
    const dx = (e.clientX - dragState.pointerX) / Math.max(1, rect.width)
    const dy = (e.clientY - dragState.pointerY) / Math.max(1, rect.height)
    if (!dragState.moved && Math.hypot(dx, dy) < 0.003) return
    if (!dragState.moved) {
      pushUndoSnapshot()
      dragState.moved = true
    }
    if (item.legacy) {
      const key = item.legacyKey
      item.legacy = false
      if (slide.legacyContent) {
        delete slide.legacyContent[key]
        if (key === 'bullets') delete slide.legacyContent.bullets
      }
    }
    if (dragState.mode === 'resize') {
      item.w = Math.max(0.06, Math.min(1 - dragState.startX, dragState.startW + dx))
      item.h = Math.max(0.05, Math.min(1 - dragState.startY, dragState.startH + dy))
    } else {
      item.x = Math.max(0, Math.min(1 - item.w, dragState.startX + dx))
      item.y = Math.max(0, Math.min(1 - item.h, dragState.startY + dy))
    }
    renderPreview()
    persistSlides()
  })
  window.addEventListener('pointerup', () => { dragState = null })

  /* Approximate placeholder regions for empty text elements */
  function getPlaceholderRegion(key) {
    const slide = currentSlide()
    if (!slide) return null
    const style = resolveSlideStyle(slide)
    const pad = PADDING_RATIOS[style.padding] || PADDING_RATIOS.normal
    const isSplit = style.layout === 'split'
    const leftW = isSplit ? (1 - pad.x * 2) * 0.42 : (1 - pad.x * 2)
    const rightX = isSplit ? pad.x + (1 - pad.x * 2) * 0.48 : pad.x
    const rightW = isSplit ? (1 - pad.x * 2) * 0.52 : (1 - pad.x * 2)

    if (key === 'title') return { x: pad.x, y: pad.y, w: leftW, h: 0.08 }
    if (key === 'subtitle') {
      const titleH = lastRegions.title ? (lastRegions.title.y + lastRegions.title.h) : (pad.y + 0.08)
      return { x: pad.x, y: titleH + 0.01, w: leftW, h: 0.05 }
    }
    if (key === 'body') {
      if (style.layout === 'title-only') return null
      const baseY = isSplit ? pad.y : 0.35
      return { x: rightX, y: baseY, w: rightW, h: 0.06 }
    }
    if (key === 'bullets') {
      if (style.layout === 'title-only') return null
      const baseY = isSplit ? (pad.y + 0.08) : 0.5
      return { x: rightX, y: baseY, w: rightW, h: 0.06 }
    }
    return null
  }

  /* ─── True in-place contenteditable editing ─── */
  function openInlineEditor(key) {
    const slide = currentSlide()
    if (!slide) return
    const customElement = slide.elements?.find((item) => item.id === key || (item.legacy && item.legacyKey === key)) || null
    if (customElement) {
      selectedObjectId = customElement.id
      activeElement = customElement.type === 'text' ? 'body' : customElement.type
    } else {
      selectedObjectId = null
      activeElement = key
    }
    inlineEditingKey = key
    syncRibbon()
    el.hitLayer.innerHTML = ''

    const reg = customElement
      ? customElement
      : lastRegions[key] || getPlaceholderRegion(key) || { x: 0.08, y: 0.12, w: 0.84, h: 0.20 }
    const inplace = computeInplaceStyle(key)

    const overlay = document.createElement('div')
    overlay.className = 'se-inplace-edit'
    overlay.style.left = `${(reg.x * 100).toFixed(2)}%`
    overlay.style.top = `${(reg.y * 100).toFixed(2)}%`
    overlay.style.width = `${(reg.w * 100).toFixed(2)}%`
    overlay.style.minHeight = `${(reg.h * 100).toFixed(2)}%`

    if (inplace) {
      overlay.style.fontSize = `${inplace.fontSize.toFixed(1)}px`
      overlay.style.lineHeight = String(inplace.lineHeight)
      overlay.style.fontFamily = inplace.fontStack
      overlay.style.fontWeight = inplace.fontWeight
      overlay.style.fontStyle = inplace.fontStyle
      overlay.style.color = inplace.color
      overlay.style.textAlign = inplace.textAlign
      overlay.style.textDecoration = inplace.textDecoration
    }

    overlay.setAttribute('contenteditable', 'true')
    overlay.setAttribute('spellcheck', 'false')

    const initialVal = customElement
      ? (customElement.type === 'bullets' ? (customElement.items || []).join('\n') : customElement.text || '')
      : key === 'bullets'
      ? (Array.isArray(slide.bullets) ? slide.bullets.join('\n') : '')
      : (slide[key] || '')

    overlay.setAttribute('data-placeholder',
      (customElement?.type || key) === 'bullets'
        ? 'Type bullet points (one per line)…'
        : `Type ${(customElement?.type || key) === 'text' ? 'text' : ELEMENT_LABELS[customElement?.type || key]?.toLowerCase() || 'text'}…`)

    // Set initial text: use <br> for line breaks to keep it inline
    if (initialVal) {
      overlay.innerText = initialVal
    }

    el.hitLayer.appendChild(overlay)
    el.hitLayer.style.pointerEvents = 'auto'

    // Place caret at the end
    overlay.focus()
    const range = document.createRange()
    range.selectNodeContents(overlay)
    range.collapse(false)
    const sel = window.getSelection()
    sel.removeAllRanges()
    sel.addRange(range)

    pushUndoSnapshot()

    const commitText = () => {
      // Extract plain text from contenteditable
      const val = overlay.innerText || ''
      if (customElement) {
        if (customElement.type === 'bullets') {
          customElement.items = val.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
          if (customElement.legacy && slide.legacyContent) slide.legacyContent.bullets = customElement.items.slice()
        } else {
          customElement.text = val
          if (customElement.legacy && slide.legacyContent) slide.legacyContent[customElement.legacyKey] = val
          if (customElement.legacy) slide[customElement.legacyKey] = val
        }
      } else if (key === 'bullets') {
        const lines = val.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
        if (lines.length > 0) slide.bullets = lines
        else delete slide.bullets
      } else {
        if (val.trim()) slide[key] = val.trim()
        else delete slide[key]
      }
      persistSlides()
      renderSlideList()
      // Re-render canvas hiding the element being edited (the overlay shows it instead)
      const result = renderSlideToCanvas(el.canvas, slide, slide.w, slide.h, {
        longSideTarget: 1440,
        skipElement: customElement ? customElement.id : key,
        onImageReady: () => renderPreview(),
      })
      lastRegions = result.regions
    }

    overlay.addEventListener('input', commitText)

    const closeInline = () => {
      if (!inlineEditingKey) return
      inlineEditingKey = null
      el.hitLayer.style.pointerEvents = 'none'
      renderPreview()
    }

    overlay.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        closeInline()
      }
      // For single-line elements (not bullets), Enter closes the editor
      if (e.key === 'Enter' && !customElement && key !== 'bullets' && !e.shiftKey) {
        e.preventDefault()
        closeInline()
      }
      // Ctrl+Enter always closes
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault()
        closeInline()
      }
    })

    // Clicking outside the contenteditable closes it
    const onOutsideClick = (e) => {
      if (!el.hitLayer.contains(e.target)) {
        closeInline()
        document.removeEventListener('mousedown', onOutsideClick, true)
      }
    }
    // Delay listener attachment to avoid the double-click that opened us from triggering close
    requestAnimationFrame(() => {
      document.addEventListener('mousedown', onOutsideClick, true)
    })
  }

  el.canvasBox.addEventListener('click', (e) => {
    if (inlineEditingKey) return
    if (e.target === el.canvas || e.target === el.canvasBox) {
      selectedObjectId = null
      activeElement = 'background'
      switchTab('background')
      syncRibbon()
      renderHitBoxes()
    }
  })

  function renderPreview() {
    sizeCanvasBox()
    const slide = currentSlide()
    if (!slide) {
      el.poseBar.innerHTML = '<span>No slide selected</span>'
      return
    }
    const result = renderSlideToCanvas(el.canvas, slide, slide.w, slide.h, {
      longSideTarget: 1440,
      onImageReady: () => renderPreview(),
    })
    lastRegions = result.regions
    renderHitBoxes()

    const heightLabel = slide.yAbsolute
      ? `y: <b>${Number(slide.y || 0).toFixed(2)}</b>`
      : `lift: <b>${Number(slide.lift ?? 3).toFixed(2)}</b>`
    el.poseBar.innerHTML = `
      <span>#${String(slide.n).padStart(2, '0')}</span>
      <span>Size <b>${Number(slide.w).toFixed(2)}×${Number(slide.h).toFixed(2)}</b></span>
      <span>Pos <b>${Number(slide.x).toFixed(2)}, ${Number(slide.z).toFixed(2)}</b></span>
      <span>${heightLabel}</span>
      <span>RotY <b>${Number(slide.rotY || 0).toFixed(1)}°</b></span>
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
      const freeTitle = slide.elements?.find((item) => item.type === 'title' && item.text?.trim())?.text
      const freeSubtitle = slide.elements?.find((item) => item.type === 'subtitle' && item.text?.trim())?.text
      const freeText = slide.elements?.find((item) => item.type === 'text' && item.text?.trim())?.text
      const freeBullets = slide.elements?.filter((item) => item.type === 'bullets').reduce((count, item) => count + (item.items?.length || 0), 0) || 0
      const title = (freeTitle || slide.title || '').trim()
      const bulletCount = freeBullets || (Array.isArray(slide.bullets) ? slide.bullets.filter(Boolean).length : 0)
      const subText = freeSubtitle?.trim()
        || freeText?.trim().split(/\r?\n/)[0]
        || slide.subtitle?.trim()
        || (bulletCount > 0 ? `${bulletCount} bullet${bulletCount === 1 ? '' : 's'}` : '')
        || (slide.body?.trim() ? slide.body.trim().split(/\r?\n/)[0] : '')
        || `${Number(slide.w).toFixed(1)}×${Number(slide.h).toFixed(1)}`

      const thumbBg = style.bgType === 'linear'
        ? `linear-gradient(${style.bgAngle}deg, ${style.bgColor}, ${style.bgColor2})`
        : style.bgColor

      btn.innerHTML = `
        <span class="se-slide-thumb" style="background:${thumbBg};color:${style.titleColor}">${String(slide.n).padStart(2, '0')}</span>
        <span class="se-slide-meta">
          <div class="se-slide-title${title ? '' : ' is-blank'}"></div>
          <div class="se-slide-sub"></div>
        </span>
      `
      btn.querySelector('.se-slide-title').textContent = title || 'Blank slide'
      btn.querySelector('.se-slide-sub').textContent = subText
      btn.addEventListener('click', () => selectSlide(idx))
      el.list.appendChild(btn)
    })

    const activeBtn = el.list.children[selectedIndex]
    if (activeBtn) activeBtn.scrollIntoView({ block: 'nearest' })
  }

  function syncRibbon() {
    const slide = currentSlide()
    const hasSlide = Boolean(slide)

    el.prev.disabled = !hasSlide || selectedIndex <= 0
    el.next.disabled = !hasSlide || selectedIndex >= slides.length - 1
    el.dup.disabled = !hasSlide
    el.up.disabled = !hasSlide || selectedIndex <= 0
    el.down.disabled = !hasSlide || selectedIndex >= slides.length - 1
    el.del.disabled = !hasSlide || slides.length <= 1
    el.counter.textContent = hasSlide ? `Slide ${selectedIndex + 1} / ${slides.length}` : 'Slide 0 / 0'
    const selected = selectedObject()
    const selectedLabel = selected ? (selected.type === 'text' ? 'Text Box' : ELEMENT_LABELS[selected.type] || selected.type) : null
    el.targetPill.textContent = `Editing: ${selectedLabel || ELEMENT_LABELS[activeElement] || 'Slide'}`

    if (!slide) return

    const style = resolveSlideStyle(slide)
    const elStyle = getActiveElementStyle(slide)

    el.layout.value = style.layout
    el.padding.value = style.padding
    el.dividerToggle.classList.toggle('is-active', style.showDivider)
    el.accentColor.value = style.accentColor

    el.elFont.value = elStyle.fontFamily
    el.elSize.value = String(elStyle.sizeScale)
    el.elSizeVal.textContent = `${elStyle.sizeScale.toFixed(2)}×`
    el.elBold.classList.toggle('is-active', elStyle.bold)
    el.elItalic.classList.toggle('is-active', elStyle.italic)
    el.elUnderline.classList.toggle('is-active', elStyle.underline)
    el.elColor.value = elStyle.color
    el.elGradToggle.classList.toggle('is-active', elStyle.gradientEnabled)
    el.elGradColor2.value = elStyle.gradientColor2
    el.elShadowToggle.classList.toggle('is-active', elStyle.shadowEnabled)
    el.elShadowColor.value = elStyle.shadowColor
    el.elShadowBlur.value = String(elStyle.shadowBlur)
    el.elShadowBlurVal.textContent = `${elStyle.shadowBlur}px`
    el.elAlignBtns.forEach((b) => b.classList.toggle('is-active', b.dataset.elAlign === elStyle.align))

    el.bgType.value = style.bgType
    el.bgColor.value = style.bgColor
    el.bgColor2.value = style.bgColor2
    el.bgAngle.value = String(style.bgAngle)
    el.bgAngleVal.textContent = `${style.bgAngle}°`
    el.bgFadeToggle.classList.toggle('is-active', style.bgFadeEnabled)
    el.bgFadeToggle.setAttribute('aria-pressed', String(style.bgFadeEnabled))
    el.bgFadeColor.value = style.bgFadeColor
    el.bgFadeAngle.value = String(style.bgFadeAngle)
    el.bgFadeAngleVal.textContent = `${style.bgFadeAngle}°`
    el.bgFadeStart.value = String(style.bgFadeStartOpacity)
    el.bgFadeStartVal.textContent = `${Math.round(style.bgFadeStartOpacity * 100)}%`
    el.bgFadeEnd.value = String(style.bgFadeEndOpacity)
    el.bgFadeEndVal.textContent = `${Math.round(style.bgFadeEndOpacity * 100)}%`
    for (const control of [el.bgFadeColor, el.bgFadeAngle, el.bgFadeStart, el.bgFadeEnd]) {
      control.disabled = !style.bgFadeEnabled
    }
    el.paperGrain.classList.toggle('is-active', style.paperGrain)
    el.bgImgFit.value = style.bgImageFit
    el.bgImgOpacity.value = String(style.bgImageOpacity)
    el.bgOverlayOpacity.value = String(style.bgOverlayOpacity)
    el.bgOverlayColor.value = style.bgOverlayColor
    el.bgImgRemove.disabled = !style.bgImageId
  }

  function selectSlide(index) {
    inlineEditingKey = null
    selectedObjectId = null
    el.hitLayer.style.pointerEvents = 'none'
    selectedIndex = slides.length === 0 ? -1 : Math.max(0, Math.min(slides.length - 1, index))
    renderSlideList()
    syncRibbon()
    renderPreview()
  }

  // Ribbon Home handlers
  el.layout.addEventListener('change', () => { pushUndoSnapshot(); updateSlideStyleProp('layout', el.layout.value) })
  el.padding.addEventListener('change', () => { pushUndoSnapshot(); updateSlideStyleProp('padding', el.padding.value) })
  el.dividerToggle.addEventListener('click', () => {
    const slide = currentSlide()
    if (!slide) return
    pushUndoSnapshot()
    updateSlideStyleProp('showDivider', !resolveSlideStyle(slide).showDivider)
  })
  el.accentColor.addEventListener('input', () => updateSlideStyleProp('accentColor', el.accentColor.value))

  el.elFont.addEventListener('change', () => { pushUndoSnapshot(); updateElementStyleProp('fontFamily', el.elFont.value) })
  el.elSize.addEventListener('input', () => updateElementStyleProp('sizeScale', Number(el.elSize.value)))
  el.sizeDec.addEventListener('click', () => {
    const slide = currentSlide()
    if (!slide) return
    pushUndoSnapshot()
    const cur = getActiveElementStyle(slide).sizeScale
    updateElementStyleProp('sizeScale', Math.max(0.5, Number((cur - 0.1).toFixed(2))))
  })
  el.sizeInc.addEventListener('click', () => {
    const slide = currentSlide()
    if (!slide) return
    pushUndoSnapshot()
    const cur = getActiveElementStyle(slide).sizeScale
    updateElementStyleProp('sizeScale', Math.min(2.5, Number((cur + 0.1).toFixed(2))))
  })

  el.elBold.addEventListener('click', () => {
    const slide = currentSlide()
    if (!slide) return
    pushUndoSnapshot()
    updateElementStyleProp('bold', !getActiveElementStyle(slide).bold)
  })
  el.elItalic.addEventListener('click', () => {
    const slide = currentSlide()
    if (!slide) return
    pushUndoSnapshot()
    updateElementStyleProp('italic', !getActiveElementStyle(slide).italic)
  })
  el.elUnderline.addEventListener('click', () => {
    const slide = currentSlide()
    if (!slide) return
    pushUndoSnapshot()
    updateElementStyleProp('underline', !getActiveElementStyle(slide).underline)
  })

  el.elColor.addEventListener('input', () => updateElementStyleProp('color', el.elColor.value))
  el.elGradToggle.addEventListener('click', () => {
    const slide = currentSlide()
    if (!slide) return
    pushUndoSnapshot()
    updateElementStyleProp('gradientEnabled', !getActiveElementStyle(slide).gradientEnabled)
  })
  el.elGradColor2.addEventListener('input', () => {
    updateElementStyleProp('gradientColor2', el.elGradColor2.value)
    updateElementStyleProp('gradientEnabled', true)
  })
  el.elShadowToggle.addEventListener('click', () => {
    const slide = currentSlide()
    if (!slide) return
    pushUndoSnapshot()
    updateElementStyleProp('shadowEnabled', !getActiveElementStyle(slide).shadowEnabled)
  })
  el.elShadowColor.addEventListener('input', () => {
    updateElementStyleProp('shadowColor', el.elShadowColor.value)
    updateElementStyleProp('shadowEnabled', true)
  })
  el.elShadowBlur.addEventListener('input', () => {
    updateElementStyleProp('shadowBlur', Number(el.elShadowBlur.value))
    updateElementStyleProp('shadowEnabled', true)
  })

  el.elAlignBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      pushUndoSnapshot()
      updateElementStyleProp('align', btn.dataset.elAlign)
    })
  })

  el.editActiveText.addEventListener('click', () => {
    const selected = selectedObject()
    if (selected) openInlineEditor(selected.id)
    else if (Array.isArray(currentSlide()?.elements)) createFreeformElement(activeElement === 'background' ? 'title' : activeElement === 'body' ? 'text' : activeElement)
    else openInlineEditor(getTargetTextKey())
  })

  el.quickBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      createFreeformElement(btn.dataset.quickEl)
    })
  })

  el.removeObject.addEventListener('click', () => {
    const slide = currentSlide()
    if (!slide?.elements || !selectedObjectId) return
    const index = slide.elements.findIndex((item) => item.id === selectedObjectId)
    if (index < 0) return
    pushUndoSnapshot()
    const removed = slide.elements[index]
    slide.elements.splice(index, 1)
    if (removed.legacy && slide.legacyContent) delete slide.legacyContent[removed.legacyKey]
    selectedObjectId = null
    persistSlides()
    syncRibbon()
    renderPreview()
  })

  el.addImage.addEventListener('click', () => el.objectImageFile.click())
  el.objectImageFile.addEventListener('change', async () => {
    const file = el.objectImageFile.files?.[0]
    el.objectImageFile.value = ''
    const slide = currentSlide()
    if (!file || !slide) return
    try {
      pushUndoSnapshot()
      const assetId = await saveImageAsset(file)
      const items = ensureFreeformElements(slide)
      const index = items.length
      const item = {
        id: `item_${Date.now().toString(36)}_${index}`,
        type: 'image',
        assetId,
        x: 0.33,
        y: 0.28,
        w: 0.34,
        h: 0.38,
      }
      items.push(item)
      selectedObjectId = item.id
      persistSlides()
      renderPreview()
      setStatus('Image added to slide', false)
    } catch {
      setStatus('Could not save image offline', true)
    }
  })

  // Background & Offline Image handlers
  el.bgType.addEventListener('change', () => { pushUndoSnapshot(); updateSlideStyleProp('bgType', el.bgType.value) })
  el.bgColor.addEventListener('input', () => updateSlideStyleProp('bgColor', el.bgColor.value))
  el.bgColor2.addEventListener('input', () => updateSlideStyleProp('bgColor2', el.bgColor2.value))
  el.bgAngle.addEventListener('input', () => updateSlideStyleProp('bgAngle', Number(el.bgAngle.value)))
  el.bgFadeToggle.addEventListener('click', () => {
    const style = resolveSlideStyle(currentSlide())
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
      syncRibbon()
      renderPreview()
      setStatus('Background image saved offline', false)
    } catch {
      setStatus('Could not save image offline', true)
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
    syncRibbon()
    renderPreview()
    const stillUsed = slides.some((s) => s.style?.bgImageId === oldId)
    if (!stillUsed) deleteImageAsset(oldId)
  })

  el.resetStyle.addEventListener('click', () => {
    const slide = currentSlide()
    if (!slide) return
    pushUndoSnapshot()
    delete slide.style
    persistSlides()
    syncRibbon()
    renderPreview()
    renderSlideList()
  })

  // Deck Actions
  el.prev.addEventListener('click', () => selectSlide(selectedIndex - 1))
  el.next.addEventListener('click', () => selectSlide(selectedIndex + 1))

  el.add.addEventListener('click', () => {
    pushUndoSnapshot()
    const insertAt = selectedIndex >= 0 ? selectedIndex + 1 : slides.length
    const entry = createNewSlideEntry(slides, selectedIndex)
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
  }

  function performRedo() {
    if (redoStack.length === 0) return
    undoStack.push(snapshotState())
    const next = redoStack.pop()
    slides.splice(0, slides.length, ...next.slides)
    persistSlides()
    updateHistoryButtons()
    selectSlide(next.selectedIndex)
  }

  el.undo.addEventListener('click', performUndo)
  el.redo.addEventListener('click', performRedo)

  // Import / Export
  el.exportBtn.addEventListener('click', () => {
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
  })

  el.importBtn.addEventListener('click', () => el.importFile.click())
  el.importFile.addEventListener('change', async () => {
    const file = el.importFile.files?.[0]
    el.importFile.value = ''
    if (!file) return
    try {
      const text = await file.text()
      const parsed = JSON.parse(text)
      if (!Array.isArray(parsed) || parsed.length === 0 || !parsed.every(isValidSlide)) {
        setStatus('Invalid slides JSON file', true)
        return
      }
      pushUndoSnapshot()
      restoreSlidesInto(slides, parsed)
      normalizeSlidesToSixteenByNine(slides)
      renumberSlides(slides)
      persistSlides()
      selectSlide(0)
    } catch {
      setStatus('Could not read JSON file', true)
    }
  })

  // Keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    const isEditable = document.activeElement?.isContentEditable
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
      }
    } catch {
      // Ignore malformed payloads
    }
  })

  updateHistoryButtons()
  selectSlide(selectedIndex)
}
