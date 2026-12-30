// Run on the operator's computer. No OAuth endpoints are exposed by the deployed API.
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { readFile, rename, writeFile, unlink } from 'node:fs/promises';
import { parse } from 'dotenv';
import { CodeChallengeMethod, OAuth2Client } from 'google-auth-library';

const scope = 'https://www.googleapis.com/auth/gmail.send';
const mailbox = 'shoppeahub97@gmail.com';

async function saveCredentials(original: string, token: string) {
  if (!token || /[\r\n"]/.test(token)) throw new Error('Unexpected token format');
  let output = original;
  for (const [key, value] of Object.entries({
    GMAIL_USER: mailbox, GMAIL_REFRESH_TOKEN: token, EMAIL_PROVIDER: 'gmail',
  })) {
    const line = key + '=' + JSON.stringify(value);
    const pattern = new RegExp('^[ \\t]*(?:export[ \\t]+)?' + key + '[ \\t]*=.*$', 'gm');
    output = pattern.test(output) ? output.replace(pattern, () => line) : output + '\n' + line + '\n';
  }
  const parsed = parse(output);
  if (parsed.GMAIL_REFRESH_TOKEN !== token || parsed.EMAIL_PROVIDER !== 'gmail' || parsed.GMAIL_USER !== mailbox) {
    throw new Error('Unable to update .env safely');
  }
  const temp = '.env.gmail-' + randomBytes(12).toString('hex');
  try {
    await writeFile(temp, output, { mode: 0o600, flag: 'wx' });
    if (await readFile('.env', 'utf8') !== original) throw new Error('Concurrent changes');
    await rename(temp, '.env');
  } finally {
    await unlink(temp).catch(() => {});
  }
}

async function authorize() {
  const original = await readFile('.env', 'utf8');
  const { GMAIL_CLIENT_ID: clientId, GMAIL_CLIENT_SECRET: clientSecret } = parse(original);
  if (!clientId?.endsWith('.apps.googleusercontent.com') || !clientSecret) {
    console.error('Set GMAIL_CLIENT_ID and GMAIL_CLIENT_SECRET in shoppea-server/.env first.');
    process.exitCode = 1;
    return;
  }
  const state = randomBytes(32).toString('base64url');
  const client = new OAuth2Client({ clientId, clientSecret });
  const { codeVerifier, codeChallenge } = await client.generateCodeVerifierAsync();
  let origin: string;
  let used = false;
  const server = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    if (!req.url?.startsWith('/?')) {
      res.writeHead(404).end();
      return;
    }
    const url = new URL(req.url, origin);
    if (req.method !== 'GET' || 'http://' + req.headers.host !== origin ||
        url.pathname !== '/' || url.searchParams.get('state') !== state || used) {
      res.writeHead(400).end('Invalid or expired authorization request.');
      return;
    }
    used = true;
    let failure = 'Authorization was cancelled or denied.';
    try {
      const code = url.searchParams.get('code');
      if (!code) throw new Error();
      failure = 'Google did not grant offline Gmail sending access. Check the client, scopes and consent.';
      const { tokens } = await client.getToken({ code, codeVerifier, redirect_uri: origin + '/' });
      if (!tokens.refresh_token || !tokens.id_token || !tokens.scope?.split(' ').includes(scope)) throw new Error();
      const ticket = await client.verifyIdToken({ idToken: tokens.id_token, audience: clientId });
      const identity = ticket.getPayload();
      failure = 'Choose ' + mailbox + ' when signing in to Google.';
      if (!identity?.email_verified || identity.email?.toLowerCase() !== mailbox) throw new Error();
      failure = 'Could not update .env. Check file permissions and avoid editing it during setup.';
      await saveCredentials(original, tokens.refresh_token);
      const success = 'Gmail authorized for ' + mailbox + '. Restart shoppea-server to use Gmail.';
      console.info(success);
      res.end(success + ' You can close this tab.');
    } catch {
      // OAuth errors may contain secrets or authorization codes.
      process.exitCode = 1;
      console.error(failure);
      res.writeHead(400).end(failure + ' Run npm run gmail:authorize to retry.');
    } finally {
      clearTimeout(timer);
      server.close();
    }
  });
  const timer = setTimeout(() => {
    if (used) return;
    used = true;
    console.error('Authorization expired. Run npm run gmail:authorize again.');
    process.exitCode = 1;
    server.close();
  }, 300_000);
  timer.unref();
  server.listen(0, '127.0.0.1', () => {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Missing local address');
    origin = 'http://127.0.0.1:' + address.port;
    const url = client.generateAuthUrl({
      redirect_uri: origin + '/', access_type: 'offline', prompt: 'consent',
      login_hint: mailbox, scope: ['openid', 'email', scope], state,
      code_challenge: codeChallenge, code_challenge_method: CodeChallengeMethod.S256,
    });
    console.info('Open this URL on this computer within five minutes. Sign in as ' + mailbox + '.\n' + url);
  });
}

authorize().catch(() => {
  console.error('Gmail setup failed. Run from shoppea-server with a readable .env file.');
  process.exitCode = 1;
});
