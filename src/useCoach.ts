import { useCallback, useEffect, useRef, useState } from "react";
import type {
  CallSummary,
  CoachEvent,
  ComplianceFlag,
  FastPathResult,
  HealthInfo,
  ModelPathResult,
  NeedsProfile,
  Utterance,
} from "../shared/types";

export interface CoachState {
  fast: FastPathResult | null;
  model: (ModelPathResult & { forId: string }) | null;
  modelPending: boolean;
  modelError: string | null;
  /** every flag seen this call, guardrail + model, keyed by id */
  flags: ComplianceFlag[];
  profile: NeedsProfile;
}

const EMPTY: CoachState = { fast: null, model: null, modelPending: false, modelError: null, flags: [], profile: {} };

/** Reads an NDJSON response and calls onEvent for each line as it arrives. */
async function readStream(res: Response, onEvent: (e: CoachEvent) => void) {
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (line) onEvent(JSON.parse(line) as CoachEvent);
    }
  }
}

export function useHealth() {
  const [health, setHealth] = useState<HealthInfo | null>(null);
  useEffect(() => {
    fetch("/api/health").then((r) => r.json()).then(setHealth).catch(() => setHealth({ llm: false, model: null, reason: "api unreachable" }));
  }, []);
  return health;
}

/**
 * Re-coaches whenever the transcript grows. A newer turn aborts the in-flight request,
 * so the rep never sees advice for a moment that has already passed.
 */
export function useCoach(transcript: Utterance[], useModel: boolean) {
  const [state, setState] = useState<CoachState>(EMPTY);
  const ctrl = useRef<AbortController | null>(null);
  const profileRef = useRef<NeedsProfile>({});

  useEffect(() => {
    if (!transcript.length) {
      ctrl.current?.abort();
      profileRef.current = {};
      setState(EMPTY);
      return;
    }
    ctrl.current?.abort();
    const ac = new AbortController();
    ctrl.current = ac;
    const forId = transcript.at(-1)!.id;
    setState((s) => ({ ...s, modelPending: useModel, modelError: null }));

    fetch("/api/coach", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ transcript, profile: profileRef.current, useModel }),
      signal: ac.signal,
    })
      .then((res) =>
        readStream(res, (e) => {
          if (ac.signal.aborted) return;
          setState((s) => {
            if (e.kind === "fast") {
              const modelFlags = s.flags.filter((f) => f.source === "model");
              const profile = { ...e.profile, ...stripUndefined(profileRef.current), ...stripUndefined(e.profile) };
              return { ...s, fast: e, flags: [...e.flags, ...modelFlags], profile };
            }
            if (e.kind === "model") {
              profileRef.current = { ...profileRef.current, ...stripUndefined(e.profile) };
              const seen = new Set(s.flags.map((f) => `${f.utteranceId}:${f.title}`));
              const fresh = e.flags.filter((f) => !seen.has(`${f.utteranceId}:${f.title}`));
              return { ...s, model: { ...e, forId }, modelPending: false, flags: [...s.flags, ...fresh], profile: { ...s.profile, ...stripUndefined(e.profile) } };
            }
            return { ...s, modelPending: false, modelError: e.message };
          });
        }),
      )
      .then(() => {
        if (!ac.signal.aborted) setState((s) => ({ ...s, modelPending: false }));
      })
      .catch((err) => {
        if (!ac.signal.aborted) setState((s) => ({ ...s, modelPending: false, modelError: String(err) }));
      });
  }, [transcript, useModel]);

  useEffect(() => () => ctrl.current?.abort(), []);
  return state;
}

function stripUndefined<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null)) as Partial<T>;
}

export function useSummary() {
  const [summary, setSummary] = useState<CallSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const run = useCallback(async (transcript: Utterance[], useModel: boolean) => {
    setLoading(true);
    try {
      const res = await fetch("/api/summary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ transcript, useModel }),
      });
      setSummary(await res.json());
    } finally {
      setLoading(false);
    }
  }, []);
  return { summary, loading, run, clear: () => setSummary(null) };
}
