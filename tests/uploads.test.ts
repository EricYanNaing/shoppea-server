import { afterEach, expect, it, vi } from 'vitest';
import { Writable } from 'node:stream';
import request from 'supertest';
import { v2 as cloudinary } from 'cloudinary';
import { app } from '../src/app.js';
import { uploadProductImage } from '../src/modules/uploads/upload.service.js';

const png = Buffer.from('89504e470d0a1a0a', 'hex');
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

it('protects the upload endpoint and rejects mismatched image content', async () => {
  await request(app).post('/api/v1/uploads/product-images').type('image/png').send(png).expect(401);
  await expect(uploadProductImage('owner', 'image/jpeg', png)).rejects.toMatchObject({ statusCode: 415 });
  vi.stubEnv('CLOUDINARY_API_SECRET', '');
  await expect(uploadProductImage('owner', 'image/png', png)).rejects.toMatchObject({ statusCode: 503 });
});

it('scopes uploads to the actor and returns only public image fields', async () => {
  for (const key of ['CLOUDINARY_API_KEY','CLOUDINARY_CLOUD_NAME','CLOUDINARY_API_SECRET']) vi.stubEnv(key,'test');
  const mockUpload = vi.fn((options, done) => new Writable({
    write(chunk, _encoding, next) {
      expect(chunk).toEqual(png);
      done(null, { secure_url:'https://example.org/image.png', public_id: options.public_id, signature:'private' });
      next();
    },
  }));
  vi.spyOn(cloudinary.uploader,'upload_stream').mockImplementation(mockUpload as unknown as typeof cloudinary.uploader.upload_stream);
  expect(await uploadProductImage('owner','image/png',png)).toEqual({
    url:'https://example.org/image.png',publicId:expect.stringMatching(/^shoppea\/products\/owner\//),
  });
});
