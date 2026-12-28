import { useEffect, useRef, useState } from "react";
import type { Speaker } from "../../shared/types";

// Minimal typing for the browser Web Speech API (Chrome/Edge expose it prefixed).
interface Recognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start(): void;
  stop(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onend: (() => void) | null;
}
type RecognitionCtor = new () => Recognition;
const SpeechRecognition: RecognitionCtor | undefined =
  (window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor }).SpeechRecognition ??
  (window as unknown as { webkitSpeechRecognition?: RecognitionCtor }).webkitSpeechRecognition;

export function LiveInput(props: {
  onSend: (speaker: Speaker, text: string) => void;
  onEnd: () => void;
  onReset: () => void;
  canEnd: boolean;
}) {
  const [speaker, setSpeaker] = useState<Speaker>("rep");
  const [text, setText] = useState("");
  const [listening, setListening] = useState(false);
  const rec = useRef<Recognition | null>(null);
  const speakerRef = useRef(speaker);
  speakerRef.current = speaker;

  useEffect(() => () => rec.current?.stop(), []);

  const send = () => {
    const t = text.trim();
    if (!t) return;
    props.onSend(speaker, t);
    setText("");
  };

  const toggleMic = () => {
    if (!SpeechRecognition) return;
    if (listening) {
      rec.current?.stop();
      return;
    }
    const r = new SpeechRecognition();
    r.continuous = true;
    r.interimResults = true;
    r.lang = "en-US";
    r.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i]!;
        if (res.isFinal) props.onSend(speakerRef.current, res[0].transcript.trim());
        else interim += res[0].transcript;
      }
      setText(interim);
    };
    r.onend = () => setListening(false);
    rec.current = r;
    r.start();
    setListening(true);
  };

  return (
    <div className="controls live-input">
      <div className="seg small">
        {(["rep", "prospect"] as const).map((s) => (
          <button key={s} className={speaker === s ? "on" : ""} onClick={() => setSpeaker(s)}>
            {s === "rep" ? "You" : "Prospect"}
          </button>
        ))}
      </div>
      <input
        value={text}
        placeholder={speaker === "rep" ? "What you say…" : "What the prospect says…"}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") send();
          if (e.key === "Tab") {
            e.preventDefault();
            setSpeaker((s) => (s === "rep" ? "prospect" : "rep"));
          }
        }}
        autoFocus
      />
      <button
        className={listening ? "danger" : ""}
        onClick={toggleMic}
        disabled={!SpeechRecognition}
        title={SpeechRecognition ? "Speech to text (browser)" : "Speech recognition needs Chrome or Edge"}
      >
        {listening ? "● Stop mic" : "Mic"}
      </button>
      <button className="primary" onClick={send}>
        Send
      </button>
      <button onClick={props.onReset}>Reset</button>
      <button className="danger" onClick={props.onEnd} disabled={!props.canEnd}>
        End & summarize
      </button>
    </div>
  );
}
