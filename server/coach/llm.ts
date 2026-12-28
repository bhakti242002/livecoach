import Anthropic from "@anthropic-ai/sdk";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import type {
  CallSummary,
  ComplianceFlag,
  FastPathResult,
  ModelPathResult,
  Utterance,
} from "../../shared/types.js";

/**
 * Model path. Claude sees the rolling transcript plus everything the fast path already
 * knows, and returns structured coaching (validated with zod before it touches the UI).
 *
 * Model choice: defaults to Claude Opus 5.6 at low effort. For a tighter latency budget on
 * live calls set COACH_MODEL=claude-haiku-5-5. Summaries are off the hot path, so they use
 * medium effort.
 */
export const COACH_MODEL = process.env.COACH_MODEL ?? "claude-opus-5-6";
const SUPPORTS_FALLBACKS = /^claude-(opus|sonnet|fable)-5/.test(COACH_MODEL);

const client = new Anthropic({ maxRetries: 1, timeout: 20_000 });

function credentialsLikelyPresent(): boolean {
  if (process.env.COACH_OFFLINE === "1") return false;
  return Boolean(
    process.env.ANTHROPIC_API_KEY ||
      process.env.ANTHROPIC_AUTH_TOKEN ||
      process.env.ANTHROPIC_PROFILE ||
      existsSync(join(homedir(), ".config", "anthropic")),
  );
}

let llmEnabled = credentialsLikelyPresent();
let disabledReason: string | undefined = llmEnabled
  ? undefined
  : process.env.COACH_OFFLINE === "1"
    ? "COACH_OFFLINE=1"
    : "no Anthropic credentials found (run `ant auth login` or set ANTHROPIC_API_KEY)";

export function llmStatus() {
  return { llm: llmEnabled, model: llmEnabled ? COACH_MODEL : null, reason: disabledReason };
}

function disableOnAuthError(err: unknown) {
  const name = (err as Error)?.constructor?.name;
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError || name === "CredentialsError") {
    llmEnabled = false;
    disabledReason = `credentials rejected (${name}); running on guardrails + playbook only`;
  }
}

// ---------------------------------------------------------------- schemas

const ObjectionType = z.enum([
  "price", "spouse", "think_about_it", "existing_coverage", "trust", "health", "timing", "not_interested",
]);

const CoachOutput = z.object({
  whisper: z.string().describe("What the rep should say or do next. Max 30 words, imperative, speakable."),
  next_question: z.string().nullable().describe("The single best discovery question to ask next, verbatim, or null."),
  objection: z
    .object({ type: ObjectionType, quote: z.string(), confidence: z.number() })
    .nullable()
    .describe("The objection in the prospect's latest turn, if any."),
  stage: z.enum(["opening", "discovery", "presentation", "objections", "close"]),
  prospect_sentiment: z.enum(["positive", "neutral", "hesitant", "negative"]),
  buying_signals: z.array(z.string()).describe("Short phrases, max 3."),
  compliance_risks: z
    .array(
      z.object({
        utterance_id: z.string(),
        severity: z.enum(["info", "warn", "critical"]),
        title: z.string(),
        detail: z.string(),
        quote: z.string(),
      }),
    )
    .describe("Only risks in REP lines that the guardrail flags missed. Empty if none."),
  profile_updates: z
    .object({
      firstName: z.string().nullable(),
      age: z.number().nullable(),
      spouse: z.boolean().nullable(),
      kids: z.number().nullable(),
      youngestKidAge: z.number().nullable(),
      annualIncome: z.number().nullable(),
      mortgageBalance: z.number().nullable(),
      otherDebt: z.number().nullable(),
      existingCoverage: z.number().nullable(),
      tobacco: z.boolean().nullable(),
      monthlyBudget: z.number().nullable(),
    })
    .describe("Facts the prospect stated. null for anything not stated."),
});

const SummaryOutput = z.object({
  headline: z.string(),
  crm_note: z.string().describe("3-6 sentence note a manager can read in 15 seconds."),
  disposition: z.enum(["sold", "follow_up", "quote_sent", "not_interested", "no_contact"]),
  follow_up: z.object({ action: z.string(), when: z.string() }).nullable(),
  scores: z
    .array(z.object({ label: z.string(), score: z.number(), note: z.string() }))
    .describe("Exactly these labels, score 1-5: Opening & disclosures, Discovery, Objection handling, Compliance, Close attempt"),
  coaching_tips: z.array(z.string()).describe("2-3 specific, behavior-level tips quoting the call."),
});

// ---------------------------------------------------------------- prompts
// Kept byte-stable so the system prompt caches across every turn of every call.

const COACH_SYSTEM = `You are a real-time sales coach whispering to a licensed life insurance agent during a live phone call with a prospect who requested a quote online.

Your output appears on the agent's screen while they are talking. They glance at it for two seconds, so:
- "whisper" is one speakable instruction, at most 30 words. Lead with the action. No preamble.
- Coach consultative selling: discovery before presenting, solve the stated objection, never pressure.
- Compliance outranks the sale. If the agent just said something risky (guaranteed returns, calling insurance an investment, telling the client to omit health history, recommending they cancel existing coverage, false urgency, unprovable "cheapest" claims), the whisper must tell them to correct it.
- Never invent facts about the prospect. Never quote specific premiums or promise approval.

You also receive what the deterministic guardrails already found. Do not repeat those flags; only add compliance risks they missed.`;

const SUMMARY_SYSTEM = `You write post-call notes and scorecards for life insurance sales managers. Be specific and quote the call. Scores are 1-5 where 3 is acceptable and 5 is exemplary. Be honest: a compliance slip caps the Compliance score at 2.`;

function renderTranscript(transcript: Utterance[]): string {
  return transcript.map((u) => `[${u.id}] ${u.speaker.toUpperCase()}: ${u.text}`).join("\n");
}

function fallbackParams(): Record<string, unknown> {
  // Server-side refusal fallback: if a safety classifier declines, the API re-runs on a recommended model.
  return SUPPORTS_FALLBACKS ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" } : {};
}

/** Structured outputs require every object to declare additionalProperties: false. */
function closeObjects(node: unknown): void {
  if (Array.isArray(node)) return node.forEach(closeObjects);
  if (!node || typeof node !== "object") return;
  const obj = node as Record<string, unknown>;
  if (obj.type === "object") obj.additionalProperties = false;
  Object.values(obj).forEach(closeObjects);
}

async function structuredCall<T>(opts: {
  system: string;
  user: string;
  schema: z.ZodType<T>;
  effort: "low" | "medium";
  maxTokens: number;
  signal?: AbortSignal;
}): Promise<T> {
  const jsonSchema = z.toJSONSchema(opts.schema, { target: "draft-7" }) as Record<string, unknown>;
  delete jsonSchema.$schema;
  closeObjects(jsonSchema);

  const response = await client.beta.messages.create({
    model: COACH_MODEL,
    max_tokens: opts.maxTokens,
    system: [{ type: "text", text: opts.system, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: opts.user }],
    output_config: { effort: opts.effort, format: { type: "json_schema", schema: jsonSchema } },
    ...fallbackParams(),
  } as Anthropic.Beta.Messages.MessageCreateParamsNonStreaming, { signal: opts.signal });

  if (response.stop_reason === "refusal") throw new Error("model declined to coach this turn");
  if (response.stop_reason !== "end_turn") throw new Error(`no usable output (stop_reason: ${response.stop_reason})`);
  const text = response.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
  return opts.schema.parse(JSON.parse(text));
}

export async function runModelPath(
  transcript: Utterance[],
  fast: FastPathResult,
  signal?: AbortSignal,
): Promise<ModelPathResult> {
  if (!llmEnabled) throw new Error(disabledReason ?? "LLM disabled");
  const t0 = performance.now();
  const known = {
    guardrail_flags: fast.flags.map((f) => ({ utterance_id: f.utteranceId, rule: f.ruleId })),
    opening_disclosures: fast.disclosures,
    profile_so_far: fast.profile,
    discovery_still_missing: fast.missingDiscovery,
    coverage_gap_estimate: Math.round(fast.coverage.gap),
  };
  const user = `<transcript>\n${renderTranscript(transcript)}\n</transcript>\n\n<already_known>\n${JSON.stringify(known)}\n</already_known>\n\nCoach the agent on what to do right now, given the latest turn.`;

  try {
    const out = await structuredCall({ system: COACH_SYSTEM, user, schema: CoachOutput, effort: "low", maxTokens: 2048, signal });
    const ids = new Set(transcript.filter((u) => u.speaker === "rep").map((u) => u.id));
    const flags: ComplianceFlag[] = out.compliance_risks
      .filter((r) => ids.has(r.utterance_id))
      .map((r, i) => ({
        id: `${r.utterance_id}:model:${i}`,
        ruleId: "model",
        severity: r.severity,
        title: r.title,
        detail: r.detail,
        quote: r.quote,
        utteranceId: r.utterance_id,
        source: "model" as const,
      }));
    const updates = Object.fromEntries(Object.entries(out.profile_updates).filter(([, v]) => v !== null));
    return {
      kind: "model",
      whisper: out.whisper,
      nextQuestion: out.next_question,
      objection: out.objection,
      stage: out.stage,
      prospectSentiment: out.prospect_sentiment,
      buyingSignals: out.buying_signals.slice(0, 3),
      flags,
      profile: { ...fast.profile, ...updates },
      latencyMs: performance.now() - t0,
      model: COACH_MODEL,
    };
  } catch (err) {
    disableOnAuthError(err);
    throw err;
  }
}

export async function summarizeWithModel(transcript: Utterance[], fast: FastPathResult): Promise<CallSummary> {
  if (!llmEnabled) throw new Error(disabledReason ?? "LLM disabled");
  const user = `<transcript>\n${renderTranscript(transcript)}\n</transcript>\n\n<extracted>\n${JSON.stringify({
    profile: fast.profile,
    coverage: fast.coverage,
    guardrail_flags: fast.flags.map((f) => f.title),
    disclosures: fast.disclosures,
  })}\n</extracted>\n\nToday is ${new Date().toDateString()}. Write the post-call summary.`;
  try {
    const out = await structuredCall({ system: SUMMARY_SYSTEM, user, schema: SummaryOutput, effort: "medium", maxTokens: 4096 });
    return {
      headline: out.headline,
      crmNote: out.crm_note,
      disposition: out.disposition,
      followUp: out.follow_up,
      scores: out.scores,
      coachingTips: out.coaching_tips,
      generatedBy: COACH_MODEL,
    };
  } catch (err) {
    disableOnAuthError(err);
    throw err;
  }
}
