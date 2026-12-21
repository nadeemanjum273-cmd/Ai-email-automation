import {
  ECOMMERCE_VERTICALS,
  getMarketByCode,
  MarketDefinition,
} from '@/lib/lead-research/markets';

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
  const lowerPrompt = prompt.toLowerCase();

  // First prioritize matches from all 16 supported e-commerce verticals
  const matchedVerticalKeywords: string[] = [];
  for (const vert of ECOMMERCE_VERTICALS) {
    if (
      lowerPrompt.includes(vert.label.toLowerCase()) ||
      vert.keywords.some((kw) => lowerPrompt.includes(kw.toLowerCase()))
    ) {
      matchedVerticalKeywords.push(vert.keywords[0]);
    }
  }

  const cleaned = lowerPrompt
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w) && !/^\d+$/.test(w));

  const combined = Array.from(new Set([...matchedVerticalKeywords, ...cleaned]));
  return combined.slice(0, 6);
}

export function buildStoreSearchQueries(
  prompt: string,
  city: string,
  market: MarketDefinition,
  platform: string,
  variantOffset: number = 0
): string[] {
  const niches = extractNicheKeywords(prompt);
  const v1 = niches[0] || 'skincare';
  const v2 = niches[1] || 'apparel';
  const v3 = niches[2] || 'fashion';
  const v4 = niches[3] || 'lifestyle';
  const v5 = niches[4] || 'wellness';
  const v6 = niches[5] || 'accessories';

  const platformNormalized = (platform || 'Shopify').toLowerCase();
  let platformHint = '"Powered by Shopify" OR inurl:/collections/';
  let altPlatformHint = 'inurl:/products/ "add to cart"';
  if (platformNormalized.includes('woo')) {
    platformHint = '"woocommerce" OR inurl:/product-category/ "cart"';
    altPlatformHint = 'inurl:/product/ "add to cart"';
  } else if (platformNormalized.includes('web') || platformNormalized.includes('saas')) {
    platformHint = '"pricing" "sign up" software app';
    altPlatformHint = '"start free trial" OR "book a demo"';
  } else if (platformNormalized === 'any') {
    platformHint = '"add to cart" OR "shop now"';
    altPlatformHint = '"shipping policy" "returns" "cart"';
  }

  const exclusions =
    '-site:amazon.com -site:etsy.com -site:instagram.com -site:facebook.com -site:linkedin.com -site:pinterest.com -site:reddit.com -site:shopify.com -site:ebay.com -site:yelp.com -site:trustpilot.com';

  const allQueries = [
    `(${v1} OR ${v2}) "${city}" ${platformHint} ${exclusions}`,
    `(${v3} OR ${v4}) "${city}" "${market.country}" ${altPlatformHint} ${exclusions}`,
    `(${v1} OR ${v5}) "${market.country}" ${platformHint} "contact" ${exclusions}`,
    `(${v2} OR ${v6}) "${city}" ("shipping" OR "returns") ("shop" OR "store") ${exclusions}`,
    `(${v3} OR ${v5}) "${market.country}" ${altPlatformHint} "returns" ${exclusions}`,
    `(${v4} OR ${v6}) "${city}" "${market.country}" "add to cart" ${exclusions}`,
  ];

  // Rotate query order across rounds so repeated runs discover fresh stores
  const start = Math.abs(variantOffset) % allQueries.length;
  return [...allQueries.slice(start), ...allQueries.slice(0, start)];
}

async function querySerper(
  query: string,
  market: MarketDefinition,
  num: number = 10,
  page: number = 1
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
        page: Math.max(1, page),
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
  pageOffset?: number;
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
  const pageOffset = Math.max(1, Number(params.pageOffset) || 1);
  const queries = buildStoreSearchQueries(
    params.prompt,
    params.city,
    market,
    params.platform,
    pageOffset - 1
  );
  const seen = new Set<string>(params.excludeDomains);
  const candidates: SearchCandidate[] = [];
  let queriesUsed = 0;

  // Fetch deeper candidate pool across rotated queries & Google pages (page 1..4)
  const targetCandidatePool = Math.min(32, Math.max(params.desiredCount * 4, 14));
  const pagesToSearch = [pageOffset, pageOffset + 1];

  for (const pageNum of pagesToSearch) {
    if (candidates.length >= targetCandidatePool || queriesUsed >= 4) break;

    for (const q of queries.slice(0, 3)) {
      if (candidates.length >= targetCandidatePool || queriesUsed >= 4) break;

      let rawResults: Array<{ link: string; title: string; snippet: string }> = [];
      queriesUsed++;

      if (status.activeProvider === 'serper') {
        try {
          rawResults = await querySerper(q, market, 10, pageNum);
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
            rawResults = await querySerper(q, market, 10, pageNum);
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
  }

  return {
    candidates,
    queriesUsed,
    providerUsed: status.activeProvider,
  };
}
