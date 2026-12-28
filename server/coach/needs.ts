import type { CallStage, CoverageNeed, NeedsProfile, Utterance } from "../../shared/types.js";

const WORD_NUM: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, a: 1, an: 1,
};

const MONEY = String.raw`\$?(\d[\d,]*(?:\.\d+)?)\s*(k|K|thousand|grand|million|m\b)?`;

export function parseMoney(num: string, unit?: string): number {
  const n = Number(num.replace(/,/g, ""));
  if (!unit) return n;
  const u = unit.toLowerCase();
  if (u === "million" || u === "m") return n * 1_000_000;
  return n * 1000;
}

function toNum(s: string): number | undefined {
  const w = WORD_NUM[s.toLowerCase()];
  if (w !== undefined) return w;
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
}

function moneyNear(text: string, keyword: RegExp, window = 40): number | undefined {
  const k = text.search(keyword);
  if (k < 0) return undefined;
  const slice = text.slice(Math.max(0, k - window), k + window + 20);
  const m = slice.match(new RegExp(MONEY));
  if (!m || !m[1]) return undefined;
  const v = parseMoney(m[1], m[2]);
  return v >= 1000 ? v : undefined;
}

/**
 * Pull discovery facts out of the transcript. The prospect's lines are the source of
 * truth; the rep's previous question gives context for terse answers like "about 280".
 */
export function extractProfile(transcript: Utterance[], prior: NeedsProfile = {}): NeedsProfile {
  const p: NeedsProfile = { ...prior, healthNotes: [...(prior.healthNotes ?? [])] };

  transcript.forEach((u, i) => {
    const t = u.text;
    if (u.speaker === "rep") {
      const name = t.match(/\b(?:speaking with|is this|hi|hey|hello),? ([A-Z][a-z]+)\b/);
      if (name?.[1] && !["This", "There", "Jordan"].includes(name[1])) p.firstName ??= name[1];
      return;
    }
    const prevRep = [...transcript.slice(0, i)].reverse().find((x) => x.speaker === "rep")?.text ?? "";

    const age = t.match(/\b(?:i'?m|i am|turned|turning)\s+(\d{2})\b|\b(\d{2})\s*(?:years old|yrs)\b/i);
    if (age) p.age = Number(age[1] ?? age[2]);
    else if (/\bhow old\b/i.test(prevRep)) {
      const bare = t.match(/^\D{0,12}(\d{2})\b/);
      if (bare?.[1]) p.age = Number(bare[1]);
    }

    if (/\b(my|our) (husband|wife|spouse)\b|\bmarried\b/i.test(t)) p.spouse = true;
    if (/\b(single|divorced|widow|widowed|widower|not married)\b/i.test(t)) p.spouse = false;

    const kids = t.match(/\b(\d|one|two|three|four|five|six|a)\s+(?:little\s+)?(kids?|children|child|boys?|girls?|sons?|daughters?)\b/i);
    if (kids?.[1]) p.kids = toNum(kids[1]);
    if (/\bno kids\b|\bdon'?t have (any )?kids\b/i.test(t)) p.kids = 0;
    const youngest = t.match(/\byoungest(?: one)? is (\d{1,2})\b|\b(\d{1,2}) and (\d{1,2})\b/i);
    if (youngest) {
      const ages = [youngest[1], youngest[2], youngest[3]].filter(Boolean).map(Number);
      if (ages.length) p.youngestKidAge = Math.min(...ages);
    }

    const income = moneyNear(t, /\b(make|making|earn|salary|income|bring home)\b/i);
    if (income) p.annualIncome = income;

    const mortgage =
      moneyNear(t, /\b(mortgage|left on (the|our) (house|home)|owe on (the|our) (house|home))\b/i) ??
      (/\bmortgage\b/i.test(prevRep) ? moneyNear(t, /./, 60) : undefined);
    if (mortgage) p.mortgageBalance = mortgage;

    const debt = moneyNear(t, /\b(car loan|student loans?|credit cards?|other debt)\b/i);
    if (debt) p.otherDebt = debt;

    if (/\b(through|from|at) (my )?(work|job|employer)\b/i.test(t)) p.existingCoverageSource = "employer";
    const multiple = t.match(/\b(one|two|three|1|2|3)\s*(?:x|times)\s*(?:my\s+)?(?:salary|pay|income)\b/i);
    if (multiple?.[1]) {
      const mult = toNum(multiple[1]) ?? 1;
      p.existingCoverage = p.annualIncome ? mult * p.annualIncome : undefined;
      if (!p.annualIncome) (p as NeedsProfile & { _mult?: number })._mult = mult;
    } else {
      const ex = moneyNear(t, /\b(policy|coverage|life insurance)\b/i);
      if (ex && p.existingCoverageSource) p.existingCoverage = ex;
    }

    if (/\b(smoke|smoker|vape|tobacco|cigarettes?|chew)\b/i.test(t)) {
      p.tobacco = !/\b(don'?t|never|quit|no|non-?smoker|not a)\b/i.test(t);
    } else if (/\b(smoke|tobacco|nicotine)\b/i.test(prevRep) && /^\s*(no|nope|never)\b/i.test(t)) {
      p.tobacco = false;
    }

    const health = t.match(/\b(diabet\w*|high blood pressure|blood pressure|asthma|heart \w+|cholesterol|cancer|sleep apnea)\b/i);
    if (health?.[1]) {
      const note = health[1].toLowerCase();
      if (!p.healthNotes!.includes(note)) p.healthNotes!.push(note);
    }

    const budget = t.match(new RegExp(MONEY + String.raw`\s*(?:a|per|each)?\s*(?:/|a |per )?month`, "i"));
    if (budget?.[1]) {
      const v = parseMoney(budget[1], budget[2]);
      if (v > 5 && v < 2000) p.monthlyBudget = v;
    }
  });

  // "two times my salary" heard before the salary was known
  const pending = (p as NeedsProfile & { _mult?: number })._mult;
  if (pending && p.annualIncome && !p.existingCoverage) p.existingCoverage = pending * p.annualIncome;
  delete (p as NeedsProfile & { _mult?: number })._mult;
  if (!p.healthNotes?.length) delete p.healthNotes;
  return p;
}

/** DIME method: Debt + Income replacement + Mortgage + Education, minus existing coverage. */
export function coverageNeed(p: NeedsProfile): CoverageNeed {
  const assumed: string[] = [];
  const debt = p.otherDebt ?? 0;
  const incomeYears =
    p.youngestKidAge !== undefined ? Math.min(20, Math.max(5, 22 - p.youngestKidAge)) : 10;
  if (p.youngestKidAge === undefined) assumed.push("10 years of income");
  const income = (p.annualIncome ?? 0) * incomeYears;
  const mortgage = p.mortgageBalance ?? 0;
  const education = (p.kids ?? 0) * 100_000;
  if (p.kids) assumed.push("$100k college per child");
  const total = debt + income + mortgage + education;
  // employer coverage usually ends with the job, so it only counts at half weight
  const existingRaw = p.existingCoverage ?? 0;
  const existing = p.existingCoverageSource === "employer" ? existingRaw * 0.5 : existingRaw;
  if (p.existingCoverageSource === "employer" && existingRaw) assumed.push("group coverage at 50% (not portable)");
  return { debt, income, incomeYears, mortgage, education, total, existing, gap: Math.max(0, total - existing), assumed };
}

const DISCOVERY: [string, (p: NeedsProfile) => boolean][] = [
  ["age", (p) => p.age !== undefined],
  ["dependents", (p) => p.kids !== undefined || p.spouse !== undefined],
  ["income", (p) => p.annualIncome !== undefined],
  ["mortgage / debts", (p) => p.mortgageBalance !== undefined || p.otherDebt !== undefined],
  ["existing coverage", (p) => p.existingCoverageSource !== undefined || p.existingCoverage !== undefined],
  ["tobacco use", (p) => p.tobacco !== undefined],
  ["monthly budget", (p) => p.monthlyBudget !== undefined],
];

export function missingDiscovery(p: NeedsProfile): string[] {
  return DISCOVERY.filter(([, has]) => !has(p)).map(([label]) => label);
}

export function inferStage(transcript: Utterance[], hasRecentObjection: boolean, missing: string[]): CallStage {
  const repText = transcript.filter((u) => u.speaker === "rep").slice(-3).map((u) => u.text).join(" ");
  if (/\b(application|e-?sign|draft date|routing number|beneficiary|bank info|get (this|you) started)\b/i.test(repText)) return "close";
  if (hasRecentObjection) return "objections";
  if (transcript.length < 5) return "opening";
  if (/\b(\d+[- ]year term|per month|a month|recommend|option|plan that)\b/i.test(repText) && missing.length <= 3) return "presentation";
  return "discovery";
}
