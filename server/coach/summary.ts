import type { CallSummary, FastPathResult, Utterance } from "../../shared/types.js";
import { detectObjection, OBJECTION_LABELS } from "./playbook.js";

const usd = (n: number) => (n >= 1_000_000 ? `$${(n / 1_000_000).toFixed(2)}M` : `$${Math.round(n / 1000)}k`);

/** Rule-based post-call summary, used when no model is available. */
export function summarizeOffline(transcript: Utterance[], fast: FastPathResult): CallSummary {
  const p = fast.profile;
  const objections = transcript.map(detectObjection).filter((o) => o !== null);
  const types = [...new Set(objections.map((o) => o.type))];
  const critical = fast.flags.filter((f) => f.severity === "critical");
  const disclosed = Object.values(fast.disclosures).filter(Boolean).length;
  const asked = 7 - fast.missingDiscovery.length;
  const repText = transcript.filter((u) => u.speaker === "rep").map((u) => u.text).join(" ");
  const closeAttempt = /\b(get (this|your application|you) started|application|e-?sign|draft date|beneficiary)\b/i.test(repText);
  const booked = /\b(call you( both)? (back|tomorrow|tonight)|tomorrow at|tonight at|set up a time)\b/i.test(repText);
  const spouse = types.includes("spouse");

  const who = [p.firstName ?? "Prospect", p.age ? `${p.age}` : null, p.kids ? `${p.kids} kids` : null]
    .filter(Boolean)
    .join(", ");
  const crmNote = [
    `${who}.`,
    p.annualIncome ? `Income ~${usd(p.annualIncome)}${p.mortgageBalance ? `, mortgage ~${usd(p.mortgageBalance)}` : ""}.` : "",
    p.existingCoverageSource === "employer" ? "Has group coverage through employer only." : "",
    `DIME need ~${usd(fast.coverage.total)}, gap ~${usd(fast.coverage.gap)}.`,
    types.length ? `Objections: ${types.map((t) => OBJECTION_LABELS[t]).join(", ")}.` : "",
    critical.length ? `COMPLIANCE: ${critical.map((f) => f.title.toLowerCase()).join("; ")}. Manager review needed.` : "",
  ]
    .filter(Boolean)
    .join(" ");

  const clamp = (n: number) => Math.max(1, Math.min(5, Math.round(n)));
  return {
    headline: spouse ? "Interested; spouse needs to be on the next call" : closeAttempt ? "Moved to application" : "Discovery call, needs follow-up",
    crmNote,
    disposition: closeAttempt && !spouse ? "sold" : "follow_up",
    followUp: spouse
      ? { action: "3-way call with spouse to review the term options", when: "Tomorrow, 6:30 PM CT" }
      : { action: "Send quote summary and call back", when: "Within 24 hours" },
    scores: [
      { label: "Opening & disclosures", score: clamp(1 + disclosed), note: `${disclosed}/4 opening disclosures made.` },
      { label: "Discovery", score: clamp(asked * 0.75), note: `${asked}/7 discovery items captured.` },
      { label: "Objection handling", score: types.length ? 3 : 4, note: `${types.length} objection type(s) raised.` },
      { label: "Compliance", score: critical.length ? 2 : fast.flags.length ? 3 : 5, note: critical.length ? critical[0]!.title : "No guardrail flags." },
      {
        label: "Close attempt",
        score: closeAttempt ? 4 : booked ? 3 : 2,
        note: closeAttempt ? "Asked for the application." : booked ? "Booked a set follow-up time; no application ask." : "No clear ask.",
      },
    ],
    coachingTips: [
      critical[0] ? `Replace "${critical[0].quote}" with accurate language: ${critical[0].detail}` : "Keep the opening disclosures tight; they set trust for the whole call.",
      fast.missingDiscovery.length ? `Capture ${fast.missingDiscovery.join(", ")} before presenting.` : "Discovery was complete. Anchor the recommendation to the gap number.",
    ],
    generatedBy: "rules (offline)",
  };
}
