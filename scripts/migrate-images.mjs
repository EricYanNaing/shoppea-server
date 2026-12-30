import { prisma } from '../src/config/database.ts';
import { env } from '../src/config/env.ts';
import { v2 as cloud } from 'cloudinary';
import sharp from 'sharp';
import { createHash } from 'node:crypto';
import {
  readFileSync,
  mkdirSync,
  writeFileSync,
  existsSync,
  appendFileSync,
} from 'node:fs';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

const mode = process.argv[2];
assert(['upload', 'apply', 'verify', 'restore'].includes(mode));
const database = new URL(env.DATABASE_URL);
assert(env.NODE_ENV === 'development' && database.pathname.endsWith('_dev'));
const {
  CLOUDINARY_CLOUD_NAME: cloud_name,
  CLOUDINARY_API_KEY: api_key,
  CLOUDINARY_API_SECRET: api_secret,
} = process.env;
assert(cloud_name && api_key && api_secret);
cloud.config({ cloud_name, api_key, api_secret, secure: true });
const hash = (value) => createHash('sha256').update(value).digest('hex');
const dir =
  '.image-migration/' +
  hash(database.host + database.pathname + cloud_name).slice(0, 16);
mkdirSync(dir, { recursive: true });
const backup = dir + '/original.json',
  log = dir + '/verified.jsonl';
const sample = {
  id: { startsWith: 'sample-product-' },
  store: { id: { startsWith: 'sample-store-' } },
};
async function inventory() {
  const common = { id: true, updatedAt: true };
  return {
    store: await prisma.store.findMany({
      where: { id: { startsWith: 'sample-store-' } },
      select: { ...common, logoUrl: true, bannerUrl: true },
    }),
    product: await prisma.product.findMany({
      where: sample,
      select: { ...common, mainImageUrl: true, galleryImageUrls: true },
    }),
    productVariant: await prisma.productVariant.findMany({
      where: {
        id: { startsWith: 'sample-' },
        product: sample,
        imageUrl: { not: null },
      },
      select: { ...common, imageUrl: true },
    }),
  };
}
const cdn = 'https://res.cloudinary.com/' + cloud_name + '/image/upload/';
async function download(url) {
  const response = await fetch(url, {
    redirect: 'error',
    signal: AbortSignal.timeout(25000),
    headers: { Accept: 'image/jpeg,image/png,image/webp,image/svg+xml' },
  });
  if (!response.ok) throw Error('HTTP ' + response.status);
  const bytes = Buffer.from(await response.arrayBuffer());
  assert(bytes.length > 0 && bytes.length < 20_000_000);
  return bytes;
}
async function migrate(url) {
  const u = new URL(url);
  assert(
    u.protocol === 'https:' &&
      ['images.unsplash.com', 'api.dicebear.com'].includes(u.host),
  );
  const data = await download(url);
  const image = sharp(data, { limitInputPixels: 40000000 });
  const { format } = await image.metadata();
  const bytes =
    format === 'svg' ? await image.resize(384, 384).png().toBuffer() : data;
  assert(['jpeg', 'png', 'webp', 'svg'].includes(format));
  const public_id = 'shoppea/sample/' + hash(bytes);
  const result = await new Promise((resolve, reject) => {
    const stream = cloud.uploader.upload_stream(
      { public_id, overwrite: false, resource_type: 'image', timeout: 40000 },
      (err, res) => (err ? reject(err) : resolve(res)),
    );
    stream.on('error', reject);
    stream.end(bytes);
  });
  const delivered = result.secure_url;
  assert(delivered.startsWith(cdn) && delivered.includes(public_id));
  const served = await download(delivered);
  assert.equal(hash(served), hash(bytes));
  await sharp(served).stats();
  return delivered;
}
async function parallel(urls, job) {
  const queue = [...urls];
  let failed = 0,
    done = 0;
  await Promise.all(
    Array.from({ length: 5 }, async () => {
      while (queue.length) {
        const url = queue.shift();
        for (let i = 0; i < 3; i++) {
          try {
            await job(url);
            break;
          } catch (err) {
            if (i === 2) {
              failed++;
              console.error(
                'Failed',
                url,
                err.http_code || err.message?.slice(0, 80),
              );
            } else await delay(1500 * (i + 1));
          }
        }
        if (++done % 25 === 0) console.log(done, '/', urls.length);
      }
    }),
  );
  if (failed) throw Error(failed + ' images failed');
}
function fields({ id, updatedAt, ...rest }) {
  return rest;
}
try {
  const current = await inventory();
  if (!existsSync(backup)) {
    assert(mode === 'upload');
    writeFileSync(backup, JSON.stringify(current, null, 2), { flag: 'wx' });
  }
  const original = JSON.parse(readFileSync(backup, 'utf8'));
  const map = new Map(
    existsSync(log)
      ? readFileSync(log, 'utf8')
          .trim()
          .split('\n')
          .filter(Boolean)
          .map((line) => JSON.parse(line))
      : [],
  );
  const urls = Object.values(original)
    .flat()
    .flatMap((row) => Object.values(fields(row)).flat())
    .filter(Boolean);
  const unique = [...new Set(urls)];
  console.log(
    backup,
    urls.length,
    'references',
    unique.length,
    'unique',
    map.size,
    'verified',
  );
  if (mode === 'upload') {
    await parallel(
      unique.filter((u) => !map.has(u)),
      async (u) => {
        // The original running-shirt photo is gone (404). Reuse the training-shirt
        // source already present in this sample catalog, preserving the requested crop.
        const source = u.replace(
          '/photo-1583743814966-8936f37f4678?',
          '/photo-1521572163474-6864f9cf17ab?',
        );
        const delivered = map.get(source) ?? (await migrate(source));
        appendFileSync(log, JSON.stringify([u, delivered]) + '\n');
        map.set(u, delivered);
      },
    );
    console.log(
      'Verified',
      map.size,
      'sources',
      new Set(map.values()).size,
      'assets',
    );
  } else {
    assert(unique.every((url) => map.get(url)?.startsWith(cdn)));
    const changes = [];
    for (const model of Object.keys(original)) {
      const rows = new Map(current[model].map((row) => [row.id, row]));
      for (const old of original[model]) {
        const now = rows.get(old.id);
        assert(now, 'Row disappeared');
        const before = fields(old);
        const after = JSON.parse(JSON.stringify(before), (_, v) =>
          typeof v === 'string' ? map.get(v) : v,
        );
        const data = mode === 'restore' ? before : after;
        if (JSON.stringify(fields(now)) === JSON.stringify(data)) continue;
        assert(mode !== 'verify', 'Unexpected database URL');
        assert.deepEqual(fields(now), mode === 'restore' ? after : before);
        changes.push({
          model,
          where: { id: old.id, updatedAt: now.updatedAt },
          data,
        });
      }
    }
    if (mode === 'verify') {
      const base = process.env.STOREFRONT_URL;
      if (base) {
        const delivered = [];
        for (const path of ['products', 'stores']) {
          for (let page = 1; ; page++) {
            const res = await fetch(
              base + '/api/v1/' + path + '?limit=100&page=' + page,
            );
            assert(res.ok);
            const { data, meta } = await res.json();
            for (const row of data) {
              if (path === 'products' && row.id.startsWith('sample-product-'))
                delivered.push(
                  row.mainImageUrl,
                  ...row.galleryImageUrls,
                  ...row.variants.map((v) => v.imageUrl),
                );
              if (path === 'stores' && row.id.startsWith('sample-store-'))
                delivered.push(row.logoUrl, row.bannerUrl);
            }
            if (page >= meta.totalPages) break;
          }
        }
        assert.deepEqual(
          delivered.filter(Boolean).sort(),
          urls.map((u) => map.get(u)).sort(),
        );
        console.log('Storefront API references match');
      }
      await parallel([...new Set(map.values())], async (url) => {
        await sharp(await download(url)).stats();
      });
      console.log('Verified database and CDN', urls.length);
    } else {
      for (let i = 0; i < changes.length; i += 20) {
        await prisma.$transaction(
          async (tx) => {
            for (const { model, where, data } of changes.slice(i, i + 20)) {
              const result = await tx[model].updateMany({ where, data });
              assert.equal(result.count, 1, 'Concurrent change');
            }
          },
          { timeout: 45000 },
        );
        console.log(
          'Updated',
          Math.min(i + 20, changes.length),
          '/',
          changes.length,
        );
      }
    }
  }
} finally {
  await prisma.$disconnect();
}
