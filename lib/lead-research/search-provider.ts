import { getMarketByCode, MarketDefinition } from '@/lib/lead-research/markets';

export type SearchProviderName = 'serper' | 'tavily';

export interface SearchCandidate {
  url: string;
  domain: string;
  title: string;
  snippet: string;
  city: string;
  countryCode: string;
}

export interface SearchProviderStatus {
  configured: boolean;
  activeProvider: SearchProviderName | null;
  serperReady: boolean;
  tavilyReady: boolean;
}

const BLOCKED_DOMAINS = [
  'amazon.',
  'ebay.',
  'etsy.com',
  'alibaba.com',
  'aliexpress.com',
  'walmart.com',
  'target.com',
  'facebook.com',
  'instagram.com',
  'tiktok.com',
  'linkedin.com',
  'pinterest.',
  'youtube.com',
  'twitter.com',
  'x.com',
  'reddit.com',
  'yelp.',
  'trustpilot.com',
  'tripadvisor.',
  'wikipedia.org',
  'shopify.com',
  'apps.shopify.com',
  'community.shopify.com',
  'woocommerce.com',
  'wordpress.org',
  'wordpress.com',
  'medium.com',
  'clutch.co',
  'g2.com',
  'capterra.com',
  'forbes.com',
  'TechCrunch.com'.toLowerCase(),
  'glassdoor.',
  'indeed.',
];

function cleanEnv(val?: string): string {
  return (val || '').trim().replace(/^["']|["']$/g, '');
}

export function getSearchProviderStatus(): SearchProviderStatus {
  const serperReady = Boolean(cleanEnv(process.env.SERPER_API_KEY));
  const tavilyReady = Boolean(cleanEnv(process.env.TAVILY_API_KEY));
  const preferred = cleanEnv(process.env.SEARCH_PROVIDER).toLowerCase();

  let activeProvider: SearchProviderName | null = null;
  if (preferred === 'serper' && serperReady) {
    activeProvider = 'serper';
  } else if (preferred === 'tavily' && tavilyReady) {
    activeProvider = 'tavily';
  } else if (serperReady) {
    activeProvider = 'serper';
  } else if (tavilyReady) {
    activeProvider = 'tavily';
  }

  return {
    configured: Boolean(activeProvider),
    activeProvider,
    serperReady,
    tavilyReady,
  };
}

export function normalizeDomain(rawUrl: string): { domain: string; origin: string } | null {
  try {
    const parsed = new URL(rawUrl.startsWith('http') ? rawUrl : `https://${rawUrl}`);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    if (!host || !host.includes('.')) return null;

    if (BLOCKED_DOMAINS.some((blocked) => host === blocked || host.includes(blocked))) {
      return null;
    }

    // Reject obvious blog/article aggregators by subdomain
    if (host.startsWith('blog.') || host.startsWith('news.') || host.startsWith('help.')) {
      return null;
    }

    return {
      domain: host,
      origin: `${parsed.protocol}//${parsed.hostname}`,
    };
  } catch {
    return null;
  }
}

const STOP_WORDS = new Set([
  'find',
  'search',
  'daily',
  'month',
  'months',
  'year',
  'old',
  'new',
  'stores',
  'store',
  'online',
  'ecommerce',
  'e-commerce',
  'websites',
  'website',
  'that',
  'need',
  'lack',
  'without',
  'with',
  'have',
  'from',
  'into',
  'their',
  'customer',
  'support',
  'service',
  'automation',
  'chatbot',
  'live',
  'chat',
  'shopify',
  'woocommerce',
  'manual',
  'daily',
  'order',
  'refund',
  'inquiries',
  'handling',
  'handle',
  'growing',
  'active',
  'and',
  'for',
  'the',
]);

export function extractNicheKeywords(prompt: string): string[] {
  const cleaned = prompt
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !STOP_WORDS.has(w) && !/^\d+$/.test(w));

  const unique = Array.from(new Set(cleaned));
  return unique.slice(0, 4);
}

export function buildStoreSearchQueries(
  prompt: string,
  city: string,
  market: MarketDefinition,
  platform: string
): string[] {
  const niches = extractNicheKeywords(prompt);
  const nichePhrase = niches.length > 0 ? niches.slice(0, 2).join(' OR ') : 'shop boutique brand';
  const secondaryNiche = niches.length > 2 ? niches.slice(2, 4).join(' OR ') : 'skincare apparel home';

  const platformNormalized = (platform || 'Shopify').toLowerCase();
  let platformHint = '"Powered by Shopify" OR inurl:/collections/';
  if (platformNormalized.includes('woo')) {
    platformHint = '"woocommerce" OR inurl:/product-category/ "cart"';
  } else if (platformNormalized.includes('web') || platformNormalized.includes('saas')) {
    platformHint = '"pricing" "sign up" software app';
  } else if (platformNormalized === 'any') {
    platformHint = '"add to cart" OR "shop now"';
  }

  const exclusions =
    '-site:amazon.com -site:etsy.com -site:instagram.com -site:facebook.com -site:linkedin.com -site:pinterest.com -site:reddit.com -site:shopify.com';

  return [
    `(${nichePhrase}) "${city}" ${platformHint} ${exclusions}`,
    `(${secondaryNiche}) "${city}" "${market.country}" ("shop" OR "collection" OR "contact") ${exclusions}`,
  ];
}

async function querySerper(
  query: string,
  market: MarketDefinition,
  num: number = 10
): Promise<Array<{ link: string; title: string; snippet: string }>> {
  const apiKey = cleanEnv(process.env.SERPER_API_KEY);
  if (!apiKey) throw new Error('SERPER_API_KEY is missing.');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);

  try {
    const res = await fetch('https://google.serper.dev/search', {
      method: 'POST',
      headers: {
        'X-API-KEY': apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        q: query,
        gl: market.gl,
        hl: market.hl,
        num,
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Serper API error (${res.status}): ${errText.slice(0, 140)}`);
    }

    const data = (await res.json()) as {
      organic?: Array<{ link?: string; title?: string; snippet?: string }>;
    };

    return (data.organic || [])
      .filter((item) => Boolean(item.link))
      .map((item) => ({
        link: String(item.link),
        title: String(item.title || ''),
        snippet: String(item.snippet || ''),
      }));
  } finally {
    clearTimeout(timer);
  }
}

async function queryTavily(
  query: string,
  maxResults: number = 10
): Promise<Array<{ link: string; title: string; snippet: string }>> {
  const apiKey = cleanEnv(process.env.TAVILY_API_KEY);
  if (!apiKey) throw new Error('TAVILY_API_KEY is missing.');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);

  try {
    const res = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        api_key: apiKey,
        query,
        search_depth: 'basic',
        max_results: maxResults,
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Tavily API error (${res.status}): ${errText.slice(0, 140)}`);
    }

    const data = (await res.json()) as {
      results?: Array<{ url?: string; title?: string; content?: string }>;
    };

    return (data.results || [])
      .filter((item) => Boolean(item.url))
      .map((item) => ({
        link: String(item.url),
        title: String(item.title || ''),
        snippet: String(item.content || ''),
      }));
  } finally {
    clearTimeout(timer);
  }
}

export async function searchStoreCandidates(params: {
  prompt: string;
  city: string;
  countryCode: string;
  platform: string;
  desiredCount: number;
  excludeDomains: Set<string>;
}): Promise<{
  candidates: SearchCandidate[];
  queriesUsed: number;
  providerUsed: SearchProviderName;
}> {
  const status = getSearchProviderStatus();
  if (!status.configured || !status.activeProvider) {
    throw new Error(
      'No Search API key configured. Please add SERPER_API_KEY or TAVILY_API_KEY in environment variables.'
    );
  }

  const market = getMarketByCode(params.countryCode);
  const queries = buildStoreSearchQueries(params.prompt, params.city, market, params.platform);
  const seen = new Set<string>(params.excludeDomains);
  const candidates: SearchCandidate[] = [];
  let queriesUsed = 0;

  // Fetch extra candidates because some won't pass domain-age or email/MX checks
  const targetCandidatePool = Math.min(24, Math.max(params.desiredCount * 3, 8));

  for (const q of queries) {
    if (candidates.length >= targetCandidatePool) break;

    let rawResults: Array<{ link: string; title: string; snippet: string }> = [];
    queriesUsed++;

    if (status.activeProvider === 'serper') {
      try {
        rawResults = await querySerper(q, market, 10);
      } catch (err) {
        if (status.tavilyReady) {
          rawResults = await queryTavily(q, 10);
        } else {
          throw err;
        }
      }
    } else {
      try {
        rawResults = await queryTavily(q, 10);
      } catch (err) {
        if (status.serperReady) {
          rawResults = await querySerper(q, market, 10);
        } else {
          throw err;
        }
      }
    }

    for (const item of rawResults) {
      const normalized = normalizeDomain(item.link);
      if (!normalized || seen.has(normalized.domain)) continue;

      seen.add(normalized.domain);
      candidates.push({
        url: normalized.origin,
        domain: normalized.domain,
        title: item.title,
        snippet: item.snippet,
        city: params.city,
        countryCode: market.code,
      });

      if (candidates.length >= targetCandidatePool) break;
    }
  }

  return {
    candidates,
    queriesUsed,
    providerUsed: status.activeProvider,
  };
}
