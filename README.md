# livecoach: a real-time AI copilot for life insurance sales calls

A working prototype of live sales coaching for virtual life insurance agents. As a call happens, livecoach:

- **whispers the next move** to the rep, based on a playbook and on Claude
- **catches compliance slips the moment they're said**: guaranteed-return language, calling a policy an "investment", coaching nondisclosure, replacement risk, false urgency
- **tracks the opening disclosures**: name, licensed agent, recorded line, reason for the call
- **builds the needs profile from the conversation** (age, dependents, income, mortgage, existing coverage, tobacco, budget) and computes a live **DIME coverage gap**
- **writes the CRM note, disposition, follow-up task and a scorecard** when the call ends

Built as a proof of work for Nohl's founding engineer role. It targets the "live sales coaching" and "AI agents that coach reps mid-call" parts of the product.

## Live demo

**https://bhakti242002.github.io/livecoach/**

Pick a scenario and press Play, or switch to Live / roleplay and run your own call. The hosted demo runs the deterministic engine entirely in your browser. It's the same TypeScript the server uses, so there's no backend to keep alive. Run it locally with an API key to add the Claude coaching pass.

## Run it

```bash
npm install
npm run dev          # api on :8787, app on http://localhost:5173
```

With no credentials it runs on the deterministic engine alone: guardrails, playbook, needs extraction and an offline summary. To turn on the Claude coaching pass:

```bash
ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
npm run dev
```

| Env var | Default | |
|---|---|---|
| `COACH_MODEL` | `claude-opus-5-6` | Set `claude-haiku-5-5` for a tighter latency budget on live calls |
| `COACH_OFFLINE` | unset | `1` forces rules-only mode |
| `API_PORT` | `8787` | |

`npm test` runs the engine tests and `npm run typecheck` checks types. `npm start` builds the client and serves everything from the API port. Every push to `main` runs the tests and redeploys the demo to GitHub Pages (`.github/workflows/pages.yml`).

**Two modes**

- **Demo call** plays a scripted call in real time. There are two scenarios: a young family buying term, and a final-expense prospect with diabetes. Each has deliberate rep mistakes for the guardrails to catch. Space plays or pauses, → steps one line.
- **Live / roleplay** lets you type both sides (Tab switches speaker) or use the mic. The mic uses the browser's speech recognition in Chrome or Edge, so you can run a practice call out loud.

## How it works

```
 utterance ──► POST /api/coach ──► NDJSON stream
                    │
                    ├─► FAST PATH (deterministic, ~1 ms) ─────────────► sent immediately
                    │     compliance rules · disclosure check · objection playbook
                    │     needs extraction · DIME coverage gap · call stage
                    │
                    └─► MODEL PATH (Claude, structured output) ───────► sent when it lands
                          sees transcript + everything the fast path knows
                          → whisper, next question, sentiment, buying signals,
                            compliance risks the rules missed, profile updates
```

**Design decisions**

- **Two paths, not one.** A rep mid-sentence can't wait for a model. The fast path puts something useful on screen within about a millisecond on every line. Claude's richer coaching replaces it when it arrives. If the model is slow, down or out of credits, the product still works.
- **Compliance is never left to the model alone.** The regex guardrails can't time out or have a bad day, and they're unit tested. The model is told what the rules already caught and adds only what they missed: a second layer, not the only one. The rules are generic and illustrative; a real deployment would load per-agency, per-state rule packs.
- **Stale coaching is cancelled.** Each new line aborts the in-flight request on the client and, through the closed connection, the Claude call on the server. You don't pay for advice about a moment that has already passed.
- **Structured outputs, validated twice.** Claude returns JSON under a JSON schema generated from zod (`output_config.format`). The server validates it with the same zod schema before it reaches the UI. Refusals and schema failures fall back to the playbook result.
- **Cache-friendly prompts.** The system prompt is byte-stable and marked `cache_control`, so every turn of every call reuses it.
- **The playbook is data.** Objection patterns and responses live in `server/coach/playbook.ts`, where they can be versioned, A/B tested and eventually scored against call outcomes.

## Layout

```
server/
  index.ts             express api: /api/health, /api/coach (NDJSON), /api/summary
  coach/compliance.ts  guardrail rules + disclosure checks
  coach/playbook.ts    objection detection + responses
  coach/needs.ts       needs extraction, DIME calculator, stage inference
  coach/fastpath.ts    combines the above into the instant result
  coach/llm.ts         Claude coaching + post-call summary (structured outputs)
  coach/summary.ts     offline summary fallback
shared/                types + demo scenarios shared by server and client
src/                   React UI (Vite)
tests/engine.test.ts   guardrail, extraction and summary tests against the demo calls
```

## What I'd build next

1. **Real telephony.** Twilio Media Streams (or Telnyx) → streaming STT with speaker diarization → the same `/api/coach` contract. The engine already works line by line, so this is mostly a transport change.
2. **Evals for the coach.** A labeled set of call snippets, covering objection type, compliance slip and the right next move, run on every prompt or model change. Track latency p50/p95 next to quality.
3. **Per-agency rule packs.** State-specific disclosures, carrier-specific language and replacement forms, loaded from the database rather than code.
4. **Close the loop with outcomes.** Join whispers to dispositions to learn which responses actually move a price objection, then rank the playbook by that.
5. **Manager view.** Live board of active calls, with critical compliance flags pushed to a manager in real time.

---

All people, the agency name and the call scripts are fictional.
