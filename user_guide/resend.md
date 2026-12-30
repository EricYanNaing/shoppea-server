# Shoppea email verification

For the Gmail alternative see [Gmail setup](gmail.md). Both providers use the same endpoints.

## Test with one mailbox

1. Sign up at [Resend](https://resend.com/signup) using an inbox you control.
2. In [API Keys](https://resend.com/api-keys), create a development key with [Sending access](https://resend.com/docs/dashboard/api-keys/permissions). Copy it into the private server environment.
3. Set these values in `shoppea-server/.env`. Replace the example key.

```dotenv
EMAIL_PROVIDER=resend
RESEND_API_KEY=re_replace_with_your_key
RESEND_FROM=onboarding@resend.dev
```

4. Restart the backend with `npm run dev`. Start the frontend separately with `npm run dev` in shoppea-FE. Use real API mode. Keep both variables out of Git, Vercel and browser code.
5. Open Registration, enter **the email attached to your Resend account**, and choose Send code. If that address is already registered, use Forgot password. Check spam and the Resend Emails dashboard if needed. The [test sender restriction](https://resend.com/docs/knowledge-base/403-error-resend-dev-domain) prevents delivery to a second inbox.

## Enable customer delivery

1. Add a domain you own at [Domains](https://resend.com/domains), for example `mail.example.com`. Copy the exact sending DNS records from Resend to your DNS provider and verify the domain. Keep existing mailbox records intact. See the [domain guide](https://resend.com/docs/dashboard/domains/introduction).
2. Create a separate sending key scoped to the verified domain. On the Render backend service, add RESEND_API_KEY and set RESEND_FROM to a plain address on that domain, for example `accounts@mail.example.com`. Shoppea adds the display name. The Gmail support mailbox can remain the public support contact.
3. Run `npm run prisma:deploy` for each target database before release. Deploy the API and storefront together. Old forms omit the required code. Missing configuration returns EMAIL_UNAVAILABLE and blocks code requests. Existing logins continue to work.
4. Use two inboxes you control to test registration, password recovery and changing the email. Confirm the old session ends and the new email works. Check localized messages in English, Burmese and Thai. Never share codes or API keys in tickets.
5. Review the privacy notice and Resend message retention before launch. Remove sample accounts using third-party inboxes from public environments or replace them with controlled addresses. Reset codes go to the address on file, including for existing accounts.

## API

All request bodies are JSON. Language is en, my or th. Send code as a six-character string to preserve leading zeros.

| Method and path | Body |
| --- | --- |
| POST /api/v1/auth/registration-code | email, language |
| POST /api/v1/auth/register | existing registration fields, policy and code |
| POST /api/v1/auth/forgot-password | email, language |
| POST /api/v1/auth/reset-password | email, code, password, confirmPassword |
| POST /api/v1/auth/email-change-code | authenticated, email (new), currentPassword, language |
| PATCH /api/v1/users/me | authenticated, email (new), currentPassword, code and optional profile edits |

Each code expires in five minutes. Five incorrect attempts exhaust it. A replacement can be requested after 60 seconds and supersedes the prior code. A new login invalidates pending reset and change codes. The database stores keyed digests and removes expired rows on subsequent requests. Consumption is atomic with the account write. Successful reset and email change revoke sessions.

Forgot password returns 202 for known and unknown inboxes. The API dispatches recovery mail in the background. A process restart can interrupt it. Check server logs and Resend delivery history and retry after the cooldown. A 403 from Resend can indicate a sender restriction or key scope problem. Never log message contents.
