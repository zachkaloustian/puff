// Shrinks a picked photo to a small square JPEG before it's uploaded.
// iPhone photos are often 3–10 MB; the result here is usually under 100 KB.

export const AVATAR_SIZE = 512
const QUALITY = 0.85

async function decode(file: File): Promise<ImageBitmap | HTMLImageElement> {
  // createImageBitmap applies the photo's EXIF rotation by default.
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(file)
    } catch {
      // Fall through to <img>, which can decode some formats bitmaps can't.
    }
  }
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    return img
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** Center-crops to a square and resizes to AVATAR_SIZE. Rejects with a human message. */
export async function prepareAvatar(file: File): Promise<Blob> {
  if (file.type && !file.type.startsWith('image/')) throw new Error('That file isn’t a photo. Pick a picture.')

  let image: ImageBitmap | HTMLImageElement
  try {
    image = await decode(file)
  } catch {
    throw new Error('Couldn’t read that photo. Try a different one (JPEG or PNG work everywhere).')
  }

  const width = image instanceof HTMLImageElement ? image.naturalWidth : image.width
  const height = image instanceof HTMLImageElement ? image.naturalHeight : image.height
  const side = Math.min(width, height)
  if (!side) throw new Error('That photo is empty. Pick another one.')

  const out = Math.min(AVATAR_SIZE, side)
  const canvas = document.createElement('canvas')
  canvas.width = out
  canvas.height = out
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('This browser can’t resize photos.')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(image, (width - side) / 2, (height - side) / 2, side, side, 0, 0, out, out)
  if ('close' in image) image.close()

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', QUALITY))
  if (!blob) throw new Error('Couldn’t process that photo. Try another one.')
  return blob
}
