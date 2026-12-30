# Customer integration

Run the API on port 3000 and Vite in the sibling shoppea-FE folder. Both projects use `npm run dev`. Development uses the server configured in the frontend Vite proxy. The API reads its private database and signing settings from the server environment. Use test contact details in development.

## Test catalog

After `npm run prisma:deploy` and `npm run prisma:generate`, run `npm run seed:dev` against a development database ending in `_dev` or `_test`. This imports the sibling frontend catalog fixtures once per sample shop, including opening inventory, category relationships and HTTPS image references. Rerunning skips existing sample shops. Sample merchant logins are disabled. Register a shopper on /register.

With both apps running and Vite on localhost port 5173, run `node --import tsx scripts/check-customer.ts` against development only. This writes a synthetic customer, delivery details and a two-shop checkout. It cancels both orders after checking history and the QR endpoints. Records remain for inspection. The script uses the running API through Vite, so check the proxy target first.

## Customer endpoints

Use the login cookie and prefix /api/v1.

- GET /cart returns data.version and data.lines with the current catalog prices and inventory.
- PUT /cart accepts the last version and up to 100 unique items. Each item contains variantId, quantity and selected. On 409 reload the cart. Successful checkout removes matching purchased lines transactionally.
- GET /users/me/delivery returns phone and address. PATCH /users/me accepts a delivery object alongside profile changes. The single address contains street, city, country, region and postalCode. Supply empty strings for unused region and postalCode. Set address to null to clear it.
- See [Orders](orders.md) for checkout, QR codes and tracking.

## Cloudinary product images

Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET in the private server .env file. Restart the API. Keep these credentials out of Vite, the browser and version control.

Authenticated merchants and admins can POST /api/v1/uploads/product-images. Send the file itself as the binary request body with Content-Type image/jpeg, image/png or image/webp. Maximum size is 5 MiB. Upload public product photos only. The endpoint returns 201 with data.url and data.publicId. Pass the HTTPS URL to the product create or edit API as mainImageUrl, a galleryImageUrls entry or a variant imageUrl. Uploading alone does not modify the product. Without credentials the endpoint returns 503 for valid authenticated uploads. Newly seeded catalogs start with external URLs. The migration below moves them to Cloudinary.

## Sample image migration

From shoppea-server, run the following against the seeded development database with Cloudinary configured. The upload step saves the original image fields in the ignored .image-migration folder, verifies each delivery and records its mapping. Keep this directory for rollback. Reruns resume the same snapshot. The discontinued running-shirt source uses the catalog training-shirt crops.

```sh
node --import tsx scripts/migrate-images.mjs upload
node --import tsx scripts/migrate-images.mjs apply
STOREFRONT_URL=http://localhost:5173 node --import tsx scripts/migrate-images.mjs verify
```

The restore command, `node --import tsx scripts/migrate-images.mjs restore`, reinstates the previous image URLs, including any previously broken sources. It leaves the Cloudinary files intact. The script checks the image fields and modification time before writing each batch. It skips unrelated shops and leaves past order snapshots alone.
