"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { createDictationController, insertDictatedText, type DictationController, type DictationPhase, type DictationRecognitionConstructor } from "@/lib/dictation";

type SpeechWindow = Window & { SpeechRecognition?: DictationRecognitionConstructor; webkitSpeechRecognition?: DictationRecognitionConstructor };

export function DictationButton({ textareaRef, onTextChange, onActiveChange, disabled = false }: {
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  onTextChange(update: (current: string) => string): void;
  onActiveChange(active: boolean): void;
  disabled?: boolean;
}) {
  const [supported, setSupported] = useState<boolean | null>(null);
  const [phase, setPhase] = useState<DictationPhase>("idle");
  const [error, setError] = useState("");
  const controller = useRef<DictationController | null>(null);
  const callbacks = useRef({ onTextChange, onActiveChange });
  callbacks.current = { onTextChange, onActiveChange };
  const selectionFrame = useRef<number | null>(null);
  const pendingInsertion = useRef<{ element: HTMLTextAreaElement; source: string; sourceStart: number; sourceEnd: number; value: string; caret: number } | null>(null);

  useEffect(() => {
    const speechWindow = window as SpeechWindow;
    setSupported(Boolean(speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition));
    function movedToAnotherEditor(event: FocusEvent) {
      const target = event.target as HTMLElement | null;
      if (target && target !== textareaRef.current && (target.tagName === "TEXTAREA" || target.tagName === "INPUT" || target.isContentEditable)) controller.current?.abort();
    }
    function hidden() { if (document.hidden) controller.current?.abort(); }
    document.addEventListener("focusin", movedToAnotherEditor);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      controller.current?.abort();
      controller.current = null;
      if (selectionFrame.current !== null) cancelAnimationFrame(selectionFrame.current);
      document.removeEventListener("focusin", movedToAnotherEditor);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, [textareaRef]);

  useEffect(() => { if (disabled) controller.current?.abort(); }, [disabled]);

  function toggle() {
    if (controller.current) { controller.current.stop(); return; }
    if (disabled) return;
    const speechWindow = window as SpeechWindow;
    const Recognition = speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition;
    const textarea = textareaRef.current;
    if (!Recognition || !textarea) return;
    setError("");
    pendingInsertion.current = null;
    textarea.focus({ preventScroll: true });
    try {
      let session: DictationController | null = null;
      session = createDictationController(Recognition, {
        onPhase(next) {
          // A finished older session must not clear or overwrite a newer one.
          if (session && controller.current !== session) return;
          setPhase(next);
          callbacks.current.onActiveChange(next !== "idle");
          if (next === "idle") controller.current = null;
        },
        onError: setError,
        onTranscript(text) {
          // A late browser result cannot be inserted into a newly selected editor.
          if (textareaRef.current !== textarea || !textarea.isConnected) { controller.current?.abort(); return; }
          const pending = pendingInsertion.current;
          const awaitingCommit = pending?.element === textarea && textarea.value === pending.source
            && textarea.selectionStart === pending.sourceStart && textarea.selectionEnd === pending.sourceEnd;
          const start = awaitingCommit ? pending.caret : textarea.selectionStart;
          const end = awaitingCommit ? pending.caret : textarea.selectionEnd;
          const expected = insertDictatedText(awaitingCommit ? pending.value : textarea.value, text, start, end);
          pendingInsertion.current = { element: textarea, source: awaitingCommit ? pending.source : textarea.value,
            sourceStart: textarea.selectionStart, sourceEnd: textarea.selectionEnd, ...expected };
          callbacks.current.onTextChange(current => insertDictatedText(current, text, start, end).value);
          if (selectionFrame.current !== null) cancelAnimationFrame(selectionFrame.current);
          selectionFrame.current = requestAnimationFrame(() => {
            if (textareaRef.current === textarea && textarea.isConnected && textarea.value === expected.value) textarea.setSelectionRange(expected.caret, expected.caret);
            if (pendingInsertion.current?.value === expected.value) pendingInsertion.current = null;
            selectionFrame.current = null;
          });
        },
      });
      controller.current = session;
      session.start();
    } catch { setError("Microfonul nu a putut porni. Poți continua să scrii manual."); }
  }
  const active = phase !== "idle";
  const status = phase === "starting" ? "Se pornește microfonul…" : phase === "listening" ? "Ascult… vorbește în română." : phase === "stopping" ? "Se încheie dictarea…" : supported === false ? "Browserul nu oferă dictare vocală." : "";
  return <div className="flex flex-wrap items-center gap-2">
    <button type="button" onClick={toggle} disabled={(disabled && !active) || supported !== true}
      aria-label={active ? "Oprește dictarea vocală" : "Dictează text în română"} aria-pressed={active}
      title="Dictare în română. Vocea este transcrisă de serviciul browserului, care poate folosi o conexiune online."
      className={`inline-flex h-9 items-center gap-2 rounded-xl border px-3 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${active ? "border-state-error/40 bg-state-error/10 text-state-error" : "border-ink-600 text-mist-300 hover:border-signal hover:bg-signal-soft"}`}>
      {active ? <span aria-hidden="true" className="h-2.5 w-2.5 rounded-sm bg-current" /> : <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><rect x="9" y="2" width="6" height="12" rx="3" /><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3M8 22h8" /></svg>}
      {active ? "Oprește" : "Dictează"}
    </button>
    <span role="status" aria-live="polite" className="text-xs text-mist-500">{status}</span>
    {error && <span role="alert" className="max-w-md text-xs text-state-error">{error}</span>}
  </div>;
}
