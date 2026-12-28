import type { Objection, ObjectionType, Utterance } from "../../shared/types.js";

/**
 * Objection detection + playbook responses for the instant path.
 * Every agency has a playbook like this in a binder or a Google Doc; making it
 * structured data means it can be versioned, A/B tested and scored against outcomes.
 */
interface Play {
  type: ObjectionType;
  label: string;
  patterns: RegExp[];
  whisper: string;
}

export const PLAYBOOK: Play[] = [
  {
    type: "existing_coverage",
    label: "Already covered",
    patterns: [
      /\b(through|from|at) (my )?(work|job|employer)\b/i,
      /\balready (have|got) (some )?(coverage|insurance|a policy|life insurance)\b/i,
    ],
    whisper:
      "Validate it, then ask: 'How many times your salary is it, and does it follow you if you change jobs?' Most group plans are 1-2x and end with the job.",
  },
  {
    type: "price",
    label: "Price",
    patterns: [
      /\b(too )?(expensive|pricey|costly)\b/i,
      /\b(can'?t|cannot|couldn'?t) afford\b/i,
      /\b(tight|tough) budget\b|\bmoney'?s (tight|tough)\b/i,
      /\bhow much (is|does|would) (it|this|that)\b/i,
    ],
    whisper:
      "Don't drop the price yet. Ask what monthly number feels comfortable, then fit term length and face amount to it. Protecting the mortgage alone is a valid start.",
  },
  {
    type: "spouse",
    label: "Needs spouse",
    patterns: [/\b(talk|speak|check|run it by) (to |with )?(my )?(wife|husband|spouse|partner)\b/i],
    whisper:
      "Agree, it's a family decision. Offer to get them both on now, or book a 3-way call for a set time tonight. Ask: 'What do you think they'll ask about first?'",
  },
  {
    type: "think_about_it",
    label: "Wants to think",
    patterns: [/\b(think about it|think it over|sleep on it|mull it over|not ready to decide)\b/i],
    whisper:
      "Isolate it: 'Totally fair. Is it the coverage amount, the monthly cost, or something else?' Then solve that one thing.",
  },
  {
    type: "trust",
    label: "Trust",
    patterns: [
      /\b(scam|legit|is this real|how did you get my (number|info))\b/i,
      /\bnever (filled out|requested|asked for)\b/i,
    ],
    whisper:
      "Slow down. Restate your name, that you're licensed, and where their request came from. Offer to text your license number.",
  },
  {
    type: "health",
    label: "Health concern",
    patterns: [
      /\b(diabet\w*|heart (attack|condition)|cancer|blood pressure|copd|stroke)\b/i,
      /\b(won'?t|not going to|never) (qualify|get approved)\b/i,
    ],
    whisper:
      "Reassure without promising approval. Many carriers cover controlled conditions. Ask about diagnosis date, medication and recent A1C or BP readings.",
  },
  {
    type: "timing",
    label: "Bad timing",
    patterns: [/\b(call (me )?back|bad time|i'?m (busy|at work|driving)|not a good time)\b/i],
    whisper: "Respect it. Book a specific time: 'Would 6:15 or 7:30 tonight be better?'",
  },
  {
    type: "not_interested",
    label: "Not interested",
    patterns: [/\b(not interested|no thanks|take me off|stop calling)\b/i],
    whisper:
      "One soft probe, then let go: 'Understood. Did something change since you requested info?' If they ask to be removed, confirm the DNC request.",
  },
];

export const OBJECTION_LABELS: Record<ObjectionType, string> = Object.fromEntries(
  PLAYBOOK.map((p) => [p.type, p.label]),
) as Record<ObjectionType, string>;

export function detectObjection(u: Utterance): Objection | null {
  if (u.speaker !== "prospect") return null;
  for (const play of PLAYBOOK) {
    for (const re of play.patterns) {
      const m = u.text.match(re);
      if (m) return { type: play.type, quote: m[0], confidence: 0.7 };
    }
  }
  return null;
}

export function whisperFor(type: ObjectionType): string {
  return PLAYBOOK.find((p) => p.type === type)?.whisper ?? "";
}
