import sharp from 'sharp'

await sharp('public/attendly-share.svg')
  .resize(1200, 630)
  .png()
  .toFile('public/attendly-share.png')

console.log('Attendly share image created!')