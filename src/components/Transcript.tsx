import { useEffect, useRef } from "react";
import type { Speaker, Utterance } from "../../shared/types";

export function Transcript(props: {
  transcript: Utterance[];
  flagged: Map<string, string>;
  focusId: string | null;
  pendingNext: Speaker | null;
  empty: string;
}) {
  const end = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    end.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [props.transcript.length]);

  useEffect(() => {
    if (!props.focusId) return;
    box.current?.querySelector(`[data-id="${props.focusId}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [props.focusId]);

  return (
    <div className="transcript" ref={box} aria-live="polite">
      {!props.transcript.length && <div className="empty">{props.empty}</div>}
      {props.transcript.map((u) => {
        const sev = props.flagged.get(u.id);
        return (
          <div
            key={u.id}
            data-id={u.id}
            className={`line ${u.speaker} ${sev ? `flag-${sev}` : ""} ${props.focusId === u.id ? "focus" : ""}`}
          >
            <span className="who">{u.speaker === "rep" ? "You" : "Prospect"}</span>
            <p>{u.text}</p>
            {sev && <span className={`flagdot ${sev}`} title="Compliance flag">!</span>}
          </div>
        );
      })}
      {props.pendingNext && (
        <div className={`line ${props.pendingNext} typing`}>
          <span className="who">{props.pendingNext === "rep" ? "You" : "Prospect"}</span>
          <p>
            <i />
            <i />
            <i />
          </p>
        </div>
      )}
      <div ref={end} />
    </div>
  );
}
