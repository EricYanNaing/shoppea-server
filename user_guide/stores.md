# Stores module

Store endpoints are mounted at `/api/v1/stores`. Public store reads expose only `ACTIVE` stores. Authenticated management requests use the cookies described in [auth.md](auth.md).

## Store lifecycle

```text
Merchant submits store + categories -> PENDING_REVIEW -> Admin activates -> ACTIVE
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
  "name": "My Fashion Shop",
  "categoryIds": ["category-id-from-list"],
  "description": "Clothing and accessories"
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
| PATCH | `/:id/review` | Admin | Set status to `ACTIVE` or `SUSPENDED` |
| POST | `/categories` | Admin | Create category |
| PATCH | `/categories/:id` | Admin | Update category |
| DELETE | `/categories/:id` | Admin | Delete category and detach it from stores |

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
2. Submit store name and selected category IDs using `POST /`.
3. Show the returned generated slug and `PENDING_REVIEW` status in the merchant dashboard.
4. Poll or refresh `GET /me` to reflect admin approval or suspension.
5. Once active, the store becomes available at `/api/v1/stores/:slug` and in public category-filtered listings.
