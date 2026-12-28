// Types shared by the server (coach engine) and the React client.

export type Speaker = "rep" | "prospect";

export interface Utterance {
  id: string;
  speaker: Speaker;
  text: string;
  /** ms since call start */
  at: number;
}

export type ObjectionType =
  | "price"
  | "spouse"
  | "think_about_it"
  | "existing_coverage"
  | "trust"
  | "health"
  | "timing"
  | "not_interested";

export interface Objection {
  type: ObjectionType;
  quote: string;
  confidence: number; // 0..1
}

export type Severity = "info" | "warn" | "critical";

export interface ComplianceFlag {
  id: string;
  ruleId: string;
  severity: Severity;
  title: string;
  detail: string;
  quote: string;
  utteranceId: string;
  source: "guardrail" | "model";
}

export type DisclosureId = "agent_identity" | "licensed" | "recorded" | "purpose";

export interface NeedsProfile {
  firstName?: string;
  age?: number;
  spouse?: boolean;
  kids?: number;
  youngestKidAge?: number;
  annualIncome?: number;
  mortgageBalance?: number;
  otherDebt?: number;
  existingCoverage?: number;
  existingCoverageSource?: "employer" | "individual";
  tobacco?: boolean;
  healthNotes?: string[];
  monthlyBudget?: number;
}

export type CallStage = "opening" | "discovery" | "presentation" | "objections" | "close";

export interface CoverageNeed {
  debt: number;
  income: number;
  incomeYears: number;
  mortgage: number;
  education: number;
  total: number;
  existing: number;
  gap: number;
  /** which inputs were assumed rather than heard on the call */
  assumed: string[];
}

/** Instant, deterministic result: computed on every utterance in well under a millisecond. */
export interface FastPathResult {
  kind: "fast";
  flags: ComplianceFlag[];
  disclosures: Record<DisclosureId, boolean>;
  objection: Objection | null;
  whisper: string | null;
  profile: NeedsProfile;
  coverage: CoverageNeed;
  stage: CallStage;
  missingDiscovery: string[];
  latencyMs: number;
}

/** Slower, model-driven result: nuanced coaching from Claude. */
export interface ModelPathResult {
  kind: "model";
  whisper: string;
  nextQuestion: string | null;
  objection: Objection | null;
  stage: CallStage;
  prospectSentiment: "positive" | "neutral" | "hesitant" | "negative";
  buyingSignals: string[];
  flags: ComplianceFlag[];
  profile: NeedsProfile;
  latencyMs: number;
  model: string;
}

export interface ModelPathError {
  kind: "model_error";
  message: string;
}

export type CoachEvent = FastPathResult | ModelPathResult | ModelPathError;

export interface CallSummary {
  headline: string;
  crmNote: string;
  disposition: "sold" | "follow_up" | "quote_sent" | "not_interested" | "no_contact";
  followUp: { action: string; when: string } | null;
  scores: { label: string; score: number; note: string }[];
  coachingTips: string[];
  generatedBy: string;
}

export interface HealthInfo {
  llm: boolean;
  model: string | null;
  reason?: string;
  /** true when there is no API server (static hosting): the engine runs in the browser */
  local?: boolean;
}
