// Generates the placeholder PWA icons (PNG) with zero dependencies.
// Run: npm run icons
//
// The mark is a blocky "P" with a grind-bar underline, drawn on a 512x512
// design grid and rasterized with 4x4 supersampling. Everything stays inside
// the maskable-icon safe zone, so the same artwork works for every size.

import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { crc32, deflateSync } from 'node:zlib'

const OUT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'icons')

const BG = [12, 12, 11] // --color-bg
const INK = [196, 241, 53] // --color-lime

const inRect = (x, y, x0, y0, x1, y1) => x >= x0 && x <= x1 && y >= y0 && y <= y1
const inDisk = (x, y, cx, cy, r) => (x - cx) ** 2 + (y - cy) ** 2 <= r * r

// Shape test in 512-unit design space.
function isInk(x, y) {
  // Stem
  if (inRect(x, y, 150, 100, 222, 380)) return true

  // Bowl = (rect ∪ right half-disk) minus counter
  const bowl = inRect(x, y, 150, 100, 272, 280) || (x >= 272 && inDisk(x, y, 272, 190, 90))
  const counter = inRect(x, y, 222, 160, 272, 220) || (x >= 272 && inDisk(x, y, 272, 190, 30))
  if (bowl && !counter) return true

  // Skewed grind bar under the letter
  const skew = (428 - y) * 0.6
  if (y >= 408 && y <= 428 && x >= 160 + skew && x <= 352 + skew) return true

  return false
}

function render(size) {
  const SS = 4
  const scale = 512 / size
  const rowLen = size * 3 + 1
  const raw = Buffer.alloc(rowLen * size)

  for (let py = 0; py < size; py++) {
    raw[py * rowLen] = 0 // filter: none
    for (let px = 0; px < size; px++) {
      let hits = 0
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const x = (px + (sx + 0.5) / SS) * scale
          const y = (py + (sy + 0.5) / SS) * scale
          if (isInk(x, y)) hits++
        }
      }
      const a = hits / (SS * SS)
      const o = py * rowLen + 1 + px * 3
      for (let c = 0; c < 3; c++) raw[o + c] = Math.round(BG[c] + (INK[c] - BG[c]) * a)
    }
  }

  return encodePng(size, size, raw)
}

function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([len, body, crc])
}

function encodePng(width, height, raw) {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 2 // color type: RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

const targets = [
  ['apple-touch-icon.png', 180],
  ['icon-192.png', 192],
  ['icon-512.png', 512],
  ['icon-maskable-512.png', 512],
]

mkdirSync(OUT_DIR, { recursive: true })
for (const [name, size] of targets) {
  writeFileSync(join(OUT_DIR, name), render(size))
  console.log(`wrote public/icons/${name} (${size}x${size})`)
}
