import type { CoverageNeed, DisclosureId, NeedsProfile, ObjectionType } from "../../shared/types";
import type { CoachState } from "../useCoach";

const OBJECTION: Record<ObjectionType, string> = {
  price: "Price",
  spouse: "Needs spouse",
  think_about_it: "Wants to think",
  existing_coverage: "Already covered",
  trust: "Trust",
  health: "Health concern",
  timing: "Bad timing",
  not_interested: "Not interested",
};

const DISCLOSURES: [DisclosureId, string][] = [
  ["agent_identity", "Name"],
  ["licensed", "Licensed agent"],
  ["recorded", "Recorded line"],
  ["purpose", "Reason for call"],
];

const usd = (n: number) => (n >= 1_000_000 ? `$${(n / 1_000_000).toFixed(2)}M` : `$${Math.round(n / 1000)}k`);
const ms = (n: number) => (n < 10 ? `${n.toFixed(1)} ms` : n < 1000 ? `${Math.round(n)} ms` : `${(n / 1000).toFixed(1)} s`);

export function CoachRail({
  coach,
  modelOn,
  lastId,
  onFocus,
}: {
  coach: CoachState;
  modelOn: boolean;
  lastId: string | null;
  onFocus: (id: string) => void;
}) {
  const { fast, model, modelPending } = coach;
  const modelFresh = model && model.forId === lastId && !modelPending;
  const whisper = (modelFresh ? model.whisper : null) ?? fast?.whisper ?? null;
  const source = modelFresh && model.whisper ? "claude" : "playbook";
  const objection = (modelFresh ? model.objection : null) ?? fast?.objection ?? null;
  const flags = [...coach.flags].sort((a, b) => rank(b.severity) - rank(a.severity) || b.utteranceId.localeCompare(a.utteranceId, undefined, { numeric: true }));

  return (
    <aside className="rail">
      <section className={`panel whisper ${source} ${whisper ? "" : "idle"}`} aria-live="assertive">
        <div className="panel-head">
          <h2>Whisper</h2>
          <div className="pills">
            {objection && <span className="chip objection">{OBJECTION[objection.type]}</span>}
            {modelFresh && <span className={`chip sent-${model.prospectSentiment}`}>{model.prospectSentiment}</span>}
          </div>
        </div>
        <p className="whisper-text" key={whisper ?? "none"}>
          {whisper ?? (fast ? "Listening. Nothing to flag right now." : "Coaching appears here as the call happens.")}
        </p>
        {modelFresh && model.nextQuestion && (
          <div className="nextq">
            <span className="eyebrow">Ask next</span>“{model.nextQuestion}”
          </div>
        )}
        {modelFresh && model.buyingSignals.length > 0 && (
          <div className="signals">
            {model.buyingSignals.map((s) => (
              <span key={s} className="chip signal">
                ↑ {s}
              </span>
            ))}
          </div>
        )}
        <div className="latency mono">
          <span title="Deterministic guardrails + playbook, computed on every line">
            <i className="dot ok" /> rules {fast ? ms(fast.latencyMs) : "–"}
          </span>
          {modelOn && (
            <span title="Claude coaching pass">
              <i className={`dot ${modelPending ? "pulse" : model ? "ok" : ""}`} /> {model?.model ?? "claude"}{" "}
              {modelPending ? "thinking…" : model ? ms(model.latencyMs) : "–"}
            </span>
          )}
          {coach.modelError && (
            <span className="err" title={coach.modelError}>
              model error, using playbook
            </span>
          )}
        </div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>Compliance</h2>
          <span className={`count ${flags.some((f) => f.severity === "critical") ? "critical" : flags.length ? "warn" : "ok"}`}>
            {flags.length ? `${flags.length} flag${flags.length > 1 ? "s" : ""}` : "clean"}
          </span>
        </div>
        <div className="disclosures">
          {DISCLOSURES.map(([id, label]) => {
            const ok = fast?.disclosures[id] ?? false;
            return (
              <span key={id} className={`disc ${ok ? "ok" : fast && fast.stage !== "opening" ? "miss" : ""}`}>
                {ok ? "✓" : "○"} {label}
              </span>
            );
          })}
        </div>
        {flags.length > 0 && (
          <ul className="flags">
            {flags.map((f) => (
              <li key={f.id} className={f.severity} onClick={() => onFocus(f.utteranceId)}>
                <div className="flag-top">
                  <strong>{f.title}</strong>
                  <span className="src">{f.source === "guardrail" ? "rule" : "claude"}</span>
                </div>
                <q>{f.quote}</q>
                <p>{f.detail}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>Needs analysis</h2>
          {fast && <span className="muted small-text">{7 - fast.missingDiscovery.length}/7 captured</span>}
        </div>
        <Profile p={coach.profile} />
        {fast && fast.missingDiscovery.length > 0 && (
          <div className="missing">
            <span className="eyebrow">Still need</span>
            {fast.missingDiscovery.map((m) => (
              <span key={m} className="chip ghost">
                {m}
              </span>
            ))}
          </div>
        )}
        {fast && fast.coverage.total > 0 && <Coverage c={fast.coverage} />}
      </section>
    </aside>
  );
}

function rank(s: string) {
  return s === "critical" ? 3 : s === "warn" ? 2 : 1;
}

function Profile({ p }: { p: NeedsProfile }) {
  const rows: [string, string | undefined][] = [
    ["Age", p.age?.toString()],
    ["Household", [p.spouse ? "spouse" : p.spouse === false ? "single" : null, p.kids !== undefined ? `${p.kids} kid${p.kids === 1 ? "" : "s"}${p.youngestKidAge !== undefined ? ` (youngest ${p.youngestKidAge})` : ""}` : null].filter(Boolean).join(", ") || undefined],
    ["Income", p.annualIncome ? `${usd(p.annualIncome)}/yr` : undefined],
    ["Mortgage", p.mortgageBalance ? usd(p.mortgageBalance) : undefined],
    ["Existing", p.existingCoverage ? `${usd(p.existingCoverage)}${p.existingCoverageSource === "employer" ? " (work)" : ""}` : p.existingCoverageSource === "employer" ? "through work" : undefined],
    ["Tobacco", p.tobacco === undefined ? undefined : p.tobacco ? "yes" : "no"],
    ["Health", p.healthNotes?.join(", ")],
    ["Budget", p.monthlyBudget ? `$${p.monthlyBudget}/mo` : undefined],
  ];
  return (
    <dl className="profile">
      {rows.map(([k, v]) => (
        <div key={k} className={v ? "has" : ""}>
          <dt>{k}</dt>
          <dd>{v ?? "–"}</dd>
        </div>
      ))}
    </dl>
  );
}

function Coverage({ c }: { c: CoverageNeed }) {
  const parts = [
    { k: "Debt", v: c.debt, cls: "d" },
    { k: `Income ×${c.incomeYears}y`, v: c.income, cls: "i" },
    { k: "Mortgage", v: c.mortgage, cls: "m" },
    { k: "Education", v: c.education, cls: "e" },
  ].filter((x) => x.v > 0);
  return (
    <div className="coverage">
      <div className="cov-head">
        <span className="eyebrow">Coverage gap (DIME)</span>
        <span className="gap mono">{usd(c.gap)}</span>
      </div>
      <div className="stack">
        {parts.map((p) => (
          <span key={p.k} className={p.cls} style={{ flexGrow: p.v }} title={`${p.k}: ${usd(p.v)}`} />
        ))}
      </div>
      <div className="legend">
        {parts.map((p) => (
          <span key={p.k}>
            <i className={p.cls} /> {p.k} {usd(p.v)}
          </span>
        ))}
        {c.existing > 0 && <span className="muted">− existing {usd(c.existing)}</span>}
      </div>
      {c.assumed.length > 0 && <div className="muted small-text">Assumes {c.assumed.join(", ")}. Illustrative, not a quote.</div>}
    </div>
  );
}
