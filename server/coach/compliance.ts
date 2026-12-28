import type { ComplianceFlag, DisclosureId, Severity, Utterance } from "../../shared/types.js";

/**
 * Deterministic compliance guardrails.
 *
 * Why not leave this to the model? Because a compliance miss is the one failure an
 * agency can't afford, and a regex never has a bad day, never times out, and runs in
 * microseconds. The model adds nuance on top; it is never the only line of defense.
 *
 * Rules are generic sales-practice red flags for life insurance (misrepresentation,
 * replacement, nondisclosure, pressure). They are illustrative, not legal advice:
 * a real deployment would load each agency's state-specific rule set.
 */
interface Rule {
  id: string;
  severity: Severity;
  title: string;
  detail: string;
  pattern: RegExp;
  /** if any of these match the same utterance, the rule does not fire */
  unless?: RegExp;
}

export const RULES: Rule[] = [
  {
    id: "guarantee_returns",
    severity: "critical",
    title: "Guaranteed-outcome language",
    detail:
      "Don't promise guaranteed returns, growth or approval. Say what is contractually guaranteed (e.g. the death benefit while premiums are paid) and nothing more.",
    pattern:
      /\bguarantee[sd]?\b.{0,40}\b(return|returns|growth|grow|gains?|approv\w*|accepted|money back|profit)\b|\b(return|returns|growth|approval)\b.{0,25}\bguarantee[sd]?\b/i,
  },
  {
    id: "investment_misrep",
    severity: "critical",
    title: "Life insurance described as an investment",
    detail:
      "Describing a policy as an investment, savings account or retirement plan is misrepresentation. Talk about protection first; describe cash value accurately.",
    pattern:
      /\b(it'?s|this is|basically|like)\b.{0,25}\b(an? )?(investment|savings account|retirement (plan|account)|401k|stock)\b/i,
    unless: /\b(not|isn'?t|never)\b.{0,15}\b(an? )?(investment|savings account)\b/i,
  },
  {
    id: "nondisclosure",
    severity: "critical",
    title: "Coaching nondisclosure",
    detail:
      "Never tell a client to leave out health, tobacco or medication history. Misstatements can void the policy at claim time.",
    pattern:
      /\b(don'?t|do not|no need to|you don'?t have to|wouldn'?t)\b.{0,20}\b(mention|tell (them|the carrier|underwriting)|disclose|bring up|list)\b/i,
  },
  {
    id: "replacement",
    severity: "warn",
    title: "Replacement risk",
    detail:
      "Recommending they drop existing coverage triggers replacement rules. Never cancel before the new policy is in force, and complete the replacement notice.",
    pattern: /\b(cancel|drop|get rid of|ditch|surrender)\b.{0,30}\b(policy|coverage|plan|insurance)\b/i,
    unless: /\b(don'?t|do not|never|wouldn'?t|not)\b.{0,12}\b(cancel|drop)\b/i,
  },
  {
    id: "pressure",
    severity: "warn",
    title: "High-pressure tactic",
    detail:
      "Artificial urgency ('today only', 'price goes up tomorrow') is a common complaint driver. Use real reasons: age-based pricing, health changes, family need.",
    pattern:
      /\b(today only|only today|offer (ends|expires)|price (goes|will go) up (tomorrow|tonight)|last chance|have to decide (now|today)|right now or)\b/i,
  },
  {
    id: "superlative",
    severity: "warn",
    title: "Unsubstantiated superlative",
    detail:
      "'Cheapest' or 'best rate anywhere' is a claim you can't back up. Say you compare multiple carriers to find a strong fit.",
    pattern:
      /\b(cheapest|lowest price|best (price|rate|deal)) (anywhere|out there|in the (country|market)|you'?ll (ever )?find)\b|\bnobody (beats|can beat)\b/i,
  },
  {
    id: "free_claim",
    severity: "info",
    title: "'Free' claim",
    detail: "Avoid calling coverage or riders 'free'. Riders are priced into the premium.",
    pattern: /\bfree\b.{0,20}\b(coverage|insurance|policy|rider|benefit)\b/i,
    unless: /\bfree (quote|review|consultation)\b/i,
  },
];

const DISCLOSURE_PATTERNS: Record<DisclosureId, RegExp> = {
  agent_identity: /\b(?:[Tt]his is|[Mm]y name is|I'?m|I am) [A-Z][a-z]+/,
  licensed: /\blicensed\b/i,
  recorded: /\b(recorded|recording)\b/i,
  purpose: /\b(life insurance|coverage|quote|request(ed)? (info|information)|calling (about|regarding|because))\b/i,
};

export const DISCLOSURE_LABELS: Record<DisclosureId, string> = {
  agent_identity: "Name yourself",
  licensed: "State you're a licensed agent",
  recorded: "Recorded-line notice",
  purpose: "State why you're calling",
};

export function scanUtterance(u: Utterance): ComplianceFlag[] {
  if (u.speaker !== "rep") return [];
  const flags: ComplianceFlag[] = [];
  for (const rule of RULES) {
    const m = u.text.match(rule.pattern);
    if (!m) continue;
    if (rule.unless?.test(u.text)) continue;
    flags.push({
      id: `${u.id}:${rule.id}`,
      ruleId: rule.id,
      severity: rule.severity,
      title: rule.title,
      detail: rule.detail,
      quote: m[0],
      utteranceId: u.id,
      source: "guardrail",
    });
  }
  return flags;
}

/** Opening disclosures, checked against the rep's first few lines only. */
export function disclosureStatus(transcript: Utterance[]): Record<DisclosureId, boolean> {
  const opening = transcript
    .filter((u) => u.speaker === "rep")
    .slice(0, 4)
    .map((u) => u.text)
    .join(" ");
  return Object.fromEntries(
    Object.entries(DISCLOSURE_PATTERNS).map(([id, re]) => [id, re.test(opening)]),
  ) as Record<DisclosureId, boolean>;
}
