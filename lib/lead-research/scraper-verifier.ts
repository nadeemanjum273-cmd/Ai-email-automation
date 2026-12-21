import dns from 'dns/promises';
import { GoogleGenAI } from '@google/genai';
import { ECOMMERCE_VERTICALS, getMarketByCode } from '@/lib/lead-research/markets';

export interface ScrapedStoreDetails {
  email: string;
  emailSource: string;
  mxValid: boolean;
  storeName: string;
  detectedPlatform: string;
  niche: string;
  hasSupportGap: boolean;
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

const BLOCKED_REDIRECT_FRAGMENTS = [
  '/password',
  '/suspended',
  'sedoparking.com',
  'hugedomains.com',
  'dan.com',
  'afternic.com',
  'parkingcrew.net',
  'bodis.com',
  'godaddy.com/forsale',
  'cgi-sys/suspendedpage',
];

const BLOCKED_TITLE_PATTERNS = [
  /just a moment/i,
  /attention required/i,
  /access denied/i,
  /403\s*forbidden/i,
  /404\s*not found/i,
  /page not found/i,
  /502\s*bad gateway/i,
  /503\s*service unavailable/i,
  /account suspended/i,
  /domain.*for sale/i,
  /opening soon/i,
  /coming soon/i,
  /store.*unavailable/i,
  /security check/i,
  /bot protection/i,
  /blocked/i,
  /cloudflare/i,
];

const BLOCKED_BODY_PHRASES = [
  'sorry, you have been blocked',
  'you are unable to access',
  'enable javascript and cookies to continue',
  'checking if the site connection is secure',
  'verify you are human',
  'this store is currently unavailable',
  'sorry, this store is currently unavailable',
  'enter using password',
  'this domain is for sale',
  'buy this domain',
  'this domain has expired',
  'account has been suspended',
  'access to this page has been denied',
  'error 1020',
  'error 522',
  'error 520',
  'cf-error-details',
  'ray id:',
];

/**
 * Rejects blocked, WAF/Cloudflare challenge, 403/404 error, parked, password-locked,
 * or suspended websites so broken domains are never added to Google Sheets.
 */
export function isBlockedOrErrorPage(
  html: string,
  finalUrl: string,
  titleText: string = ''
): boolean {
  if (!html || html.trim().length < 900) return true;

  const lowerUrl = (finalUrl || '').toLowerCase();
  if (BLOCKED_REDIRECT_FRAGMENTS.some((frag) => lowerUrl.includes(frag))) {
    return true;
  }

  const lowerTitle = (titleText || '').trim();
  if (lowerTitle && BLOCKED_TITLE_PATTERNS.some((rx) => rx.test(lowerTitle))) {
    return true;
  }

  const bodySample = html.slice(0, 25000).toLowerCase();
  if (BLOCKED_BODY_PHRASES.some((phrase) => bodySample.includes(phrase))) {
    return true;
  }

  return false;
}

async function fetchPageHtml(
  url: string,
  timeoutMs: number = 4500
): Promise<{ html: string; finalUrl: string } | null> {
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

    if (res.status < 200 || res.status >= 300) return null;
    const contentType = res.headers.get('content-type') || '';
    if (contentType && !contentType.includes('text/html') && !contentType.includes('xhtml')) {
      return null;
    }

    const text = (await res.text()).slice(0, 180000);
    const titleMatch = text.match(/<title[^>]*>([^<]{1,120})<\/title>/i);
    const pageTitle = titleMatch ? titleMatch[1] : '';

    if (isBlockedOrErrorPage(text, res.url || url, pageTitle)) {
      return null;
    }

    return {
      html: text,
      finalUrl: res.url || url,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Classifies a store across the 16 target e-commerce verticals based on page HTML,
 * title, and search snippet, falling back cleanly if custom.
 */
export function classifyStoreVertical(
  html: string,
  titleHint: string,
  snippetHint: string,
  fallbackNiche: string
): string {
  const metaSample = `${titleHint} ${snippetHint} ${html.slice(0, 25000)}`.toLowerCase();

  let bestLabel = '';
  let bestScore = 0;

  for (const vertical of ECOMMERCE_VERTICALS) {
    let score = 0;
    for (const kw of vertical.keywords) {
      if (metaSample.includes(kw.toLowerCase())) {
        score += titleHint.toLowerCase().includes(kw.toLowerCase()) ? 3 : 1;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestLabel = vertical.label;
    }
  }

  return bestScore > 0 ? bestLabel : fallbackNiche || 'E-commerce Store';
}

function detectPlatformAndSupportGaps(html: string): {
  platform: string;
  hasSupportGap: boolean;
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
    { key: 'gorgias', name: 'Gorgias', isAiCapable: true },
    { key: 'intercom', name: 'Intercom', isAiCapable: true },
    { key: 'zendesk', name: 'Zendesk', isAiCapable: false },
    { key: 'tidio', name: 'Tidio', isAiCapable: false },
    { key: 'crisp.chat', name: 'Crisp', isAiCapable: false },
    { key: 'tawk.to', name: 'Tawk.to', isAiCapable: false },
    { key: 'livechatinc', name: 'LiveChat', isAiCapable: false },
    { key: 'richpanel', name: 'Richpanel', isAiCapable: true },
    { key: 'freshdesk', name: 'Freshdesk', isAiCapable: false },
    { key: 'reamaze', name: 'Re:amaze', isAiCapable: false },
  ];

  const foundWidget = chatWidgets.find((w) => lower.includes(w.key));
  const hasWhatsApp = lower.includes('wa.me/') || lower.includes('api.whatsapp.com');
  const hasReturnsOrSizingLoad =
    lower.includes('refund') ||
    lower.includes('returns') ||
    lower.includes('size-guide') ||
    lower.includes('size chart') ||
    lower.includes('track your order');
  const hasSelfServeTrackingPortal =
    lower.includes('aftership') || lower.includes('loopreturns') || lower.includes('wonderment');

  const gaps: string[] = [];
  if (!foundWidget && !hasWhatsApp) {
    gaps.push('No live chat or AI support bot');
  } else if (!foundWidget && hasWhatsApp) {
    gaps.push('Manual WhatsApp only (no automated chat)');
  } else if (foundWidget && !foundWidget.isAiCapable) {
    gaps.push(`Basic ${foundWidget.name} widget (manual agent load)`);
  }

  if (hasReturnsOrSizingLoad && !hasSelfServeTrackingPortal) {
    gaps.push('manual order/returns inquiries');
  }

  const hasSupportGap = gaps.length > 0 || !foundWidget;
  const aiSignal =
    gaps.length > 0
      ? `${platform} • ${gaps.join(' + ')}`
      : `${platform} • Active ${foundWidget?.name || 'support'} stack (24/7 CX overflow candidate)`;

  return { platform, hasSupportGap, aiSignal };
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
  const homePage = await fetchPageHtml(params.originUrl, 4500);
  if (!homePage) return null;
  const homepageHtml = homePage.html;

  const { platform, hasSupportGap, aiSignal } = detectPlatformAndSupportGaps(homepageHtml);
  const classifiedVertical = classifyStoreVertical(
    homepageHtml,
    params.titleHint,
    params.snippetHint,
    params.fallbackNiche
  );

  // Extract <title> if search titleHint is sparse
  const htmlTitleMatch = homepageHtml.match(/<title[^>]*>([^<]{2,100})<\/title>/i);
  const rawHtmlTitle = htmlTitleMatch ? htmlTitleMatch[1] : '';
  if (rawHtmlTitle && BLOCKED_TITLE_PATTERNS.some((rx) => rx.test(rawHtmlTitle))) {
    return null;
  }
  const storeName = cleanBrandTitle(params.titleHint || rawHtmlTitle, params.domain);
  if (BLOCKED_TITLE_PATTERNS.some((rx) => rx.test(storeName))) {
    return null;
  }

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
      const subPage = await fetchPageHtml(`${params.originUrl}${subPath}`, 3800);
      if (!subPage) continue;
      const pageEmails = extractCleanEmails(subPage.html, params.domain);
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
    niche: classifiedVertical,
    hasSupportGap,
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
          config: {
            temperature: 0.25,
            responseMimeType: 'application/json',
          },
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
