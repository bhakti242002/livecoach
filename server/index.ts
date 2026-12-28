import express from "express";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { z } from "zod";
import type { CoachEvent, NeedsProfile, Utterance } from "../shared/types.js";
import { runFastPath } from "./coach/fastpath.js";
import { llmStatus, runModelPath, summarizeWithModel } from "./coach/llm.js";
import { summarizeOffline } from "./coach/summary.js";

const app = express();
app.use(express.json({ limit: "512kb" }));

const UtteranceSchema = z.object({
  id: z.string().max(64),
  speaker: z.enum(["rep", "prospect"]),
  text: z.string().max(2000),
  at: z.number(),
});
const CoachRequest = z.object({
  transcript: z.array(UtteranceSchema).min(1).max(400),
  profile: z.record(z.string(), z.unknown()).optional(),
  useModel: z.boolean().default(true),
});

app.get("/api/health", (_req, res) => {
  res.json(llmStatus());
});

/**
 * Coach one turn. Streams NDJSON: the fast-path result goes out immediately, then the
 * model result (or error) when it lands. If the client moves on to a newer turn and
 * aborts, the in-flight model request is cancelled too, so stale coaching costs nothing.
 */
app.post("/api/coach", async (req, res) => {
  const parsed = CoachRequest.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: z.prettifyError(parsed.error) });
    return;
  }
  const transcript = parsed.data.transcript as Utterance[];
  const send = (e: CoachEvent) => res.write(JSON.stringify(e) + "\n");

  res.setHeader("Content-Type", "application/x-ndjson");
  res.setHeader("Cache-Control", "no-store");
  const fast = runFastPath(transcript, parsed.data.profile as NeedsProfile | undefined);
  send(fast);

  if (!parsed.data.useModel || !llmStatus().llm) {
    res.end();
    return;
  }
  const abort = new AbortController();
  res.on("close", () => abort.abort());
  try {
    send(await runModelPath(transcript, fast, abort.signal));
  } catch (err) {
    if (!abort.signal.aborted) send({ kind: "model_error", message: (err as Error).message });
  }
  res.end();
});

app.post("/api/summary", async (req, res) => {
  const parsed = CoachRequest.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: z.prettifyError(parsed.error) });
    return;
  }
  const transcript = parsed.data.transcript as Utterance[];
  const fast = runFastPath(transcript);
  if (parsed.data.useModel && llmStatus().llm) {
    try {
      res.json(await summarizeWithModel(transcript, fast));
      return;
    } catch (err) {
      console.warn("summary model call failed, using offline summary:", (err as Error).message);
    }
  }
  res.json(summarizeOffline(transcript, fast));
});

// Production: serve the built client.
const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../dist");
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get("/{*splat}", (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

// API_PORT, not PORT: dev tools often set PORT for the Vite server.
const port = Number(process.env.API_PORT ?? 8787);
app.listen(port, () => {
  const s = llmStatus();
  console.log(`livecoach api on http://localhost:${port}`);
  console.log(s.llm ? `model path: ${s.model}` : `model path OFF: ${s.reason}`);
});
