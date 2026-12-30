import { OAuth2Client } from 'google-auth-library';
import MailComposer from 'nodemailer/lib/mail-composer/index.js';
import { env } from '../../config/env.js';
import { destination } from './verification.validation.js';

export function gmailConfig() {
  const { GMAIL_USER: user, GMAIL_CLIENT_ID: clientId, GMAIL_CLIENT_SECRET: clientSecret,
    GMAIL_REFRESH_TOKEN: refreshToken } = env;
  if (!clientId || !clientSecret || !refreshToken || !destination.shape.email.safeParse(user).success) return;
  return { user, clientId, clientSecret, refreshToken };
}

type Config = NonNullable<ReturnType<typeof gmailConfig>>;
type Content = { subject: string; text: string; html: string };

// The library caches access tokens in memory and coalesces concurrent refresh requests.
let client: OAuth2Client | undefined;
function authorizedClient(config: Config) {
  if (!client) {
    client = new OAuth2Client({
      clientId: config.clientId, clientSecret: config.clientSecret,
      transporterOptions: { timeout: 4000, retry: false },
    });
    client.setCredentials({ refresh_token: config.refreshToken });
  }
  return client;
}

export async function sendGmail(config: Config, to: string, content: Content) {
  const message = await new MailComposer({
    from: { name: 'Shoppea', address: config.user },
    to: destination.shape.email.parse(to),
    ...content,
    disableFileAccess: true,
    disableUrlAccess: true,
  }).compile().build();

  const auth = authorizedClient(config);
  // Only retry a definite authorization rejection, never an ambiguous send failure.
  const signal = AbortSignal.timeout(8000);
  for (let attempt = 0; attempt < 2; attempt++) {
    const { token } = await auth.getAccessToken().catch(() => {
      console.warn('Gmail authorization failed. Check the OAuth client and refresh token.');
      throw new Error('Gmail authorization unavailable');
    });
    if (!token) throw new Error('Missing Gmail access token');
    const response = await fetch(
      'https://gmail.googleapis.com/gmail/v1/users/' + encodeURIComponent(config.user) + '/messages/send',
      {
        method: 'POST', signal, redirect: 'error',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ raw: message.toString('base64url') }),
      },
    );
    if (response.ok) return;
    if (response.status === 401 && attempt === 0) {
      if (auth.credentials.access_token === token) auth.setCredentials({ refresh_token: config.refreshToken });
      continue;
    }
    console.warn('Gmail delivery failed', response.status);
    throw new Error('Gmail delivery failed');
  }
}
