
import sharp from 'sharp'
import { readFile } from 'node:fs/promises'

const svg = await readFile(new URL('../public/favicon.svg', import.meta.url))

// Standard Android icon
await sharp(svg)
  .resize(192, 192)
  .png()
  .toFile('public/icon-192.png')

// High-resolution Android/PWA icon
await sharp(svg)
  .resize(512, 512)
  .png()
  .toFile('public/icon-512.png')

// iPhone home-screen icon
await sharp(svg)
  .resize(180, 180)
  .png()
  .toFile('public/apple-touch-icon.png')

// Android maskable icon with extra safe-area padding
const paddedIcon = await sharp(svg)
  .resize(384, 384)
  .png()
  .toBuffer()

await sharp({
  create: {
    width: 512,
    height: 512,
    channels: 4,
    background: '#2563EB',
  },
})
  .composite([{ input: paddedIcon, left: 64, top: 64 }])
  .png()
  .toFile('public/icon-maskable-512.png')

console.log('Attendly icons generated successfully!')
