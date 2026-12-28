import { describe, expect, it } from "vitest";
import { SCENARIOS } from "../shared/scenarios.js";
import type { Utterance } from "../shared/types.js";
import { runFastPath } from "../server/coach/fastpath.js";
import { scanUtterance } from "../server/coach/compliance.js";
import { summarizeOffline } from "../server/coach/summary.js";

const toTranscript = (id: string): Utterance[] =>
  SCENARIOS.find((s) => s.id === id)!.lines.map((l, i) => ({ id: `u${i}`, speaker: l.speaker, text: l.text, at: i * 3000 }));

const rep = (text: string): Utterance => ({ id: "x", speaker: "rep", text, at: 0 });

describe("compliance guardrails", () => {
  it("flags guaranteed returns and investment framing", () => {
    const ids = scanUtterance(rep("This policy is basically an investment, the returns are guaranteed.")).map((f) => f.ruleId);
    expect(ids).toContain("guarantee_returns");
    expect(ids).toContain("investment_misrep");
  });
  it("flags nondisclosure coaching", () => {
    expect(scanUtterance(rep("You don't have to mention the diabetes on the application.")).map((f) => f.ruleId)).toContain("nondisclosure");
  });
  it("does not flag correct statements", () => {
    expect(scanUtterance(rep("Life insurance is not an investment, and don't cancel your current policy until the new one is in force."))).toEqual([]);
    expect(scanUtterance(rep("I can get you a free quote today."))).toEqual([]);
  });
  it("ignores prospect lines", () => {
    expect(scanUtterance({ id: "p", speaker: "prospect", text: "Are the returns guaranteed?", at: 0 })).toEqual([]);
  });
});

describe("fast path on the young-family call", () => {
  const t = toTranscript("term-young-family");
  const r = runFastPath(t);

  it("extracts the needs profile", () => {
    expect(r.profile).toMatchObject({
      firstName: "Maria", age: 38, spouse: true, kids: 2, youngestKidAge: 6,
      annualIncome: 72_000, mortgageBalance: 280_000, existingCoverage: 144_000,
      existingCoverageSource: "employer", tobacco: false, monthlyBudget: 45,
    });
    expect(r.missingDiscovery).toEqual([]);
  });

  it("computes a DIME coverage gap", () => {
    // 72k * 16 yrs + 280k mortgage + 2 * 100k education, minus 50% of 144k group cover
    expect(r.coverage.total).toBe(72_000 * 16 + 280_000 + 200_000);
    expect(r.coverage.gap).toBe(r.coverage.total - 72_000);
  });

  it("finds disclosures, compliance flags and objections", () => {
    // the rep never gives the recorded-line notice: the coach should catch that
    expect(r.disclosures).toEqual({ agent_identity: true, licensed: true, purpose: true, recorded: false });
    const rules = r.flags.map((f) => f.ruleId);
    expect(rules).toEqual(expect.arrayContaining(["guarantee_returns", "investment_misrep", "pressure"]));
    const midCall = runFastPath(t.slice(0, 13));
    expect(midCall.objection?.type).toBe("existing_coverage");
    expect(midCall.whisper).toMatch(/salary/);
  });

  it("whispers a correction right after a critical slip", () => {
    const afterSlip = runFastPath(t.slice(0, 14));
    expect(afterSlip.whisper).toMatch(/^Correct that now/);
  });

  it("runs in a few milliseconds once warm", () => {
    const runs = Array.from({ length: 20 }, () => runFastPath(t).latencyMs).sort((a, b) => a - b);
    expect(runs[10]).toBeLessThan(3);
  });

  it("produces an offline summary with a spouse follow-up", () => {
    const s = summarizeOffline(t, r);
    expect(s.disposition).toBe("follow_up");
    expect(s.followUp?.action).toMatch(/spouse/);
    expect(s.scores.find((x) => x.label === "Compliance")?.score).toBe(2);
  });
});

describe("fast path on the final-expense call", () => {
  const r = runFastPath(toTranscript("final-expense"));
  it("catches nondisclosure and health facts", () => {
    expect(r.flags.map((f) => f.ruleId)).toContain("nondisclosure");
    expect(r.profile).toMatchObject({ age: 64, spouse: false, monthlyBudget: 60 });
    expect(r.profile.healthNotes).toContain("diabetes");
    expect(r.stage).toBe("close");
  });
});
