# Marketplace policies

The storefront serves seven public documents at `/policies/:document` in English, Burmese and Thai. The current edition is 1.0. Keep the versioned translations in shoppea-FE/src/views/policies/documents/v1 unchanged after publication. For revisions archive the previous edition, bump both version constants, and coordinate the client and API release.

GET /api/v1/policies returns the current version, languages and document keys. GET /api/v1/policies/me?page=1 returns only the signed-in user's decisions, 20 at a time.

Registration and store creation require an affirmative age declaration (18+), agreement to terms and acknowledgment of privacy. Shop creation additionally covers merchant and prohibited product rules. Checkout requires terms and returns acceptance. See the request examples in auth.md, stores.md and orders.md. The future merchant portal must show the documents and obtain the declarations before submitting the store. Do not preselect these choices.

The database creates each record in the same write as the account, shop or checkout. The API derives document keys and actor from the operation. A checkout retry keeps the first acceptance. Existing accounts and orders are never assigned fabricated decisions. User deletion cascades to these records. Optional cookie choices remain on the device for 180 days.

Apply the Prisma migration before starting the new API. Deploy the frontend and backend together. Older clients omit the required policy payload. Record the actual launch date, retention schedule and operator details before public launch.
