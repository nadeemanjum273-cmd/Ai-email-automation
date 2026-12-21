import { LeadData } from '@/lib/ai-personalizer';

export const MIN_HUMANIZED_DELAY_SECONDS = 45;
export const MAX_HUMANIZED_DELAY_SECONDS = 90;

/**
 * Deterministic 45–90s humanized anti-spam interval generator enforced by server code.
 */
export function computeHumanizedDelaySeconds(): number {
  return (
    Math.floor(
      Math.random() * (MAX_HUMANIZED_DELAY_SECONDS - MIN_HUMANIZED_DELAY_SECONDS + 1)
    ) + MIN_HUMANIZED_DELAY_SECONDS
  );
}

/**
 * Deterministic escalation triggers: if present in prospect notes, email/domain,
 * or AI-drafted copy, server code blocks automated outbound send and flags for human review.
 */
export const ESCALATION_KEYWORDS: readonly string[] = [
  'lawsuit',
  'legal action',
  'cease and desist',
  'attorney',
  'solicitor',
  'subpoena',
  'gdpr complaint',
  'data protection authority',
  'ico complaint',
  'chargeback',
  'fraud',
  'police',
  'harassment',
  'ftc complaint',
  'class action',
  'breach of contract',
  'arbitration',
  'ombudsman',
  'do not contact',
  'do-not-contact',
  'remove me',
  'stop emailing',
  'blacklisted',
];

/**
 * Deterministic policy patterns that must never appear in outbound drafts
 * (unreplaced template placeholders, deceptive reply prefixes, or unsafe claims).
 */
const BLOCKED_DRAFT_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  {
    pattern: /\{\{\s*[^}]+\s*\}\}/,
    reason: 'Draft contains unreplaced template placeholder ({{...}}).',
  },
  {
    pattern: /\[\s*(your name|insert|company name|placeholder|client name)\s*\]/i,
    reason: 'Draft contains unreplaced bracket placeholder.',
  },
  {
    pattern: /^(re:|fwd:)\s*(your order|invoice|payment|urgent legal)/i,
    reason: 'Subject uses deceptive transactional reply/forward prefix.',
  },
  {
    pattern: /\b(100%\s+guaranteed\s+(revenue|sales|roi)|get\s+rich\s+quick)\b/i,
    reason: 'Draft contains prohibited guaranteed-revenue spam claim.',
  },
];

export type PolicyDecisionStatus =
  | 'approved'
  | 'blocked_unapproved'
  | 'escalated'
  | 'blocked_policy';

export interface PolicyEvaluationResult {
  allowed: boolean;
  status: PolicyDecisionStatus;
  reason?: string;
  matchedKeywords?: string[];
}

export interface EvaluateOutboundPolicyInput {
  lead: LeadData;
  subject: string;
  body: string;
  requireHumanApproval?: boolean;
  humanApproved?: boolean;
}

/**
 * Deterministic server-side policy & escalation guardrail check executed before every send.
 * AI never overrides this decision.
 */
export function evaluateOutboundPolicyGuardrails(
  input: EvaluateOutboundPolicyInput
): PolicyEvaluationResult {
  const {
    lead,
    subject,
    body,
    requireHumanApproval = false,
    humanApproved = true,
  } = input;

  // 1. Enforce human approval gate when required
  if (requireHumanApproval && !humanApproved) {
    return {
      allowed: false,
      status: 'blocked_unapproved',
      reason: 'Awaiting explicit human approval before outbound send.',
    };
  }

  // 2. Basic recipient & draft sanity checks
  const email = (lead.email || '').trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    return {
      allowed: false,
      status: 'blocked_policy',
      reason: 'Invalid recipient email format.',
    };
  }

  if (!subject?.trim() || !body?.trim() || body.trim().length < 20) {
    return {
      allowed: false,
      status: 'blocked_policy',
      reason: 'Draft subject or body is empty or too short.',
    };
  }

  // 3. Escalation keyword scan across lead metadata and generated draft
  const combinedHaystack = [
    email,
    lead.name || '',
    lead.company || '',
    lead.niche || '',
    lead.notes || '',
    subject,
    body,
  ]
    .join(' \n ')
    .toLowerCase();

  const matchedEscalations = ESCALATION_KEYWORDS.filter((kw) =>
    combinedHaystack.includes(kw.toLowerCase())
  );

  if (matchedEscalations.length > 0) {
    return {
      allowed: false,
      status: 'escalated',
      matchedKeywords: matchedEscalations,
      reason: `Escalation keyword(s) detected (${matchedEscalations.join(', ')}). Routed to human review.`,
    };
  }

  // 4. Deterministic draft policy patterns (unreplaced tokens, deceptive subjects, unsafe claims)
  for (const rule of BLOCKED_DRAFT_PATTERNS) {
    if (rule.pattern.test(subject) || rule.pattern.test(body)) {
      return {
        allowed: false,
        status: 'blocked_policy',
        reason: rule.reason,
      };
    }
  }

  return {
    allowed: true,
    status: 'approved',
  };
}
