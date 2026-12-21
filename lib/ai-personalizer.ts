import { GoogleGenAI } from '@google/genai';

export interface LeadData {
  name?: string;
  company?: string;
  niche?: string;
  email?: string;
  notes?: string;
  [key: string]: string | undefined;
}

export interface PersonalizeEmailOptions {
  lead: LeadData;
  subjectTemplate: string;
  bodyTemplate: string;
  useAi?: boolean;
}

export interface PersonalizedEmailResult {
  subject: string;
  body: string;
  isAiGenerated: boolean;
}

/**
 * Replaces common mustache-style placeholders like {{Name}}, {{Company}}, {{Niche}}
 * using provided lead data. Case-insensitive and handles common aliases.
 */
export function replacePlaceholders(template: string, lead: LeadData): string {
  if (!template) return '';

  return template.replace(/\{\{\s*([a-zA-Z0-9_\s]+)\s*\}\}/g, (_, key) => {
    const normalizedKey = key.trim().toLowerCase();

    // Direct key match
    for (const [k, v] of Object.entries(lead)) {
      if (k.toLowerCase() === normalizedKey && v !== undefined && v !== null) {
        return String(v);
      }
    }

    // Common synonyms
    if (normalizedKey === 'name' || normalizedKey === 'fullname' || normalizedKey === 'full name') {
      return lead.name || 'there';
    }
    if (
      normalizedKey === 'company' ||
      normalizedKey === 'business' ||
      normalizedKey === 'organization'
    ) {
      return lead.company || 'your company';
    }
    if (
      normalizedKey === 'niche' ||
      normalizedKey === 'industry' ||
      normalizedKey === 'category'
    ) {
      return lead.niche || 'your industry';
    }
    if (normalizedKey === 'email') {
      return lead.email || '';
    }
    if (normalizedKey === 'notes') {
      return lead.notes || '';
    }

    return '';
  });
}

/**
 * Extracts closing sign-off lines (e.g. "Best regards,\nJunaid Zia") from the template, if present.
 */
function extractSignoffBlock(templateBody: string): string | null {
  const lines = templateBody.trim().split(/\r?\n/);
  const signoffPattern = /^(best\s+regards|warm\s+regards|kind\s+regards|regards|sincerely|thanks|thank\s+you|best|cheers)[,!]?$/i;

  for (let i = Math.max(0, lines.length - 6); i < lines.length; i++) {
    if (signoffPattern.test(lines[i].trim())) {
      const block = lines.slice(i).join('\n').trim();
      return block || null;
    }
  }
  return null;
}

/**
 * Ensures any URLs and closing signature from the original template are preserved
 * even if the AI model omits them during personalization.
 */
function ensureLinksAndSignoff(aiBody: string, originalBody: string): string {
  let result = aiBody.trim();

  // 1. Ensure every URL from the original template appears verbatim
  const urlMatches = originalBody.match(/https?:\/\/[^\s<>"')\]]+/gi) || [];
  const missingUrls = urlMatches.filter((url) => !result.includes(url));

  // 2. Ensure the exact closing sign-off (e.g., "Best regards,\nJunaid Zia") is preserved
  const signoffBlock = extractSignoffBlock(originalBody);
  let hasSignoff = false;
  if (signoffBlock) {
    const signoffLines = signoffBlock
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const tailText = result.split(/\r?\n/).slice(-5).join('\n').toLowerCase();
    // Require all non-empty sign-off lines (including sender name) to be present near the end
    hasSignoff = signoffLines.every((line) => tailText.includes(line.toLowerCase()));
  }

  if (missingUrls.length > 0) {
    const urlsText = missingUrls.join('\n');
    if (signoffBlock && hasSignoff) {
      // Insert missing URLs right before the existing sign-off
      const firstSignoffLine = signoffBlock.split(/\r?\n/)[0].trim();
      const idx = result.toLowerCase().lastIndexOf(firstSignoffLine.toLowerCase());
      if (idx > 0) {
        result = `${result.slice(0, idx).trim()}\n\n${urlsText}\n\n${result.slice(idx).trim()}`;
      } else {
        result = `${result}\n\n${urlsText}`;
      }
    } else {
      result = `${result}\n\n${urlsText}`;
    }
  }

  if (signoffBlock && !hasSignoff) {
    // Remove a trailing partial sign-off line (e.g. "Best regards," without the name) before appending full block
    const lines = result.split(/\r?\n/);
    const lastLine = lines[lines.length - 1]?.trim() || '';
    if (/^(best\s+regards|warm\s+regards|kind\s+regards|regards|sincerely|thanks|best|cheers)[,!]?$/i.test(lastLine)) {
      lines.pop();
      result = lines.join('\n').trim();
    }
    result = `${result}\n\n${signoffBlock}`;
  }

  return result;
}

/**
 * Generates a hyper-personalized cold outreach email tailored to the prospect's
 * business niche and details using Google Gemini.
 *
 * If the API key is not configured or an error occurs during AI generation,
 * it falls back cleanly to the raw template with replaced placeholders.
 */
export async function generatePersonalizedEmail({
  lead,
  subjectTemplate,
  bodyTemplate,
  useAi = true,
}: PersonalizeEmailOptions): Promise<PersonalizedEmailResult> {
  const fallbackSubject = replacePlaceholders(subjectTemplate, lead);
  const fallbackBody = replacePlaceholders(bodyTemplate, lead);

  const apiKey = process.env.GEMINI_API_KEY?.trim();

  // If AI personalization is disabled or no Gemini API key is configured, fallback immediately
  if (!useAi || !apiKey) {
    return {
      subject: fallbackSubject,
      body: fallbackBody,
      isAiGenerated: false,
    };
  }

  try {
    const ai = new GoogleGenAI({ apiKey });

    const prompt = `Prospect Lead Details:
- Contact Name: ${lead.name || 'Business Owner'}
- Company/Business: ${lead.company || 'Your Business'}
- Niche/Industry: ${lead.niche || 'Local Business'}
${lead.notes ? `- Store Support Context: ${lead.notes}` : ''}

Subject Line Template:
"""
${fallbackSubject}
"""

Original User Email Body Template:
"""
${fallbackBody}
"""

Instructions:
1. Return ONLY a valid JSON object with keys: {"subject": string, "body": string}.
2. Personalize the body naturally for this prospect's name, company, niche, and support context while preserving the sender's core offer and tone.
3. MANDATORY: Keep ALL URLs/links from the original body template verbatim.
4. MANDATORY: Keep the sender's name, introduction, and exact closing sign-off/signature at the bottom of "body".
5. Include a low-friction call-to-action question before the sign-off.
6. Never include unreplaced placeholders like {{Name}} or [Your Name], deceptive RE:/FWD: prefixes, or exaggerated revenue guarantees.`;

    const candidateModels = [
      'gemini-3.5-flash-lite',
      'gemini-3.8-flash',
      'gemini-2.5-flash',
      'gemini-1.5-flash',
    ];

    let aiGeneratedSubject: string | undefined;
    let aiGeneratedBody: string | undefined;

    for (const model of candidateModels) {
      try {
        const response = await ai.models.generateContent({
          model,
          contents: prompt,
          config: {
            systemInstruction:
              'You are a strict JSON draft generator for B2B cold outreach. Output ONLY valid JSON {"subject": string, "body": string}. Strictly preserve all URLs/links, sender details, and closing signature in "body". You never make sending or policy decisions.',
            temperature: 0.5,
            responseMimeType: 'application/json',
          },
        });

        const rawText = response.text?.trim();
        if (!rawText) continue;

        let parsedSubject = fallbackSubject;
        let parsedBody = '';

        try {
          const jsonMatch = rawText.match(/\{[\s\S]*\}/);
          const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : rawText) as {
            subject?: string;
            body?: string;
          };
          if (typeof parsed.subject === 'string' && parsed.subject.trim().length > 3) {
            parsedSubject = replacePlaceholders(parsed.subject.trim(), lead);
          }
          if (typeof parsed.body === 'string' && parsed.body.trim().length > 20) {
            parsedBody = parsed.body.trim();
          }
        } catch {
          // Graceful plaintext fallback if a model returns raw text instead of JSON
          if (!rawText.startsWith('{') && rawText.length > 20) {
            parsedBody = rawText;
          }
        }

        if (parsedBody && parsedBody.length > 20) {
          aiGeneratedSubject = parsedSubject;
          aiGeneratedBody = ensureLinksAndSignoff(parsedBody, fallbackBody);
          break;
        }
      } catch {
        // Try next candidate model
        continue;
      }
    }

    if (aiGeneratedBody && aiGeneratedBody.length > 20) {
      return {
        subject: aiGeneratedSubject || fallbackSubject,
        body: aiGeneratedBody,
        isAiGenerated: true,
      };
    }

    return {
      subject: fallbackSubject,
      body: fallbackBody,
      isAiGenerated: false,
    };
  } catch (error) {
    console.warn('Gemini AI personalization failed, falling back to template:', error);
    return {
      subject: fallbackSubject,
      body: fallbackBody,
      isAiGenerated: false,
    };
  }
}

