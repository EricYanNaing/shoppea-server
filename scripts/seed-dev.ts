import { sampleContacts } from './sample-contacts.js';
import { readFileSync } from 'node:fs';
import { prisma } from '../src/config/database.js';
import { env } from '../src/config/env.js';

if (env.NODE_ENV !== 'development' || !/_(dev|test)$/.test(new URL(env.DATABASE_URL).pathname))
  throw new Error('Sample data requires a development database ending in _dev or _test');

type Category = { name: string; slug: string };
type Listing = Category & { id: string; description: string; categories: Category[]; createdAt: string };
type Store = Listing & { logoUrl: string; bannerUrl: string };
type Product = Listing & { storeId: string; priceMinor: number; currency: string; mainImageUrl: string; galleryImageUrls: string[];
  variants: { id: string; label: string; options: Record<string,string>; sku: string; priceMinor: number|null; imageUrl: string|null; availableQuantity: number }[] };
function fixture<T>(name: string): T[] {
  const path = new URL('../../shoppea-FE/src/views/home/fake-responses/' + name + '.json', import.meta.url);
  return JSON.parse(readFileSync(path, 'utf8')).data;
}
const stores = fixture<Store>('shops');
const products = fixture<Product>('products');
const prefix = 'sample-';
const connect = (categories: Category[]) => ({ connect: categories.map(({slug}) => ({slug})) });
try {
  await prisma.storeCategory.createMany({ data: fixture<Category>('shop-categories').map(({name,slug})=>({name,slug})), skipDuplicates:true });
  await prisma.productCategory.createMany({ data: fixture<Category>('product-categories').map(({name,slug})=>({name,slug})), skipDuplicates:true });
  for (const store of stores) {
    const id = prefix + store.id;
    if (await prisma.store.findUnique({where:{id}})) continue;
    const ownerId = id + '-owner';
    await prisma.$transaction(async tx => {
      await tx.user.create({data:{id:ownerId,role:'MERCHANT',name:'Sample '+store.name,email:id+'@example.invalid',passwordHash:'disabled'}});
      await tx.store.create({data:{id,ownerId,name:store.name,slug:prefix+store.slug,description:store.description,
        contacts:{create:sampleContacts},logoUrl:store.logoUrl,bannerUrl:store.bannerUrl,status:'ACTIVE',categories:connect(store.categories),createdAt:new Date(store.createdAt)}});
      for(const p of products.filter(p=>p.storeId===store.id)){
        await tx.product.create({data:{
          id:prefix+'product-'+p.id,storeId:id,name:p.name,slug:p.slug,description:p.description,priceMinor:p.priceMinor,
          currency:p.currency,mainImageUrl:p.mainImageUrl,galleryImageUrls:p.galleryImageUrls,status:'ACTIVE',createdAt:new Date(p.createdAt),
          categories:connect(p.categories),variants:{create:p.variants.map(v=>({
            id:prefix+v.id,label:v.label,options:v.options,sku:v.sku,priceMinor:v.priceMinor,imageUrl:v.imageUrl,
            inventory:{create:{quantityOnHand:v.availableQuantity,...(v.availableQuantity?{movements:{create:{actorId:ownerId,type:'OPENING' as const,quantityDelta:v.availableQuantity}}}:{})}}
          }))}
        }});
      }
    },{timeout:45000});
  }
  console.log('Sample stores', await prisma.store.count({where:{id:{startsWith:'sample-store-'}}}),
    'products',await prisma.product.count({where:{id:{startsWith:'sample-product-'}}}));
} finally { await prisma.$disconnect(); }
