# Stores module

Store endpoints are mounted at `/api/v1/stores`. Public store reads expose only `ACTIVE` stores. Authenticated management requests use the cookies described in [auth.md](auth.md).

## Store lifecycle

```text
Merchant submits store + categories + contacts -> PENDING_REVIEW -> Admin activates -> ACTIVE
                                                    Admin suspends an active store -> SUSPENDED
```

An owner edit sends the store back to `PENDING_REVIEW`. Store name edits preserve its existing public slug. Slugs are generated on the server from the original name; collisions receive a numeric suffix.

## Store categories and initial setup

Categories are managed by admins and are public to read. Before a merchant submits a store, an admin creates categories and the frontend loads them with `GET /api/v1/stores/categories`.

Create category (`POST /api/v1/stores/categories`, admin only):

```json
{
  "name": "Fashion",
  "slug": "fashion"
}
```

The merchant submits selected category IDs:

```json
{
  "policy": { "version": "1.0", "language": "en", "accepted": true, "adult": true, "privacyAcknowledged": true },
  "name": "My Fashion Shop",
  "categoryIds": ["category-id-from-list"],
  "description": "Clothing and accessories",
  "contacts": [
    { "platform": "FACEBOOK", "url": "https://www.facebook.com/profile.php?id=61561107354788", "isPrimary": true },
    { "platform": "FACEBOOK", "url": "https://www.facebook.com/profile.php?id=61582751379834" }
  ]
}
```

Category slugs are suitable for public filters. Example: `GET /api/v1/stores?category=fashion`. An optional `keyword` matches store names; `page` defaults to 1 and `limit` defaults to 10 (maximum 100).

## Endpoints

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/` | Public | Paginated active stores; optional `keyword` and `category` |
| GET | `/categories` | Public | List available categories |
| GET | `/:slug` | Public | Read one active store |
| GET | `/me` | Merchant/Admin | Merchant's stores; admin sees all |
| POST | `/` | Merchant/Admin | Submit a store for review |
| GET | `/:id/manage` | Owner/Admin | Read store and status |
| PATCH | `/:id/manage` | Owner/Admin | Edit store profile/categories |
| POST | `/:id/contacts` | Owner/Admin | Add a contact |
| PATCH | `/:id/contacts/:contactId` | Owner/Admin | Edit a contact or make it primary |
| DELETE | `/:id/contacts/:contactId` | Owner/Admin | Remove a secondary contact |
| PATCH | `/:id/review` | Admin | Set status to `ACTIVE` or `SUSPENDED` |
| POST | `/categories` | Admin | Create category |
| PATCH | `/categories/:id` | Admin | Update category |
| DELETE | `/categories/:id` | Admin | Delete category and detach it from stores |

## Social contacts

Every new store needs at least one contact. A single link defaults to primary. For multiple links mark exactly one with `isPrimary: true`. Multiple pages on the same platform are allowed. The server checks the platform and HTTPS link format. Reviewers should verify that the merchant controls the destination.

Supported platforms include `FACEBOOK` (page name or profile.php?id=...), `MESSENGER` (m.me), `TELEGRAM` (t.me), `LINE` (line.me or lin.ee), `WHATSAPP` (wa.me with international digits), and `INSTAGRAM` (instagram.com).

Read `contacts` on store list, detail and management responses. Each entry contains `id`, `displayName`, `platform`, `url` and `isPrimary`. The primary appears first. Mutation responses return the updated list.

- Set `displayName` on creation or PATCH to give the channel a customer-facing name (1–80 characters). Send `null` to restore the localized default.
- POST one contact object to add another link. Include `isPrimary: true` to promote it immediately.
- PATCH the desired contact with `{"isPrimary":true}` to switch the default atomically. Send `url` or `platform` to edit a link.
- DELETE a secondary link only. Promote another link before deleting the current primary. Duplicate URLs and deleting a primary return 409.
- Merchant changes put the entire shop back into review. Admins must approve the shop before customers can see the new links. Order and checkout responses expose current links in each order's `store.contacts`, empty while the shop is inactive.

Run `npm run prisma:deploy` before deploying this API. Supply legitimate links for existing stores using the contacts endpoint. On a development or test database only, `node --import tsx scripts/backfill-dev-contacts.ts` adds both example pages to every shop without contacts. It skips shops that have links.

For integration tests set `CONTACT_TEST_DATABASE_URL` to a disposable migrated MySQL database on 127.0.0.1 ending in `_test`. Run `node --import tsx tests/store-contacts.mysql.ts`.

## Access and frontend behavior

- `ownerId`, status, and slug are server controlled on merchant creation.
- A merchant can only access stores they own. Admins can access all stores.
- A merchant's store update can include `name`, `categoryIds`, `description`, `logoUrl`, or `bannerUrl`; unknown fields are rejected.
- Editing details moves the merchant's store to `PENDING_REVIEW`; merchants cannot approve or suspend stores.
- Public listing/detail hides pending and suspended stores with no indication that the slug exists.
- Use category IDs for create/update payloads and category slugs for public filtering.
- Store management routes are authenticated; category management and status review are admin-only.

## Frontend flow

1. Load categories from `GET /categories` and present selectable options.
2. Submit store name, contacts and selected category IDs using `POST /`.
3. Show the returned generated slug and `PENDING_REVIEW` status in the merchant dashboard.
4. Poll or refresh `GET /me` to reflect admin approval or suspension.
5. Once active, the store becomes available at `/api/v1/stores/:slug` and in public category-filtered listings.
