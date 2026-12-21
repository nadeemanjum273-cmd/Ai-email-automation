import dns from 'dns/promises';
import { GoogleGenAI } from '@google/genai';
import { getMarketByCode } from '@/lib/lead-research/markets';

export interface ScrapedStoreDetails {
  email: string;
  emailSource: string;
  mxValid: boolean;
  storeName: string;
  detectedPlatform: string;
  niche: string;
  aiSignal: string;
  homepageHtmlSample: string;
}

const JUNK_EMAIL_PREFIXES = [
  'noreply@',
  'no-reply@',
  'donotreply@',
  'do-not-reply@',
  'mailer-daemon@',
  'postmaster@',
  'abuse@',
  'privacy@',
  'dmca@',
  'legal@',
  'jobs@',
  'careers@',
  'press@',
];

const JUNK_EMAIL_DOMAINS = [
  'sentry.io',
  'sentry.wixpress.com',
  'wixpress.com',
  'wix.com',
  'shopify.com',
  'myshopify.com',
  'klaviyo.com',
  'cloudflare.com',
  'example.com',
  'domain.com',
  'yourdomain.com',
  'email.com',
  'yoursite.com',
  'schema.org',
  'w3.org',
  'googleapis.com',
  'gstatic.com',
];

const PREFERRED_ROLE_PREFIXES = [
  'support@',
  'hello@',
  'info@',
  'contact@',
  'kontakt@',
  'bonjour@',
  'ciao@',
  'care@',
  'help@',
  'customercare@',
  'customerservice@',
  'service@',
  'shop@',
  'store@',
  'team@',
  'sales@',
];

function decodeBasicEntities(html: string): string {
  return html
    .replace(/&#64;/g, '@')
    .replace(/&#46;/g, '.')
    .replace(/&commat;/gi, '@')
    .replace(/\[at\]|\(at\)/gi, '@')
    .replace(/\[dot\]|\(dot\)/gi, '.');
}

function extractCleanEmails(rawHtml: string, storeDomain: string): string[] {
  const decoded = decodeBasicEntities(rawHtml);
  const candidates = new Set<string>();

  // 1. Extract mailto: links first (highest fidelity)
  const mailtoRegex = /mailto:([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,12})/gi;
  let m: RegExpExecArray | null;
  while ((m = mailtoRegex.exec(decoded)) !== null) {
    candidates.add(m[1].toLowerCase().trim());
  }

  // 2. Extract plaintext emails
  const emailRegex = /\b([a-zA-Z0-9._%+-]{2,45}@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,12})\b/g;
  while ((m = emailRegex.exec(decoded)) !== null) {
    candidates.add(m[1].toLowerCase().trim());
  }

  const valid = Array.from(candidates).filter((email) => {
    const [local, domain] = email.split('@');
    if (!local || !domain) return false;
    if (local.length < 2 || domain.length < 4) return false;

    // Filter out image/script asset filenames like banner@2x.png or icon@3x.webp
    if (/\.(png|jpg|jpeg|gif|webp|svg|avif|css|js|woff|woff2|ttf|eot|mp4|pdf)$/i.test(email)) {
      return false;
    }
    if (/^\d+x$/.test(domain.split('.')[0])) return false;

    if (JUNK_EMAIL_PREFIXES.some((p) => email.startsWith(p))) return false;
    if (JUNK_EMAIL_DOMAINS.some((d) => domain === d || domain.endsWith(`.${d}`))) return false;

    return true;
  });

  // Sort: prioritize store's own domain + preferred support/contact prefixes
  valid.sort((a, b) => {
    const score = (e: string) => {
      let s = 0;
      const eDomain = e.split('@')[1] || '';
      if (eDomain === storeDomain || storeDomain.endsWith(`.${eDomain}`)) s += 20;
      const prefIdx = PREFERRED_ROLE_PREFIXES.findIndex((p) => e.startsWith(p));
      if (prefIdx !== -1) s += 15 - Math.min(prefIdx, 10);
      return s;
    };
    return score(b) - score(a);
  });

  return valid;
}

export async function verifyEmailDomainMx(email: string): Promise<boolean> {
  const domain = email.split('@')[1]?.trim().toLowerCase();
  if (!domain) return false;

  try {
    const mxRecords = await Promise.race([
      dns.resolveMx(domain),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('MX timeout')), 3000)),
    ]);
    return Array.isArray(mxRecords) && mxRecords.length > 0 && Boolean(mxRecords[0]?.exchange);
  } catch {
    return false;
  }
}

async function fetchPageHtml(url: string, timeoutMs: number = 4500): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml',
      },
      redirect: 'follow',
      signal: controller.signal,
    });

    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') || '';
    if (contentType && !contentType.includes('text/html') && !contentType.includes('xhtml')) {
      return null;
    }

    const text = await res.text();
    return text.slice(0, 180000); // Cap memory footprint
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function detectPlatformAndSignals(html: string): {
  platform: string;
  aiSignal: string;
} {
  const lower = html.toLowerCase();

  let platform = 'Custom Store';
  if (lower.includes('cdn.shopify.com') || lower.includes('shopify.theme')) {
    platform = 'Shopify';
  } else if (lower.includes('woocommerce') || lower.includes('wp-content/plugins/woocommerce')) {
    platform = 'WooCommerce';
  } else if (lower.includes('__next_data__') || lower.includes('_next/static')) {
    platform = 'Web App';
  } else if (lower.includes('bigcommerce')) {
    platform = 'BigCommerce';
  }

  const chatWidgets = [
    { key: 'gorgias', name: 'Gorgias' },
    { key: 'tidio', name: 'Tidio' },
    { key: 'zendesk', name: 'Zendesk' },
    { key: 'intercom', name: 'Intercom' },
    { key: 'crisp.chat', name: 'Crisp' },
    { key: 'tawk.to', name: 'Tawk.to' },
    { key: 'livechatinc', name: 'LiveChat' },
    { key: 're:amaze', name: 'Re:amaze' },
    { key: 'reamaze', name: 'Re:amaze' },
  ];

  const foundWidget = chatWidgets.find((w) => lower.includes(w.key));
  const hasWhatsApp = lower.includes('wa.me/') || lower.includes('api.whatsapp.com');

  let aiSignal = `${platform} • No live chat or AI support bot detected`;
  if (foundWidget) {
    aiSignal = `${platform} • Uses ${foundWidget.name} widget (potential human/AI support upgrade)`;
  } else if (hasWhatsApp) {
    aiSignal = `${platform} • Manual WhatsApp link only — no automated support bot`;
  }

  return { platform, aiSignal };
}

function cleanBrandTitle(rawTitle: string, domain: string): string {
  const cleaned = rawTitle
    .split(/[|–—•·:]/)[0]
    .replace(/\b(official\s+store|official\s+site|online\s+shop|home|welcome\s+to)\b/gi, '')
    .trim();

  if (cleaned && cleaned.length >= 2 && cleaned.length <= 48) {
    return cleaned;
  }

  const base = domain.split('.')[0] || domain;
  return base.charAt(0).toUpperCase() + base.slice(1);
}

/**
 * Visits homepage + country-specific contact/legal pages (/impressum, /mentions-legales,
 * /contatti, /pages/contact, /contact) to extract a real business email, check MX records,
 * and detect platform + support/automation signals.
 */
export async function scrapeAndVerifyStore(params: {
  originUrl: string;
  domain: string;
  countryCode: string;
  titleHint: string;
  snippetHint: string;
  fallbackNiche: string;
}): Promise<ScrapedStoreDetails | null> {
  const homepageHtml = await fetchPageHtml(params.originUrl, 4500);
  if (!homepageHtml) return null;

  const { platform, aiSignal } = detectPlatformAndSignals(homepageHtml);

  // Extract <title> if search titleHint is sparse
  const htmlTitleMatch = homepageHtml.match(/<title[^>]*>([^<]{2,100})<\/title>/i);
  const storeName = cleanBrandTitle(
    params.titleHint || (htmlTitleMatch ? htmlTitleMatch[1] : ''),
    params.domain
  );

  let foundEmail = '';
  let emailSource = 'homepage';

  const homeEmails = extractCleanEmails(homepageHtml, params.domain);
  if (homeEmails.length > 0) {
    foundEmail = homeEmails[0];
    emailSource = '/';
  }

  // Probe up to 3 country-specific legal/contact pages if homepage had no store-domain email
  const market = getMarketByCode(params.countryCode);
  const hasOwnDomainOnHome = foundEmail && foundEmail.endsWith(`@${params.domain}`);

  if (!hasOwnDomainOnHome) {
    const pathsToTry = market.contactPaths.slice(0, 3);
    for (const subPath of pathsToTry) {
      const pageHtml = await fetchPageHtml(`${params.originUrl}${subPath}`, 3800);
      if (!pageHtml) continue;
      const pageEmails = extractCleanEmails(pageHtml, params.domain);
      if (pageEmails.length > 0) {
        foundEmail = pageEmails[0];
        emailSource = subPath;
        if (foundEmail.endsWith(`@${params.domain}`)) {
          break;
        }
      }
    }
  }

  if (!foundEmail) return null;

  const mxValid = await verifyEmailDomainMx(foundEmail);
  if (!mxValid) return null;

  return {
    email: foundEmail,
    emailSource,
    mxValid,
    storeName,
    detectedPlatform: platform,
    niche: params.fallbackNiche || 'E-commerce Store',
    aiSignal,
    homepageHtmlSample: homepageHtml.slice(0, 12000),
  };
}

/**
 * Optional batch Gemini refinement to generate clean niche labels and concise
 * outreach angles for discovered leads in a single fast API call.
 */
export async function enrichLeadsWithGemini<
  T extends {
    domain: string;
    storeName: string;
    niche: string;
    aiSignal: string;
    snippet?: string;
  }
>(leads: T[], userPrompt: string, offerContext: string): Promise<T[]> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || leads.length === 0) return leads;

  try {
    const ai = new GoogleGenAI({ apiKey });
    const compactInput = leads.map((l, idx) => ({
      idx,
      domain: l.domain,
      storeName: l.storeName,
      signal: l.aiSignal,
      snippet: (l.snippet || '').slice(0, 160),
    }));

    const prompt = `User Research Goal: "${userPrompt}"
Service Offer: "${offerContext || 'Customer Support & AI Automation'}"

Stores found:
${JSON.stringify(compactInput)}

Return ONLY a valid JSON array where each item has:
{"idx": number, "storeName": "Clean Brand Name", "niche": "2-4 word specific niche (e.g. Organic Skincare, Streetwear Apparel)", "aiSignal": "Short 1-line observation useful for cold outreach (max 14 words)"}`;

    const models = ['gemini-3.5-flash-lite', 'gemini-2.5-flash', 'gemini-1.5-flash'];
    for (const model of models) {
      try {
        const res = await ai.models.generateContent({
          model,
          contents: prompt,
          config: { temperature: 0.3 },
        });
        const raw = res.text?.trim() || '';
        const jsonMatch = raw.match(/\[[\s\S]*\]/);
        if (!jsonMatch) continue;

        const parsed = JSON.parse(jsonMatch[0]) as Array<{
          idx: number;
          storeName?: string;
          niche?: string;
          aiSignal?: string;
        }>;

        const updated = [...leads];
        for (const item of parsed) {
          if (typeof item.idx === 'number' && updated[item.idx]) {
            if (item.storeName?.trim()) updated[item.idx].storeName = item.storeName.trim();
            if (item.niche?.trim()) updated[item.idx].niche = item.niche.trim();
            if (item.aiSignal?.trim()) updated[item.idx].aiSignal = item.aiSignal.trim();
          }
        }
        return updated;
      } catch {
        continue;
      }
    }

    return leads;
  } catch {
    return leads;
  }
}
