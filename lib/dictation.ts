export type DictationPhase = "idle" | "starting" | "listening" | "stopping";
type RecognitionResult = { isFinal: boolean; 0?: { transcript: string } };
export type RecognitionEvent = { resultIndex: number; results: ArrayLike<RecognitionResult> };
export interface DictationRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onresult: ((event: RecognitionEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
export type DictationRecognitionConstructor = new () => DictationRecognition;
export type DictationController = { start(): void; stop(): void; abort(): void };

export function dictationErrorMessage(code: string) {
  if (["not-allowed", "service-not-allowed"].includes(code)) return "Accesul la microfon a fost refuzat. Permite microfonul în setările browserului și încearcă din nou.";
  if (code === "audio-capture") return "Nu a fost găsit un microfon disponibil. Verifică microfonul și încearcă din nou.";
  if (code === "no-speech") return "Nu am detectat vorbire. Apasă din nou microfonul și vorbește în română.";
  if (["language-not-supported", "language-unavailable"].includes(code)) return "Serviciul browserului nu poate transcrie în română. Poți continua să scrii manual.";
  if (code === "network") return "Serviciul de dictare al browserului nu răspunde. Verifică legătura la internet și încearcă din nou.";
  return "Dictarea s-a oprit. Textul existent este păstrat; poți încerca din nou.";
}

/** One user-started session. Only final results are committed, once per result index. */
export function createDictationController(Recognition: DictationRecognitionConstructor, callbacks: {
  onTranscript(text: string): void;
  onPhase(phase: DictationPhase): void;
  onError(message: string): void;
}): DictationController {
  const recognition = new Recognition();
  recognition.lang = "ro-RO";
  recognition.continuous = true;
  recognition.interimResults = false;
  recognition.maxAlternatives = 1;
  const committed = new Set<number>();
  let running = false;
  let started = false;
  let stopping = false;
  let stopTimer: ReturnType<typeof setTimeout> | null = null;

  function finish() {
    if (!running) return;
    running = false;
    if (stopTimer) clearTimeout(stopTimer);
    recognition.onstart = recognition.onend = recognition.onresult = recognition.onerror = null;
    callbacks.onPhase("idle");
  }
  function abort() {
    const wasRunning = running;
    finish();
    if (wasRunning) try { recognition.abort(); } catch { /* Already disconnected. */ }
  }
  return {
    start() {
      if (started) return;
      started = running = true;
      recognition.onstart = () => { if (running && !stopping) callbacks.onPhase("listening"); };
      recognition.onend = finish;
      recognition.onerror = event => {
        if (!running) return;
        abort();
        if (event.error !== "aborted") callbacks.onError(dictationErrorMessage(event.error));
      };
      recognition.onresult = event => {
        if (!running) return;
        const fragments: string[] = [];
        for (let index = event.resultIndex; index < event.results.length; index++) {
          const result = event.results[index];
          if (!result?.isFinal || committed.has(index)) continue;
          committed.add(index);
          const text = result[0]?.transcript?.trim();
          if (text) fragments.push(text);
        }
        if (fragments.length) callbacks.onTranscript(fragments.join(" "));
      };
      callbacks.onPhase("starting");
      try { recognition.start(); }
      catch { abort(); callbacks.onError("Microfonul nu a putut porni. Verifică permisiunea browserului și încearcă din nou."); }
    },
    stop() {
      if (!running || stopping) return;
      stopping = true;
      callbacks.onPhase("stopping");
      // stop() keeps the final result; abort only if the service never ends.
      stopTimer = setTimeout(abort, 2500);
      try { recognition.stop(); } catch { abort(); }
    },
    abort,
  };
}

export function insertDictatedText(current: string, transcript: string, start: number, end = start) {
  const text = transcript.trim();
  const from = Math.max(0, Math.min(current.length, Number.isFinite(start) ? Math.trunc(start) : current.length));
  const to = Math.max(from, Math.min(current.length, Number.isFinite(end) ? Math.trunc(end) : from));
  if (!text) return { value: current, caret: from };
  const before = current.slice(0, from), after = current.slice(to);
  const left = before && !/\s$/.test(before) && !/^[,.;:!?)}\]]/.test(text) ? " " : "";
  const right = after && !/^\s|^[,.;:!?)}\]]/.test(after) ? " " : "";
  return { value: before + left + text + right + after, caret: before.length + left.length + text.length };
}
