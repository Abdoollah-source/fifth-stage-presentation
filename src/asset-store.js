const DB_NAME = 'monolith-presentation-assets'
const STORE_NAME = 'images'
const DB_VERSION = 1

const MAX_SLIDE_IMAGES = 5

const bundledSlideImageModules = import.meta.glob(
  '../resources/images/**/*.{jpg,jpeg,png,JPG,JPEG,PNG}',
  { eager: true, import: 'default' },
)

const bundledImagesBySlide = new Map()
for (const [path, url] of Object.entries(bundledSlideImageModules)) {
  const match = /\/resources\/images\/(\d+)\/([^/]+\.(?:jpe?g|png))$/i.exec(path.replace(/\\/g, '/'))
  if (!match) continue
  const slideNumber = Number(match[1])
  const filename = match[2]
  if (!Number.isInteger(slideNumber)) continue
  const list = bundledImagesBySlide.get(slideNumber) || []
  const cleanTitle = filename
    .replace(/\.[^.]+$/, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\d{4}\s+\d{2}\s+\d{2}\b.*$/, '')
    .trim() || `Visual ${list.length + 1}`
  list.push({
    id: `resource_${slideNumber}_${filename}`,
    url,
    filename,
    title: cleanTitle,
  })
  bundledImagesBySlide.set(slideNumber, list)
}

for (const [slideNumber, list] of bundledImagesBySlide.entries()) {
  list.sort((a, b) => a.filename.localeCompare(b.filename, undefined, { numeric: true, sensitivity: 'base' }))
  if (list.length > MAX_SLIDE_IMAGES) {
    bundledImagesBySlide.set(slideNumber, list.slice(0, MAX_SLIDE_IMAGES))
  }
}

export function getAttachedImagesForSlide(entry) {
  if (!entry) return []
  const result = []
  const seen = new Set()

  const bundled = bundledImagesBySlide.get(entry.n)
  if (bundled) {
    for (const item of bundled) {
      if (seen.has(item.id)) continue
      seen.add(item.id)
      result.push({
        id: item.id,
        url: item.url,
        title: item.title,
      })
    }
  }

  if (Array.isArray(entry.attachedImages)) {
    for (let i = 0; i < entry.attachedImages.length; i++) {
      const item = entry.attachedImages[i]
      if (!item) continue
      const url = typeof item === 'string' ? item : item.url
      const assetId = typeof item === 'object' ? item.assetId : undefined
      const key = assetId || url
      if (!key || seen.has(key)) continue
      seen.add(key)
      result.push({
        id: key,
        url: url || null,
        assetId: assetId || null,
        title: (typeof item === 'object' && item.title) ? item.title : `Visual ${result.length + 1}`,
      })
    }
  }

  if (Array.isArray(entry.elements)) {
    for (const el of entry.elements) {
      if (el?.type === 'image' && el.assetId && !seen.has(el.assetId)) {
        seen.add(el.assetId)
        result.push({
          id: el.assetId,
          url: null,
          assetId: el.assetId,
          title: el.title || `Visual ${result.length + 1}`,
        })
      }
    }
  }

  return result.slice(0, MAX_SLIDE_IMAGES)
}

let dbPromise = null
const imageCache = new Map()
const loadingPromises = new Map()

function openAssetDb() {
  if (dbPromise) return dbPromise
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB is unavailable'))
  }
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME)
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error || new Error('Failed to open asset database'))
  })
  return dbPromise
}

function decodeBlobToImage(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob)
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(url)
      resolve(img)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('Failed to decode image'))
    }
    img.src = url
  })
}

export async function saveImageAsset(blob) {
  const id = `img_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
  const img = await decodeBlobToImage(blob)
  imageCache.set(id, img)

  const db = await openAssetDb()
  await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite')
    tx.objectStore(STORE_NAME).put(blob, id)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error || new Error('Failed to store image'))
  })
  return id
}

export function getCachedImage(assetId) {
  if (!assetId) return null
  return imageCache.get(assetId) || null
}

export function loadImageAsset(assetId, onReady) {
  if (!assetId) return Promise.resolve(null)
  const cached = imageCache.get(assetId)
  if (cached) {
    if (onReady) onReady(assetId, cached)
    return Promise.resolve(cached)
  }
  if (loadingPromises.has(assetId)) {
    const p = loadingPromises.get(assetId)
    if (onReady) p.then((img) => { if (img) onReady(assetId, img) })
    return p
  }

  const promise = openAssetDb()
    .then((db) => new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly')
      const req = tx.objectStore(STORE_NAME).get(assetId)
      req.onsuccess = () => resolve(req.result || null)
      req.onerror = () => reject(req.error)
    }))
    .then((blob) => (blob ? decodeBlobToImage(blob) : null))
    .then((img) => {
      loadingPromises.delete(assetId)
      if (img) {
        imageCache.set(assetId, img)
        if (onReady) onReady(assetId, img)
      }
      return img
    })
    .catch(() => {
      loadingPromises.delete(assetId)
      return null
    })

  loadingPromises.set(assetId, promise)
  return promise
}

export async function getImageBlob(assetId) {
  if (!assetId) return null
  try {
    const db = await openAssetDb()
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly')
      const req = tx.objectStore(STORE_NAME).get(assetId)
      req.onsuccess = () => resolve(req.result || null)
      req.onerror = () => reject(req.error || new Error('Failed to read image'))
    })
  } catch {
    return null
  }
}

export async function restoreImageAsset(assetId, blob) {
  if (!blob) throw new Error('Missing image blob')
  const id = assetId || `img_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
  const img = await decodeBlobToImage(blob)
  imageCache.set(id, img)

  const db = await openAssetDb()
  await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite')
    tx.objectStore(STORE_NAME).put(blob, id)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error || new Error('Failed to store image'))
  })
  return id
}

export async function deleteImageAsset(assetId) {
  if (!assetId) return
  imageCache.delete(assetId)
  try {
    const db = await openAssetDb()
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite')
      tx.objectStore(STORE_NAME).delete(assetId)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
  } catch {
    // Ignore cleanup errors when storage is unavailable
  }
}
