import type { FastPathResult, NeedsProfile, Objection, Utterance } from "../../shared/types.js";
import { DISCLOSURE_LABELS, disclosureStatus, scanUtterance } from "./compliance.js";
import { detectObjection, whisperFor } from "./playbook.js";
import { coverageNeed, extractProfile, inferStage, missingDiscovery } from "./needs.js";

const NEXT_QUESTION: Record<string, string> = {
  age: "Ask their age and date of birth. It drives every rate.",
  dependents: "Ask who depends on their income: spouse, kids, and the kids' ages.",
  income: "Ask roughly what they earn per year, for the income-replacement number.",
  "mortgage / debts": "Ask what's left on the mortgage and any car or student loans.",
  "existing coverage": "Ask what coverage they already have, including through work.",
  "tobacco use": "Ask about tobacco or nicotine in the last 12 months.",
  "monthly budget": "Ask what monthly amount would feel comfortable for protecting the family.",
};

/**
 * The instant path. Runs on every utterance, no network, typically < 1 ms.
 * The rep always gets *something* useful on screen even if the model is slow or down.
 */
export function runFastPath(transcript: Utterance[], prior?: NeedsProfile): FastPathResult {
  const t0 = performance.now();
  const flags = transcript.flatMap(scanUtterance);
  const disclosures = disclosureStatus(transcript);
  const profile = extractProfile(transcript, prior);
  const missing = missingDiscovery(profile);

  const last = transcript.at(-1);
  const prospectLines = transcript.filter((u) => u.speaker === "prospect");
  const recentObjection: Objection | null =
    prospectLines.slice(-2).reverse().map(detectObjection).find(Boolean) ?? null;
  const objection = last?.speaker === "prospect" ? detectObjection(last) : null;

  let whisper: string | null = null;
  const lastFlag = last ? flags.filter((f) => f.utteranceId === last.id && f.severity !== "info").sort((a, b) => (a.severity === "critical" ? -1 : 1) - (b.severity === "critical" ? -1 : 1))[0] : undefined;
  const repLines = transcript.filter((u) => u.speaker === "rep").length;
  const missingDisclosures = Object.entries(disclosures).filter(([, ok]) => !ok).map(([id]) => id as keyof typeof DISCLOSURE_LABELS);

  if (lastFlag) {
    whisper = `Correct that now. ${lastFlag.detail}`;
  } else if (objection) {
    whisper = whisperFor(objection.type);
  } else if (repLines >= 2 && missingDisclosures.length && transcript.length <= 8) {
    whisper = `Before going further: ${missingDisclosures.map((d) => DISCLOSURE_LABELS[d].toLowerCase()).join(", ")}.`;
  } else if (missing[0] && transcript.length >= 3) {
    whisper = NEXT_QUESTION[missing[0]] ?? null;
  }

  return {
    kind: "fast",
    flags,
    disclosures,
    objection: objection ?? recentObjection,
    whisper,
    profile,
    coverage: coverageNeed(profile),
    stage: inferStage(transcript, recentObjection !== null, missing),
    missingDiscovery: missing,
    latencyMs: performance.now() - t0,
  };
}
