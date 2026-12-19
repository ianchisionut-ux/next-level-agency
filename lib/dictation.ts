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

/**
 * One user-started session.
 * WebKit (every iPhone browser) often never marks a result final in continuous mode, and can hang without
 * firing any event. So interim text is kept per result index and committed when the session ends, the start
 * has a watchdog, and Stop ends the session in the UI at once instead of waiting for the browser.
 */
export function createDictationController(Recognition: DictationRecognitionConstructor, callbacks: {
  onTranscript(text: string): void;
  onPhase(phase: DictationPhase): void;
  onError(message: string): void;
}, options: { startTimeoutMs?: number; releaseTimeoutMs?: number } = {}): DictationController {
  const recognition = new Recognition();
  recognition.lang = "ro-RO";
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.maxAlternatives = 1;
  const committed = new Set<number>();
  const pending = new Map<number, string>();
  let running = false;
  let started = false;
  let startTimer: ReturnType<typeof setTimeout> | null = null;

  function commit(fragments: string[]) {
    const text = fragments.filter(Boolean).join(" ");
    if (text) callbacks.onTranscript(text);
  }
  function flushPending() {
    const fragments = [...pending.entries()].sort(([a], [b]) => a - b).map(([index, text]) => { committed.add(index); return text; });
    pending.clear();
    commit(fragments);
  }
  /** Ends the session in the UI exactly once. `keepText` commits words the browser never marked final. */
  function finish(keepText: boolean) {
    if (!running) return false;
    running = false;
    if (startTimer) clearTimeout(startTimer);
    recognition.onstart = recognition.onend = recognition.onresult = recognition.onerror = null;
    if (keepText) flushPending(); else pending.clear();
    callbacks.onPhase("idle");
    return true;
  }
  function release(graceful: boolean) {
    if (graceful) {
      try { recognition.stop(); } catch { /* Already stopped. */ }
      // WebKit may ignore stop(); abort so the microphone is handed back.
      setTimeout(() => { try { recognition.abort(); } catch { /* Already stopped. */ } }, options.releaseTimeoutMs ?? 1000);
    } else {
      try { recognition.abort(); } catch { /* Already stopped. */ }
    }
  }
  function abort() { if (finish(false)) release(false); }
  return {
    start() {
      if (started) return;
      started = running = true;
      recognition.onstart = () => {
        if (!running) return;
        if (startTimer) { clearTimeout(startTimer); startTimer = null; }
        callbacks.onPhase("listening");
      };
      recognition.onend = () => { finish(true); };
      recognition.onerror = event => {
        if (!running) return;
        // no-speech after words were heard still keeps those words.
        const keep = event.error === "no-speech";
        if (finish(keep)) release(false);
        if (event.error !== "aborted" && !(keep && committed.size)) callbacks.onError(dictationErrorMessage(event.error));
      };
      recognition.onresult = event => {
        if (!running) return;
        const fragments: string[] = [];
        for (let index = event.resultIndex; index < event.results.length; index++) {
          const result = event.results[index];
          if (!result || committed.has(index)) continue;
          const text = result[0]?.transcript?.trim() ?? "";
          if (!result.isFinal) { if (text) pending.set(index, text); else pending.delete(index); continue; }
          committed.add(index);
          pending.delete(index);
          if (text) fragments.push(text);
        }
        commit(fragments);
      };
      callbacks.onPhase("starting");
      startTimer = setTimeout(() => {
        if (finish(false)) release(false);
        callbacks.onError("Microfonul nu a pornit. Închide alte aplicații care folosesc microfonul, reîncarcă pagina și încearcă din nou.");
      }, options.startTimeoutMs ?? 12000);
      try { recognition.start(); }
      catch { abort(); callbacks.onError("Microfonul nu a putut porni. Verifică permisiunea browserului și încearcă din nou."); }
    },
    stop() {
      if (finish(true)) release(true);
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
