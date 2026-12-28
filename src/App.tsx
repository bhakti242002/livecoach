import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SCENARIOS } from "../shared/scenarios";
import type { Speaker, Utterance } from "../shared/types";
import { useCoach, useHealth, useSummary } from "./useCoach";
import { CoachRail } from "./components/CoachRail";
import { Transcript } from "./components/Transcript";
import { SummaryModal } from "./components/SummaryModal";
import { LiveInput } from "./components/LiveInput";

type Mode = "sim" | "live";

const fmtClock = (ms: number) => {
  const s = Math.floor(ms / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};

export function App() {
  const health = useHealth();
  const [mode, setMode] = useState<Mode>("sim");
  const [scenarioId, setScenarioId] = useState(SCENARIOS[0]!.id);
  const [transcript, setTranscript] = useState<Utterance[]>([]);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [useModel, setUseModel] = useState(true);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  const [ended, setEnded] = useState(false);
  const [focusId, setFocusId] = useState<string | null>(null);
  const timer = useRef<number | null>(null);

  const scenario = SCENARIOS.find((s) => s.id === scenarioId)!;
  const modelOn = useModel && Boolean(health?.llm);
  const local = Boolean(health?.local);
  const coach = useCoach(transcript, modelOn, local);
  const { summary, loading: summarizing, run: summarize, clear: clearSummary } = useSummary();

  const elapsed = startedAt ? now - startedAt : 0;
  useEffect(() => {
    if (!startedAt || ended) return;
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [startedAt, ended]);

  const push = useCallback((speaker: Speaker, text: string) => {
    setStartedAt((s) => s ?? Date.now());
    setTranscript((t) => [...t, { id: `u${t.length}`, speaker, text, at: t.length ? Date.now() : 0 }]);
  }, []);

  const step = useCallback(() => {
    setTranscript((t) => {
      const line = scenario.lines[t.length];
      if (!line) return t;
      setStartedAt((s) => s ?? Date.now());
      return [...t, { id: `u${t.length}`, speaker: line.speaker, text: line.text, at: Date.now() }];
    });
  }, [scenario]);

  // simulated call playback: pace each line by its length, like real speech
  const done = mode === "sim" && transcript.length >= scenario.lines.length;
  useEffect(() => {
    if (!playing || mode !== "sim") return;
    if (done) {
      setPlaying(false);
      return;
    }
    const next = scenario.lines[transcript.length]!;
    const delay = Math.max(1400, next.text.length * 42) / speed;
    timer.current = window.setTimeout(step, transcript.length === 0 ? 300 : delay);
    return () => {
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, [playing, transcript.length, speed, mode, scenario, step, done]);

  const reset = useCallback(() => {
    setPlaying(false);
    setTranscript([]);
    setStartedAt(null);
    setEnded(false);
    setFocusId(null);
    clearSummary();
  }, [clearSummary]);

  useEffect(reset, [scenarioId, mode]); // eslint-disable-line react-hooks/exhaustive-deps

  const endCall = () => {
    setPlaying(false);
    setEnded(true);
    summarize(transcript, modelOn, local);
  };

  // keyboard: space play/pause, → step
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (mode !== "sim" || (e.target as HTMLElement | null)?.closest?.("input, textarea, select")) return;
      if (e.code === "Space") {
        e.preventDefault();
        setPlaying((p) => !p);
      } else if (e.code === "ArrowRight") step();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mode, step]);

  const flaggedIds = useMemo(() => {
    const m = new Map<string, string>();
    for (const f of coach.flags) {
      const prev = m.get(f.utteranceId);
      if (!prev || f.severity === "critical") m.set(f.utteranceId, f.severity);
    }
    return m;
  }, [coach.flags]);

  const status =
    health === null ? "connecting" : health.llm ? `Claude · ${health.model}` : local ? "Rules engine · in your browser" : "Rules only (offline)";

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="logo" aria-hidden>
            <span />
            <span />
            <span />
          </span>
          livecoach
          <span className="tag">real-time call copilot</span>
        </div>
        <div className="top-controls">
          <div className="seg" role="tablist" aria-label="Mode">
            <button role="tab" aria-selected={mode === "sim"} className={mode === "sim" ? "on" : ""} onClick={() => setMode("sim")}>
              Demo call
            </button>
            <button role="tab" aria-selected={mode === "live"} className={mode === "live" ? "on" : ""} onClick={() => setMode("live")}>
              Live / roleplay
            </button>
          </div>
          {mode === "sim" && (
            <select value={scenarioId} onChange={(e) => setScenarioId(e.target.value)} aria-label="Scenario">
              {SCENARIOS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </select>
          )}
          <label className={`toggle ${health?.llm ? "" : "disabled"}`} title={health?.reason ?? ""}>
            <input type="checkbox" checked={modelOn} disabled={!health?.llm} onChange={(e) => setUseModel(e.target.checked)} />
            <span className={`dot ${health?.llm ? (modelOn ? "ok" : "") : "warn"}`} />
            {status}
          </label>
        </div>
      </header>

      <main className="grid">
        <section className="call panel">
          <div className="callbar">
            <div className="who">
              <div className="avatar">{(mode === "sim" ? scenario.prospect : coach.profile.firstName ?? "Prospect").slice(0, 1)}</div>
              <div>
                <div className="name">{mode === "sim" ? scenario.prospect : coach.profile.firstName ?? "Prospect"}</div>
                <div className="sub">{mode === "sim" ? scenario.blurb : "Type or speak both sides of a roleplay call."}</div>
              </div>
            </div>
            <div className="callstate">
              <span className={`live ${startedAt && !ended ? "on" : ""}`}>{ended ? "ENDED" : startedAt ? "LIVE" : "READY"}</span>
              <span className="clock mono">{fmtClock(elapsed)}</span>
            </div>
          </div>

          <Stages stage={coach.model?.stage ?? coach.fast?.stage ?? null} />

          <Transcript
            transcript={transcript}
            flagged={flaggedIds}
            focusId={focusId}
            pendingNext={mode === "sim" && playing && !done ? scenario.lines[transcript.length]?.speaker ?? null : null}
            empty={
              mode === "sim"
                ? "Press Play (or Space) to start the demo call. Coaching updates on every line."
                : "Start typing. Tab switches speaker. The mic button uses your browser's speech recognition."
            }
          />

          {mode === "sim" ? (
            <div className="controls">
              <button className="primary" onClick={() => setPlaying((p) => !p)} disabled={done || ended}>
                {playing ? "Pause" : transcript.length ? "Resume" : "Play call"}
              </button>
              <button onClick={step} disabled={done || ended || playing}>
                Next line →
              </button>
              <div className="speed">
                {[1, 2, 4].map((s) => (
                  <button key={s} className={speed === s ? "on" : ""} onClick={() => setSpeed(s)}>
                    {s}×
                  </button>
                ))}
              </div>
              <span className="grow" />
              <span className="muted mono">
                {transcript.length}/{scenario.lines.length}
              </span>
              <button onClick={reset}>Reset</button>
              <button className="danger" onClick={endCall} disabled={!transcript.length || summarizing}>
                {summarizing ? "Summarizing…" : "End & summarize"}
              </button>
            </div>
          ) : (
            <LiveInput onSend={push} onEnd={endCall} onReset={reset} canEnd={transcript.length > 0 && !summarizing} />
          )}
        </section>

        <CoachRail coach={coach} modelOn={modelOn} lastId={transcript.at(-1)?.id ?? null} onFocus={setFocusId} />
      </main>

      {(summary || summarizing) && <SummaryModal summary={summary} loading={summarizing} onClose={clearSummary} />}
    </div>
  );
}

const STAGES = ["opening", "discovery", "presentation", "objections", "close"] as const;

function Stages({ stage }: { stage: (typeof STAGES)[number] | null }) {
  const idx = stage ? STAGES.indexOf(stage) : -1;
  return (
    <ol className="stages" aria-label="Call stage">
      {STAGES.map((s, i) => (
        <li key={s} className={i === idx ? "current" : i < idx ? "past" : ""}>
          {s}
        </li>
      ))}
    </ol>
  );
}
