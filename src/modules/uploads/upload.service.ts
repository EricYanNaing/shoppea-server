import { randomUUID } from 'node:crypto';
import { v2 as cloudinary } from 'cloudinary';
import { AppError } from '../../utils/app-error.js';

export function imageType(bytes: Buffer) {
  if (bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'image/png';
  if (bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))) return 'image/jpeg';
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

export async function uploadProductImage(actorId: string, mime: string | undefined, bytes: unknown) {
  if (!Buffer.isBuffer(bytes) || !mime || imageType(bytes) !== mime) {
    throw new AppError(415, 'INVALID_IMAGE', 'Send a JPEG, PNG or WebP image');
  }
  const { CLOUDINARY_CLOUD_NAME: cloud_name, CLOUDINARY_API_KEY: api_key, CLOUDINARY_API_SECRET: api_secret } = process.env;
  if (!cloud_name || !api_key || !api_secret) {
    throw new AppError(503, 'UPLOAD_DISABLED', 'Image storage is not configured');
  }
  const failed = new AppError(502, 'UPLOAD_FAILED', 'Image upload failed');
  return new Promise<{ url: string; publicId: string }>((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream({
      cloud_name, api_key, api_secret, resource_type: 'image', overwrite: false,
      public_id: 'shoppea/products/' + actorId + '/' + randomUUID(),
      allowed_formats: ['jpg', 'jpeg', 'png', 'webp'], timeout: 30000,
    }, (error, result) => {
      if (error || !result?.secure_url?.startsWith('https://')) return reject(failed);
      resolve({ url: result.secure_url, publicId: result.public_id });
    });
    stream.on('error', () => reject(failed));
    stream.end(bytes);
  });
}
