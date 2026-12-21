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

export interface EcommerceVerticalDefinition {
  id: string;
  label: string;
  keywords: string[];
}

/**
 * All 16 qualified DTC / E-commerce verticals supported for 6–12 month store
 * discovery and support-gap qualification.
 */
export const ECOMMERCE_VERTICALS: EcommerceVerticalDefinition[] = [
  { id: 'skincare', label: 'Skincare', keywords: ['skincare', 'serum', 'cleanser', 'moisturizer', 'cosmetics', 'dermatology'] },
  { id: 'fashion', label: 'Fashion', keywords: ['fashion', 'boutique', 'couture', 'wardrobe', 'style'] },
  { id: 'apparel', label: 'Apparel', keywords: ['apparel', 'clothing', 'streetwear', 'knitwear', 'denim', 'garments'] },
  { id: 'lifestyle', label: 'Lifestyle', keywords: ['lifestyle', 'homeware', 'home decor', 'everyday carry', 'living'] },
  { id: 'athleisure', label: 'Athleisure', keywords: ['athleisure', 'activewear', 'leggings', 'sportswear', 'gymwear', 'yoga'] },
  { id: 'footwear', label: 'Footwear', keywords: ['footwear', 'sneakers', 'shoes', 'boots', 'sandals', 'loafers'] },
  { id: 'jewelry', label: 'Jewelry', keywords: ['jewelry', 'jewellery', 'necklace', 'earrings', 'rings', 'bracelets'] },
  { id: 'eyewear', label: 'Eyewear', keywords: ['eyewear', 'sunglasses', 'glasses', 'optical', 'frames'] },
  { id: 'bags_luggage', label: 'Bags & Luggage', keywords: ['bags', 'luggage', 'handbag', 'backpack', 'suitcase', 'travel gear', 'leather goods'] },
  { id: 'haircare', label: 'Haircare', keywords: ['haircare', 'shampoo', 'conditioner', 'scalp', 'curls', 'hair oil'] },
  { id: 'fragrance', label: 'Fragrance', keywords: ['fragrance', 'perfume', 'parfum', 'cologne', 'scent', 'aroma'] },
  { id: 'baby_maternity', label: 'Baby & Maternity', keywords: ['baby', 'maternity', 'nursery', 'newborn', 'toddler', 'stroller'] },
  { id: 'pet_supplies', label: 'Pet Supplies', keywords: ['pet supplies', 'pet', 'dog', 'cat', 'collar', 'leash', 'pet care'] },
  { id: 'wellness', label: 'Wellness', keywords: ['wellness', 'supplements', 'vitamins', 'adaptogens', 'self-care', 'nutrition'] },
  { id: 'coffee_tea', label: 'Coffee & Tea', keywords: ['coffee', 'roastery', 'espresso', 'matcha', 'tea', 'specialty coffee'] },
  { id: 'consumer_tech', label: 'Consumer Tech', keywords: ['consumer tech', 'gadgets', 'earbuds', 'chargers', 'smart home', 'tech accessories'] },
];

export const RESEARCH_PROMPT_PRESETS = [
  {
    label: 'Beauty, Skincare & Fragrance',
    prompt:
      'Find 6 to 12 month old e-commerce stores in skincare, haircare, fragrance, and wellness that handle daily order, shade/scent, and refund inquiries manually without 24/7 support coverage.',
    offerContext:
      'Dedicated E-commerce Customer Support & AI Automation specialist managing tickets, live chat, order tracking, and refunds.',
  },
  {
    label: 'Fashion, Apparel & Accessories',
    prompt:
      'Find 6 to 12 month old online stores in fashion, apparel, athleisure, footwear, jewelry, eyewear, and bags/luggage with high sizing/exchange questions and no AI customer support bot.',
    offerContext:
      'AI Support & Store CX Automation resolving sizing, order tracking, and return/exchange tickets 24/7.',
  },
  {
    label: 'Lifestyle, Baby, Pets, Coffee & Tech',
    prompt:
      'Find 6 to 12 month old DTC stores in lifestyle, baby/maternity, pet supplies, coffee/tea, and consumer tech lacking live chat or automated order-tracking support.',
    offerContext:
      'Verified E-commerce Support & Workflow Automation partner reducing ticket response times and freeing founders from inbox overload.',
  },
];

export function getMarketByCode(code: string): MarketDefinition {
  return (
    SUPPORTED_MARKETS.find((m) => m.code.toUpperCase() === code.toUpperCase()) ||
    SUPPORTED_MARKETS[0]
  );
}
