import crypto from 'crypto';

export interface QStashPublishOptions {
  destinationUrl: string;
  body: Record<string, unknown>;
  delaySeconds?: number;
  retries?: number;
  deduplicationId?: string;
}

export interface QStashPublishResult {
  queued: boolean;
  messageId?: string;
  mode: 'qstash' | 'unconfigured';
  error?: string;
}

function cleanEnv(val?: string): string {
  return (val || '').trim().replace(/^["']|["']$/g, '');
}

export function isQStashConfigured(): boolean {
  return Boolean(cleanEnv(process.env.QSTASH_TOKEN));
}

export function getAppBaseUrl(): string {
  const configured = cleanEnv(process.env.NEXT_PUBLIC_APP_URL);
  if (configured) return configured.replace(/\/$/, '');
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return 'http://localhost:3000';
}

/**
 * Publishes a background HTTP message via Upstash QStash with optional delay (in seconds)
 * and automatic retries. Uses standard HTTPS fetch — zero external SDK required.
 */
export async function publishToQStash(
  options: QStashPublishOptions
): Promise<QStashPublishResult> {
  const token = cleanEnv(process.env.QSTASH_TOKEN);
  if (!token) {
    return {
      queued: false,
      mode: 'unconfigured',
      error: 'QSTASH_TOKEN is not set in environment variables.',
    };
  }

  const qstashBase = (cleanEnv(process.env.QSTASH_URL) || 'https://qstash.upstash.io').replace(
    /\/$/,
    ''
  );
  // Upstash QStash v2 expects destination URL appended unencoded after /v2/publish/
  const publishEndpoint = `${qstashBase}/v2/publish/${options.destinationUrl}`;

  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    'Upstash-Retries': String(options.retries ?? 2),
  };

  if (options.delaySeconds && options.delaySeconds > 0) {
    headers['Upstash-Delay'] = `${Math.floor(options.delaySeconds)}s`;
  }

  if (options.deduplicationId) {
    headers['Upstash-Deduplication-Id'] = options.deduplicationId;
  }

  // Forward CRON_SECRET as backup bearer header if configured
  if (cleanEnv(process.env.CRON_SECRET)) {
    headers['Upstash-Forward-X-Autopilot-Secret'] = cleanEnv(process.env.CRON_SECRET);
  }

  try {
    const res = await fetch(publishEndpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(options.body),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return {
        queued: false,
        mode: 'qstash',
        error: `QStash publish failed (${res.status}): ${errText.slice(0, 160)}`,
      };
    }

    const data = (await res.json()) as { messageId?: string };
    return {
      queued: true,
      messageId: data.messageId,
      mode: 'qstash',
    };
  } catch (err: unknown) {
    return {
      queued: false,
      mode: 'qstash',
      error: err instanceof Error ? err.message : 'QStash network error',
    };
  }
}

function base64UrlDecode(input: string): Buffer {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64');
}

function verifyHs256Jwt(jwtToken: string, signingKey: string, rawBody: string): boolean {
  const parts = jwtToken.split('.');
  if (parts.length !== 3) return false;

  const [headerB64, payloadB64, sigB64] = parts;
  const expectedSig = crypto
    .createHmac('sha256', signingKey)
    .update(`${headerB64}.${payloadB64}`)
    .digest();

  const actualSig = base64UrlDecode(sigB64);
  if (expectedSig.length !== actualSig.length) return false;
  if (!crypto.timingSafeEqual(expectedSig, actualSig)) return false;

  try {
    const payload = JSON.parse(base64UrlDecode(payloadB64).toString('utf8')) as {
      exp?: number;
      body?: string;
    };

    if (payload.exp && Date.now() / 1000 > payload.exp + 30) {
      return false;
    }

    if (payload.body) {
      const bodyHashB64Url = crypto
        .createHash('sha256')
        .update(rawBody, 'utf8')
        .digest('base64')
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');
      const cleanClaim = payload.body.replace(/=+$/, '');
      if (bodyHashB64Url !== cleanClaim) return false;
    }

    return true;
  } catch {
    return false;
  }
}

/**
 * Verifies incoming background requests from either:
 * 1. Upstash QStash (Upstash-Signature JWT verified with QSTASH_CURRENT_SIGNING_KEY / QSTASH_NEXT_SIGNING_KEY)
 * 2. Vercel Cron / Internal Secret (Authorization: Bearer CRON_SECRET or X-Autopilot-Secret)
 */
export function verifyQStashOrCronRequest(req: Request, rawBody: string): boolean {
  const cronSecret = cleanEnv(process.env.CRON_SECRET);
  const authHeader = req.headers.get('authorization');
  const forwardedSecret = req.headers.get('x-autopilot-secret');

  if (cronSecret) {
    if (authHeader === `Bearer ${cronSecret}` || forwardedSecret === cronSecret) {
      return true;
    }
  }

  const signature = req.headers.get('upstash-signature');
  const currentKey = cleanEnv(process.env.QSTASH_CURRENT_SIGNING_KEY);
  const nextKey = cleanEnv(process.env.QSTASH_NEXT_SIGNING_KEY);

  if (signature && (currentKey || nextKey)) {
    if (currentKey && verifyHs256Jwt(signature, currentKey, rawBody)) return true;
    if (nextKey && verifyHs256Jwt(signature, nextKey, rawBody)) return true;
    return false;
  }

  // If neither CRON_SECRET nor QStash signing keys are configured (local dev), only allow localhost
  if (!cronSecret && !currentKey && !nextKey) {
    const host = req.headers.get('host') || '';
    return host.startsWith('localhost') || host.startsWith('127.0.0.1');
  }

  return false;
}
