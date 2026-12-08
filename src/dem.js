// Real-world elevation via AWS Terrain Tiles (Mapzen/Tilezen "terrarium" PNGs).
// Public S3 bucket, no API key. meters = (R*256 + G + B/256) - 32768
// Attribution: Terrain Tiles / Mapzen / Tilezen — AWS Open Data.

const TILE_URL = (z, x, y) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`
const TILE_PX = 256
const TILE_CACHE_DB = 'monolith-elevation-tile-cache'
let tileCachePromise = null

function openTileCache() {
  if (!('indexedDB' in window)) return Promise.resolve(null)
  if (!tileCachePromise) {
    tileCachePromise = new Promise((resolve) => {
      const request = indexedDB.open(TILE_CACHE_DB, 1)
      request.onupgradeneeded = () => request.result.createObjectStore('tiles')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => resolve(null)
      request.onblocked = () => resolve(null)
    })
  }
  return tileCachePromise
}

async function readCachedTile(key) {
  const db = await openTileCache()
  if (!db) return null
  return new Promise((resolve) => {
    const request = db.transaction('tiles', 'readonly').objectStore('tiles').get(key)
    request.onsuccess = () => resolve(request.result || null)
    request.onerror = () => resolve(null)
  })
}

async function cacheTile(key, blob) {
  const db = await openTileCache()
  if (!db) return
  await new Promise((resolve) => {
    const request = db.transaction('tiles', 'readwrite').objectStore('tiles').put(blob, key)
    request.onsuccess = resolve
    request.onerror = resolve
  })
}

async function getTileBlob(zoom, x, y, signal) {
  const key = `${zoom}/${x}/${y}`
  const cached = await readCachedTile(key)
  if (cached) return cached

  const response = await fetch(TILE_URL(zoom, x, y), { signal })
  if (!response.ok) throw new Error(`elevation tile ${key} → HTTP ${response.status}`)
  const blob = await response.blob()
  await cacheTile(key, blob)
  return blob
}

export async function loadDem({ lat, lon, zoom, tilesAcross = 3, signal }) {
  const n = 2 ** zoom
  const latRad = (lat * Math.PI) / 180
  const cx = Math.floor(((lon + 180) / 360) * n)
  const cy = Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n)

  const half = Math.floor(tilesAcross / 2)
  const sizePx = tilesAcross * TILE_PX
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = sizePx
  const ctx = canvas.getContext('2d', { willReadFrequently: true })

  const jobs = []
  for (let dy = -half; dy <= half; dy++) {
    for (let dx = -half; dx <= half; dx++) {
      const tx = (cx + dx + n) % n
      const ty = cy + dy
      if (ty < 0 || ty >= n) continue
      jobs.push(
        getTileBlob(zoom, tx, ty, signal)
          .then((blob) => createImageBitmap(blob))
          .then((img) => {
            ctx.drawImage(img, (dx + half) * TILE_PX, (dy + half) * TILE_PX)
            img.close()
          })
      )
    }
  }
  await Promise.all(jobs)

  const rgba = ctx.getImageData(0, 0, sizePx, sizePx).data
  const data = new Float32Array(sizePx * sizePx)
  let minM = Infinity
  let maxM = -Infinity
  let sum = 0
  for (let i = 0; i < data.length; i++) {
    const m = rgba[i * 4] * 256 + rgba[i * 4 + 1] + rgba[i * 4 + 2] / 256 - 32768
    data[i] = m
    if (m < minM) minM = m
    if (m > maxM) maxM = m
    sum += m
  }

  const metersPerPixel = (156543.03392 * Math.cos(latRad)) / 2 ** zoom
  return {
    data,
    size: sizePx,
    metersPerPixel,
    extentMeters: metersPerPixel * sizePx,
    minM,
    maxM,
    meanM: sum / data.length,
    lat,
    lon,
    zoom,
  }
}

// bilinear sample of the height grid at fractional pixel coords
export function sampleDem(dem, px, py) {
  const { data, size } = dem
  const x = Math.min(Math.max(px, 0), size - 1.001)
  const y = Math.min(Math.max(py, 0), size - 1.001)
  const x0 = Math.floor(x)
  const y0 = Math.floor(y)
  const fx = x - x0
  const fy = y - y0
  const i = y0 * size + x0
  const a = data[i]
  const b = data[i + 1]
  const c = data[i + size]
  const d = data[i + size + 1]
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy
}
