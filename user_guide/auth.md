# Authentication module

Authentication endpoints are mounted at `/api/v1/auth`. Registration creates a `CUSTOMER` account. Merchant or admin access must be assigned through an authorized admin workflow or the operator-only first-admin command documented in the root README.

## Workflow

1. Configure [Gmail](gmail.md) or [Resend](resend.md), request a code with `POST /registration-code`, then include the emailed code in `POST /register`. See the [shared API reference](resend.md#api) for password recovery and email changes.
2. Log in with `POST /login`; the response sets `accessToken` and `refreshToken` cookies.
3. Call protected endpoints with those cookies. The access token expires after one hour.
4. When needed, call `POST /refresh`; the refresh cookie is rotated and new cookies are set.
5. Call `POST /logout` to revoke sessions and clear cookies.

## Endpoints

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| POST | `/register` | Public | Create a customer account |
| POST | `/login` | Public | Authenticate and set cookies |
| POST | `/refresh` | Refresh cookie | Rotate refresh token and issue access token |
| GET | `/me` | Authenticated | Return current safe user profile |
| POST | `/logout` | Authenticated | Revoke active sessions and clear cookies |

### Register

`POST /api/v1/auth/register`

```json
{
  "code": "012345",
  "policy": { "version": "1.0", "language": "en", "accepted": true, "adult": true, "privacyAcknowledged": true },
  "name": "Jamie Example",
  "email": "jamie@example.com",
  "password": "correct-horse-123",
  "confirmPassword": "correct-horse-123"
}
```

Passwords must be at least six characters and at most 72 UTF-8 bytes. Registration returns a safe user object and does not log the user in.

### Login

`POST /api/v1/auth/login`

```json
{
  "email": "jamie@example.com",
  "password": "correct-horse-123"
}
```

The access and refresh tokens are HTTP-only cookies. The JSON response contains the user, not either token. Clients should use credentials-enabled requests and should not attempt to read the HTTP-only cookies from frontend JavaScript.

## Security notes

- Access tokens are signed with HS256 and checked against the current database user and `sessionVersion`.
- Each login invalidates earlier sessions for that user. Credential or role changes also invalidate existing sessions.
- Refresh tokens are stored hashed, are one-use, and rotate on refresh.
- Auth failures return safe errors; password hashes and token values are not returned.
- Configure `JWT_SECRET` privately and use HTTPS in deployed environments.
