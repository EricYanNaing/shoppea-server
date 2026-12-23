# Products module

Product endpoints are mounted at `/api/v1/products`. Each listing belongs to one store, so different stores can independently list the same kind of item with their own photos, prices, variants, sales, and stock. Product categories are separate from store categories.

## Lifecycle and access

- Merchants can create products for stores they own; admins can create or manage products for any store.
- A product requires at least one admin-created product category and at least one variant.
- New products start as `PENDING_REVIEW`. Admins set `ACTIVE` or `SUSPENDED`; merchants cannot change status.
- Public APIs return products only when both product and store status are `ACTIVE`.
- Merchant changes to product identity (name, description, categories, photos, or variant structure) return the product to `PENDING_REVIEW`.
- Merchants can immediately change prices, sale schedule, and stock without approval. Admins can also make these changes.

## Photos and variants

The product has one required `mainImageUrl` and `galleryImageUrls`, an ordered array of additional HTTPS URLs for the detail-page gallery. A variant can have its own optional image URL for option-specific photos such as a selected color.

Each variant has a `label`, an `options` object, optional `sku`, optional `priceMinor` override, optional image URL, and its own inventory. For a product with no meaningful choices, use one default variant with an empty `options` object. Example options are `{ "Color": "Black", "Size": "Small" }`. Option combinations must be unique within a product.

Prices use integer minor units. For example, `priceMinor: 129900` with `currency: "THB"` means THB 1,299.00. A variant price overrides the product price; otherwise it inherits the product price.

## Sale calculation

The product stores an optional integer `discountPercent` from 1 to 99 and optional `saleStartsAt` / `saleEndsAt` timestamps. A missing start means the sale can start immediately; a missing end means it stays active until changed. If both dates exist, the end must be later than the start.

The server computes `isOnSale` and each variant's `salePriceMinor` at read time. It uses the variant override or inherited product price, then rounds to the nearest minor unit. The response also returns the regular price for comparison. A schedule outside its active time window returns `isOnSale: false` and `salePriceMinor: null`.

## Categories

`GET /categories` lists categories. Admins create, update, or delete them. Categories assigned to products cannot be deleted until products are reassigned; every product must retain at least one category.

Create a category (`POST /categories`, admin only):

```json
{
  "name": "Handbags",
  "slug": "handbags"
}
```

## Create a product

`POST /api/v1/products` requires a merchant/admin session. The `storeId` must belong to the merchant unless the caller is an admin.

```json
{
  "storeId": "store-id",
  "name": "Shoulder Bag",
  "description": "Leather shoulder bag",
  "categoryIds": ["product-category-id"],
  "priceMinor": 129900,
  "currency": "THB",
  "mainImageUrl": "https://cdn.example.com/bag-main.jpg",
  "galleryImageUrls": [
    "https://cdn.example.com/bag-side.jpg",
    "https://cdn.example.com/bag-inside.jpg"
  ],
  "discountPercent": 15,
  "saleStartsAt": "2026-12-24T00:00:00Z",
  "saleEndsAt": "2027-01-01T00:00:00Z",
  "variants": [
    {
      "label": "Black / Small",
      "options": { "Color": "Black", "Size": "Small" },
      "sku": "BAG-BLK-S",
      "quantityOnHand": 4,
      "imageUrl": "https://cdn.example.com/bag-black.jpg"
    },
    {
      "label": "White / Large",
      "options": { "Color": "White", "Size": "Large" },
      "sku": "BAG-WHT-L",
      "priceMinor": 134900,
      "quantityOnHand": 2
    }
  ]
}
```

The server generates a product slug unique within the store. Positive opening quantities are recorded as `OPENING` stock movements in the same transaction as product creation.

## Routes

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/` | Public | Active product list; optional keyword, category, storeId, page, limit |
| GET | `/categories` | Public | List product categories |
| GET | `/store/:storeSlug/:productSlug` | Public | Read active product and variant availability |
| GET | `/me` | Merchant/Admin | List own products; admin sees all |
| POST | `/` | Merchant/Admin | Submit product with required categories and variants |
| GET | `/:id/manage` | Owner/Admin | Read managed product, including review status |
| PATCH | `/:id/manage` | Owner/Admin | Update identity, photos, or categories; merchant changes resubmit |
| PATCH | `/:id/price` | Owner/Admin | Update regular product price immediately |
| PATCH | `/:id/sale` | Owner/Admin | Update discount and schedule immediately |
| POST | `/:id/variants` | Owner/Admin | Add a variant; merchant changes resubmit |
| PATCH | `/:id/variants/:variantId` | Owner/Admin | Update variant; structural changes resubmit, price changes are immediate |
| POST | `/:id/variants/:variantId/stock-adjustments` | Owner/Admin | Record receipt, return, or adjustment |
| GET | `/:id/variants/:variantId/stock-movements` | Owner/Admin | Read latest 100 stock movements |
| PATCH | `/:id/review` | Admin | Activate or suspend product |
| POST | `/:id/archive` | Owner/Admin | Archive product |
| POST | `/categories` | Admin | Create category |
| PATCH | `/categories/:categoryId` | Admin | Update category |
| DELETE | `/categories/:categoryId` | Admin | Delete an unused category |

Stock adjustment body:

```json
{
  "type": "RECEIPT",
  "quantityDelta": 5,
  "reason": "Supplier delivery"
}
```

Adjustments can be positive or negative but cannot reduce stock below reserved quantity. Receipts and returns must be positive. Every successful adjustment records actor, quantity delta, type, reason, and timestamp transactionally.

Public variant data includes `regularPriceMinor`, `isOnSale`, `salePriceMinor`, and `availableQuantity` (`quantityOnHand - reservedQuantity`). It does not expose internal inventory IDs, reserved quantity, stock movements, or owner IDs.
