# Send Shoppea verification codes with Gmail

The registration, password recovery and email change flows share the same provider and localized templates. The sender is **Shoppea <shoppeahub97@gmail.com>**. Only the mailbox owner authorizes Google. Shoppers can receive codes at other email providers. No customer Google login, custom domain, SMTP password, database migration or frontend secret is needed.

## 1. Create the Google Cloud project

1. Sign in to [Google Cloud Console](https://console.cloud.google.com/) as shoppeahub97@gmail.com.
2. Open the project selector, choose **New project**, enter **Shoppea Mail**, and create it. Select that project in the top bar.
3. Open the [Gmail API library page](https://console.cloud.google.com/apis/library/gmail.googleapis.com) in this project and click **Enable**. If it says **Manage**, the API is already enabled.

## 2. Configure Google Auth Platform

1. Open [Google Auth Platform](https://console.cloud.google.com/auth/overview). Select **Get started** for a new configuration. Under **Branding**, use **Shoppea Mail** as the app name and shoppeahub97@gmail.com for support and developer contact. Review the Google terms before finishing.
2. Choose **External** for a regular Gmail account. For initial testing leave the status at **Testing**. Under [Audience](https://console.cloud.google.com/auth/audience) select **Add users** under **Test users**. Add shoppeahub97@gmail.com and save. This list controls authorization of the sender. Leave customer addresses out of it.
3. Under [Data Access](https://console.cloud.google.com/auth/scopes) select **Add or remove scopes**. Add the three scopes below and save. Google may display the identity scopes as preselected. The command uses them to check the verified email. The Gmail permission only authorizes sending.

```text
openid
https://www.googleapis.com/auth/userinfo.email
https://www.googleapis.com/auth/gmail.send
```

## 3. Create a local authorization client

1. Open [Clients](https://console.cloud.google.com/auth/clients) and select **Create client**.
2. Choose **Desktop app**. The helper runs on your own computer and listens briefly on a random loopback port. You do not need a Render or Vercel callback URL.
3. Name it **Shoppea Mail Setup** and click **Create**. Save the client ID and secret immediately. If you download JSON, keep it outside the repository. The fields are under `installed.client_id` and `installed.client_secret`.
4. Edit the existing lines in the private `shoppea-server/.env` and save the file. Replace the two placeholders. Leave the refresh token blank for the first run. Keep the existing RESEND settings.

```dotenv
EMAIL_PROVIDER=resend
GMAIL_USER=shoppeahub97@gmail.com
GMAIL_CLIENT_ID=your-client-id.apps.googleusercontent.com
GMAIL_CLIENT_SECRET=your-client-secret
GMAIL_REFRESH_TOKEN=
```

## 4. Authorize on your computer

From the shoppea-server directory run the following command. For a fresh checkout first run `npm ci`.

```sh
npm run gmail:authorize
```

Open the printed Google URL on the same computer within five minutes. Choose shoppeahub97@gmail.com and review the requested identity and sending permissions. Approve only your own project. The browser returns to 127.0.0.1. Wait for the success message before closing the terminal. Avoid editing .env during this step.

The helper verifies the mailbox and writes GMAIL_REFRESH_TOKEN and EMAIL_PROVIDER=gmail to the private file. Restart the backend with `npm run dev`. The runtime refreshes short-lived access tokens automatically. Keep the URL, client secret and tokens private. Never paste these into chat, Git or frontend settings.

## 5. Check delivery

Use **Send code** on the registration form with another inbox you control that has no Shoppea account. Check the sender, subject and six-digit code. Use the code within five minutes. Check the Gmail Sent folder and recipient spam folder if needed. For recovery use a registered test mailbox. For a profile change use another unused address and the account's current password. Changing an email or resetting a password signs out existing sessions.

## 6. Prepare Render

Google's [External Testing rules](https://support.google.com/cloud/answer/15549945?hl=en) expire this grant after seven days. For ongoing use, review the publishing and verification requirements under **Audience** and **Verification Center**. Gmail sending is a [sensitive scope](https://developers.google.com/workspace/gmail/api/auth/scopes). Complete any requirements Google shows, move to **In production** when appropriate, and run the authorization command again to obtain a fresh grant. Check [Gmail sending limits](https://support.google.com/mail/answer/22839?hl=en) before scaling.

In Render open the backend service and select **Environment**. Copy the five EMAIL_PROVIDER and GMAIL values from the authorized local file, without surrounding quotes. Save and redeploy with the updated server code. Test delivery again. Keep the helper on your computer. For a revoked or expired grant repeat step 4 and replace the token in Render too.

To return to [Resend](resend.md), set EMAIL_PROVIDER=resend with valid RESEND_API_KEY and RESEND_FROM values, then restart or redeploy. The server never silently switches providers after a send failure.

## Troubleshooting

- **Access blocked** — check the selected Cloud project, test user and signed-in mailbox.
- **Redirect URI mismatch** — confirm the credential type is Desktop app. Create a separate desktop client if necessary.
- **Authorization expired** — restart the command and use its new URL on the same machine.
- **Gmail delivery failed 403** — check API enablement, sending permission and account limits.
- **Email unavailable** — check all five backend settings, restart, and review server logs. Recovery always uses a generic response to avoid revealing account membership.

Google references include [creating credentials](https://developers.google.com/workspace/guides/create-credentials), [desktop OAuth](https://developers.google.com/identity/protocols/oauth2/native-app) and [Gmail sending](https://developers.google.com/workspace/gmail/api/guides/sending).
