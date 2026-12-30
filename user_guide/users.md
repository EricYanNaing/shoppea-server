# Users module

User endpoints are mounted at `/api/v1/users`. Every route requires the authentication cookies from the auth module.

## Endpoints

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/me` | Any authenticated user | Read own safe profile |
| PATCH | `/me` | Any authenticated user | Update name, email, and/or password |
| GET | `/` | Admin | Paginated user search and role filtering |
| GET | `/:id` | Admin | Read one safe user profile |
| PATCH | `/:id` | Admin | Change a user name and/or role |
| PATCH | `/:id/password` | Admin | Reset another user's password |
| DELETE | `/:id` | Admin | Delete a user without owned stores/resources |

## Self-service profile workflow

`PATCH /api/v1/users/me` accepts a strict JSON object. Name-only updates do not require a password. Email or password changes require `currentPassword`. Email changes require a six-digit `code` sent to the new inbox through [email verification](resend.md). Password changes also require matching `newPassword` and `confirmPassword` fields.

```json
{
  "currentPassword": "correct-horse-123",
  "newPassword": "another-correct-horse-456",
  "confirmPassword": "another-correct-horse-456"
}
```

Changing email or password revokes existing sessions; the user must log in again.

## Admin workflows

Admin list example: `GET /api/v1/users?page=1&limit=10&role=MERCHANT&keyword=jamie`.

Promote or change a role with `PATCH /api/v1/users/:id`:

```json
{
  "role": "MERCHANT"
}
```

The target user's existing sessions are revoked when their role changes. Admins cannot demote themselves or remove the last admin. Password reset is admin-only, cannot be used by an admin to reset their own password, and revokes the target's sessions. Use `/me` for one's own password change.

## Data and access rules

- Responses use an explicit safe user field selection and never include `passwordHash` or session version.
- Customers and merchants cannot list or read other users through these routes.
- Deletion is rejected when foreign-key protected stores or related resources remain.
- User role values are `CUSTOMER`, `MERCHANT`, and `ADMIN`. Registration always creates `CUSTOMER`.
