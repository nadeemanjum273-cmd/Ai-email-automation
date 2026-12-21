import { AutopilotCityTarget } from '@/types/database';

export interface MarketDefinition {
  country: string;
  code: string;
  gl: string;
  hl: string;
  defaultCities: string[];
  contactPaths: string[];
  legalNote: string;
}

export const SUPPORTED_MARKETS: MarketDefinition[] = [
  {
    country: 'USA',
    code: 'US',
    gl: 'us',
    hl: 'en',
    defaultCities: ['Austin', 'New York', 'Los Angeles', 'Miami', 'Chicago'],
    contactPaths: ['/pages/contact', '/pages/contact-us', '/contact', '/contact-us', '/about'],
    legalNote: 'Checks /pages/contact, /contact & footer',
  },
  {
    country: 'UK',
    code: 'GB',
    gl: 'gb',
    hl: 'en',
    defaultCities: ['London', 'Manchester', 'Birmingham', 'Leeds'],
    contactPaths: ['/pages/contact', '/pages/contact-us', '/contact', '/contact-us', '/about-us'],
    legalNote: 'Checks /contact, /pages/contact & UK company footer',
  },
  {
    country: 'UAE',
    code: 'AE',
    gl: 'ae',
    hl: 'en',
    defaultCities: ['Dubai', 'Abu Dhabi', 'Sharjah'],
    contactPaths: ['/pages/contact', '/contact', '/contact-us', '/about'],
    legalNote: 'Checks /contact & WhatsApp/support links',
  },
  {
    country: 'Saudi Arabia',
    code: 'SA',
    gl: 'sa',
    hl: 'en',
    defaultCities: ['Riyadh', 'Jeddah', 'Dammam'],
    contactPaths: ['/pages/contact', '/contact', '/contact-us', '/about'],
    legalNote: 'Checks /contact & store support emails',
  },
  {
    country: 'Germany',
    code: 'DE',
    gl: 'de',
    hl: 'de',
    defaultCities: ['Berlin', 'Munich', 'Hamburg', 'Frankfurt'],
    contactPaths: ['/impressum', '/pages/impressum', '/kontakt', '/pages/contact', '/contact'],
    legalNote: 'Prioritizes /impressum & /kontakt (legally required email)',
  },
  {
    country: 'Canada',
    code: 'CA',
    gl: 'ca',
    hl: 'en',
    defaultCities: ['Toronto', 'Vancouver', 'Montreal', 'Calgary'],
    contactPaths: ['/pages/contact', '/contact', '/contact-us', '/about'],
    legalNote: 'Checks /pages/contact & /contact',
  },
  {
    country: 'France',
    code: 'FR',
    gl: 'fr',
    hl: 'fr',
    defaultCities: ['Paris', 'Lyon', 'Marseille', 'Bordeaux'],
    contactPaths: ['/mentions-legales', '/pages/mentions-legales', '/contact', '/pages/contact'],
    legalNote: 'Prioritizes /mentions-legales & /contact',
  },
  {
    country: 'Italy',
    code: 'IT',
    gl: 'it',
    hl: 'it',
    defaultCities: ['Milan', 'Rome', 'Florence', 'Turin'],
    contactPaths: ['/contatti', '/pages/contatti', '/note-legali', '/contact', '/chi-siamo'],
    legalNote: 'Prioritizes /contatti & /note-legali',
  },
];

export const DEFAULT_AUTOPILOT_CITIES: AutopilotCityTarget[] = [
  { country: 'USA', code: 'US', city: 'Austin', limit: 6 },
  { country: 'UK', code: 'GB', city: 'London', limit: 6 },
  { country: 'UAE', code: 'AE', city: 'Dubai', limit: 5 },
  { country: 'Saudi Arabia', code: 'SA', city: 'Riyadh', limit: 4 },
  { country: 'Germany', code: 'DE', city: 'Berlin', limit: 5 },
  { country: 'Canada', code: 'CA', city: 'Toronto', limit: 4 },
  { country: 'France', code: 'FR', city: 'Paris', limit: 4 },
  { country: 'Italy', code: 'IT', city: 'Milan', limit: 4 },
];

export const RESEARCH_PROMPT_PRESETS = [
  {
    label: 'E-com Customer Support',
    prompt:
      'Find 6 to 12 month old e-commerce stores in skincare, fashion, apparel, and lifestyle that handle daily order/refund inquiries manually without 24/7 customer support coverage.',
    offerContext:
      'Dedicated E-commerce Customer Support & Store Admin specialist managing tickets, live chat, order tracking, and refunds.',
  },
  {
    label: 'AI Chatbot Automation',
    prompt:
      'Find growing online stores and web apps in beauty, electronics, fitness, and home decor that do not have an AI customer support chatbot or automated order-tracking assistant installed.',
    offerContext:
      'AI Support & Workflow Automation service that resolves 70% of repetitive customer questions 24/7 and boosts checkout conversions.',
  },
  {
    label: 'Shopify Store Admin VA',
    prompt:
      'Find active Shopify stores in clothing, accessories, supplements, and pet supplies that need reliable daily store administration, product management, and customer inbox support.',
    offerContext:
      'Verified Shopify Store Admin & Customer Experience partner freeing founders from daily operational and inbox bottlenecks.',
  },
];

export function getMarketByCode(code: string): MarketDefinition {
  return (
    SUPPORTED_MARKETS.find((m) => m.code.toUpperCase() === code.toUpperCase()) ||
    SUPPORTED_MARKETS[0]
  );
}
