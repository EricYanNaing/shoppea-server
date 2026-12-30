import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { env } from '../src/config/env.js';
if(env.NODE_ENV!=='development'||!new URL(env.DATABASE_URL).pathname.endsWith('_dev')) throw new Error('Development only');
const origin='http://localhost:5173';
const cookies=new Map<string,string>();
async function api(path:string,method='GET',body?:unknown,expected=200){
 const response=await fetch(origin+'/api/v1'+path,{method,headers:{Origin:origin,'Content-Type':'application/json',Cookie:Array.from(cookies,([k,v])=>k+'='+v).join('; ')},body:body?JSON.stringify(body):undefined});
 for(const cookie of response.headers.getSetCookie()){
 const pair=cookie.split(';')[0]!.split('=');
 cookies.set(pair[0]!,pair[1]!);
 }
 console.log(method,path,response.status);
 assert.equal(response.status,expected);
 if(path.endsWith('/qr')){
 assert.equal(response.headers.get('content-type'),'image/png');
 return Buffer.from(await response.arrayBuffer());
 }
 const result=await response.json();
 assert.equal(result.success,true);
 return result.data;
}
const products=await api('/products?limit=100');
const stores=await api('/stores?limit=100');
await api('/products/categories');
await api('/stores/categories');
const items=[];
for(const slug of ['wave-audio-studio','second-hand-studio']){
 const store=stores.find((s:{slug:string})=>s.slug==='sample-'+slug);
 assert.ok(store);
 const item=products.find((p:{storeId:string})=>p.storeId===store.id);
 await api('/stores/'+store.slug);
 const p=await api('/products/store/'+store.slug+'/'+item.slug);
 const v=p.variants.find((v:{availableQuantity:number})=>v.availableQuantity>0);
 items.push({variantId:v.id,quantity:1,unitPriceMinor:v.salePriceMinor??v.regularPriceMinor});
}
const email='shoppea-qa-'+randomUUID()+'@example.invalid',password=randomUUID();
const login={email,password};
await api('/auth/register','POST',{...login,policy:{ version: '1.0', accepted: true, language: 'en', adult: true, privacyAcknowledged: true } as const,confirmPassword:password,name:'Test Shopper'},201);
await api('/auth/login','POST',login);
const name='Sample Customer',phone='+66000000000',address={street:'1 Example Lane',city:'Bangkok',country:'Thailand',region:'',postalCode:''};
await api('/users/me','PATCH',{name,delivery:{phone,address}});
const cart=await api('/cart');
await api('/cart','PUT',{version:cart.version,items:items.map(({quantity,variantId})=>({quantity,variantId,selected:true}))});
await api('/auth/logout','POST');
await api('/auth/login','POST',login);
await api('/auth/refresh','POST');
assert.equal((await api('/auth/me')).name,name);
assert.deepEqual(await api('/users/me/delivery'),{address,phone});
assert.equal((await api('/cart')).lines.length,2);
const payload={policy:{ version: '1.0', accepted: true, language: 'en' } as const,idempotencyKey:randomUUID(),currency:'THB',items,delivery:{name,phone,...address}};
const checkout=await api('/orders/checkout','POST',payload,201);
assert.equal(checkout.orders.length,2);
assert.equal((await api('/orders/checkout','POST',payload)).id,checkout.id);
assert.equal((await api('/cart')).lines.length,0);
assert.equal((await api('/orders/checkout/'+checkout.id)).orders.length,2);
const orders=await api('/orders?page=1&limit=10');
assert.equal(orders.length,2);
const images=[];
for(const {id} of orders){
 const path='/orders/'+id;
 assert.equal((await api(path)).history[0].status,'PENDING');
 images.push(await api(path+'/qr'));
 await api(path+'/status','PATCH',{status:'CANCELLED'});
 assert.equal((await api(path)).status,'CANCELLED');
}
assert.notDeepEqual(images[0],images[1]);
await api('/auth/logout','POST');
console.log('Passed. Both synthetic orders cancelled.');
