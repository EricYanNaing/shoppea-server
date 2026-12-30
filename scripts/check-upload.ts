// Explicit integration check. Creates one public test image and leaves it available for inspection.
import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import { imageType, uploadProductImage } from '../src/modules/uploads/upload.service.js';

const missing = ['CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET']
  .filter(key => !process.env[key]?.trim());
if (missing.length) {
  console.error('Missing server settings:', missing.join(', '));
  process.exitCode = 1;
} else {
  const file = new URL('../../shoppea-FE/public/images/campaign/audio.webp', import.meta.url);
  const bytes = await readFile(file);
  try {
    const image = await uploadProductImage('upload-test', 'image/webp', bytes);
    console.log('Uploaded:', image.url);
    const response = await fetch(image.url, { signal: AbortSignal.timeout(15000) });
    const delivered = Buffer.from(await response.arrayBuffer());
    if (!response.ok || imageType(delivered) !== 'image/webp') {
      throw new Error('Invalid delivery');
    }
    console.log('Verified WebP delivery', response.status, delivered.length, 'bytes');
  } catch (error) {
    console.error('Cloudinary check failed', error instanceof Error ? error.name : '');
    process.exitCode = 1;
  }
}
