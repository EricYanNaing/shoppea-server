# Orders

Apply the migrations with `npm run prisma:deploy` against the intended database before starting the updated server. Generate the client with `npm run prisma:generate`. All routes below require the login cookie and use the prefix `/api/v1/orders`.

## Submit one checkout

Send `POST /checkout` as a customer. Generate one UUID for the checkout attempt and reuse it if the network request needs to be retried. Substitute real variant and store IDs from the catalog.

```json
{
  "policy": { "version": "1.0", "language": "en", "accepted": true },
  "idempotencyKey": "7169fc07-fb65-4c9e-b0ae-64bbea02bfb8",
  "currency": "THB",
  "items": [
    { "variantId": "headphones-black", "quantity": 1, "unitPriceMinor": 189000 },
    { "variantId": "earbuds-blue", "quantity": 1, "unitPriceMinor": 119000 },
    { "variantId": "coffee-blend", "quantity": 1, "unitPriceMinor": 35000 }
  ],
  "shipping": { "audio-store": "express", "coffee-store": "standard" },
  "delivery": {
    "name": "Alex",
    "phone": "+6612345678",
    "street": "1 Example Road",
    "city": "Bangkok",
    "country": "Thailand",
    "postalCode": "10110",
    "notes": "Call on arrival"
  }
}
```

Send one line per variant, up to 100. The server derives store membership from active variants, products and shops. It checks stock, currency and each displayed unit price against current catalog pricing, including scheduled sales. Supply the sale price when active. All amounts are integer minor units. Standard shipping defaults to zero. Express costs 8,000 minor units per shop and is available only in THB. Delivery region, postal code and notes are optional.

The server creates the checkout, one pending order per store, item and delivery snapshots, and initial history together. Any invalid line fails the whole checkout. A new submission returns 201. A retry returns 200 with the same checkout and order IDs. A different payload under the same key returns 409. Use a new key after changing the cart. Remove purchased cart lines only after success.

The response contains `data.id`, `currency`, `totalMinor`, `createdAt` and `orders[]`. The example above totals 351000 minor units across two orders. The original total stays fixed. Display each order's current status separately when an order is cancelled, expired or rejected.

## Read orders and QR codes

| Method | Path | Access |
| --- | --- | --- |
| GET | /checkout/:id | Customer who submitted it, including all shop orders |
| GET | / | Customer's purchases, merchant's own stores or all orders for admins |
| GET | /:id | One scoped order with items, delivery and status history |
| GET | /:id/qr | Same scope, PNG image |
| PATCH | /:id/status | Scoped fulfillment update |
| PATCH | /:id/payment | Owning merchant or admin, manual record only |

List filters include `page`, `limit` (default 20, max 100), `storeId` and `status`. For example, a merchant can retrieve `GET /api/v1/orders?status=PENDING`. Unrelated orders return 404. Individual order responses omit the parent checkout and other sellers' details.

Each order has a permanent, random, unique ID such as `SP-B2C4371A689FA51D` and a `qrUrl` relative to the API origin. Fetch the image with credentials. The PNG is generated on demand from that ID alone. Merchant scanning software reads the text and calls `GET /api/v1/orders/SP-B2C4371A689FA51D` using the merchant session. A scan does not confirm an order or authorize access. There is no public customer information in the code.

## Fulfillment and payment

Send a status body such as `{"status":"CONFIRMED"}`. The usual sequence is PENDING → CONFIRMED → PREPARING → SHIPPED → DELIVERED → COMPLETED. Each change affects one store order.

- Pending orders check stock without holding it. Customers may cancel. Merchants may reject, cancel or confirm. Pending orders expire after 24 hours. The server checks for expiry every minute in batches of 100 and rejects late confirmation even before the sweep.
- Confirmation reserves available inventory atomically. If stock is insufficient the update fails with 409. Merchants may cancel before shipment to release reservations.
- Shipment deducts stock and reservations together, recording a SALE movement per variant. Customers may mark a delivered order completed. Merchants and admins may also complete delivered orders.
- Payments are arranged directly. Use `{"paymentStatus":"PAID"}` after confirmation to record receipt. Use `{"paymentStatus":"REFUNDED"}` for a paid order after cancellation, delivery or completion. Cancellation alone does not imply a refund. No payment or refund is processed by this API.

## Verification

Run `npm test` for the mock suite, including PNG decoding. For an end-to-end test, migrate a disposable MySQL database on 127.0.0.1 with a name ending in `_test`. Set `ORDER_TEST_DATABASE_URL` to that database and run `node --import tsx tests/orders.mysql.ts`. This adds synthetic records. Use an isolated database and discard it after testing.
