"use client";

import { isOpenRouterKey, OPENROUTER_TEXT_ONLY } from "@/lib/openRouter";
import { LoaderCircle, Mic, Square } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { chooseRecorderMimeType } from "@/lib/audio";
import { transcribeAudio } from "@/lib/geminiClient";
import type { GenerationCostReporter } from "@/lib/generationCosts";

const maxRecordingMs = 90_000;

export function DictationButton({ apiKey, model, vocabulary = [], disabled, onText, onError, onMissingKey, onGenerationCost }: {
  apiKey: string;
  model: string;
  vocabulary?: string[];
  disabled: boolean;
  onText: (text: string) => void;
  onError: (message: string) => void;
  onMissingKey?: () => void;
  onGenerationCost?: GenerationCostReporter;
}) {
  const [status, setStatus] = useState<"idle" | "recording" | "transcribing">("idle");
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const chunks = useRef<Blob[]>([]);
  const discard = useRef(false);
  const run = useRef(0);
  const timer = useRef<number | null>(null);

  function releaseMicrophone() {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
    for (const track of stream.current?.getTracks() ?? []) track.stop();
    stream.current = null;
  }

  function cancelRecording() {
    run.current += 1;
    discard.current = true;
    const active = recorder.current;
    recorder.current = null;
    if (active && active.state !== "inactive") {
      try { active.stop(); } catch { /* already stopped */ }
    }
    releaseMicrophone();
  }

  useEffect(() => () => {
    run.current += 1;
    discard.current = true;
    const active = recorder.current;
    if (active && active.state !== "inactive") {
      try { active.stop(); } catch { /* already stopped */ }
    }
    if (timer.current !== null) window.clearTimeout(timer.current);
    for (const track of stream.current?.getTracks() ?? []) track.stop();
  }, []);

  async function transcribe(blob: Blob, runId: number) {
    setStatus("transcribing");
    try {
      const transcript = await transcribeAudio({ apiKey, model, audio: blob, vocabulary, onGenerationCost });
      if (run.current === runId) onText(transcript);
    } catch {
      if (run.current === runId) onError("Speech could not be transcribed. Check the microphone recording and speech-to-text model.");
    } finally {
      if (run.current === runId) setStatus("idle");
    }
  }

  function stopRecording() {
    const active = recorder.current;
    recorder.current = null;
    if (active && active.state !== "inactive") active.stop();
  }

  async function startRecording() {
    if (!apiKey.trim()) {
      if (onMissingKey) onMissingKey();
      else onError("Add a Google AI Studio key in Settings before dictating.");
      return;
    }
    if (isOpenRouterKey(apiKey)) {
      onError(OPENROUTER_TEXT_ONLY);
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      onError("This browser does not support microphone recording.");
      return;
    }
    discard.current = false;
    const runId = ++run.current;
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (run.current !== runId) {
        releaseMicrophone();
        return;
      }
      const mimeType = chooseRecorderMimeType((type) => MediaRecorder.isTypeSupported(type));
      if (!mimeType) {
        releaseMicrophone();
        onError("This browser cannot save microphone audio in a supported format.");
        return;
      }
      chunks.current = [];
      const active = new MediaRecorder(stream.current, { mimeType });
      active.ondataavailable = (event) => {
        if (event.data.size) chunks.current.push(event.data);
      };
      active.onerror = () => {
        if (run.current === runId) {
          onError("The microphone recording failed.");
          cancelRecording();
          setStatus("idle");
        }
      };
      active.onstop = () => {
        releaseMicrophone();
        const blob = new Blob(chunks.current, { type: active.mimeType || mimeType });
        chunks.current = [];
        if (discard.current || run.current !== runId) return;
        if (!blob.size) {
          setStatus("idle");
          onError("No speech was recorded. Try speaking after the microphone indicator appears.");
          return;
        }
        void transcribe(blob, runId);
      };
      recorder.current = active;
      active.start();
      timer.current = window.setTimeout(stopRecording, maxRecordingMs);
      setStatus("recording");
    } catch (error) {
      releaseMicrophone();
      onError(error instanceof DOMException && (error.name === "NotAllowedError" || error.name === "SecurityError")
        ? "Microphone access was denied. Allow it in the browser, then try again."
        : "The microphone could not be started.");
    }
  }

  function toggle() {
    if (status === "recording") stopRecording();
    else if (status === "idle") void startRecording();
  }

  const label = status === "recording" ? "Stop recording" : status === "transcribing" ? "Transcribing speech" : "Dictate action";
  return (
    <button type="button" aria-label={label} title={label} aria-pressed={status === "recording"}
      className={`button shrink-0 rounded-xl! px-2.5! ${status === "recording" ? "border-rose-400/60! text-rose-200!" : ""}`}
      disabled={(disabled && status !== "recording") || status === "transcribing"} onClick={toggle}>
      {status === "transcribing" ? <LoaderCircle className="motion-safe:animate-spin" size={16} aria-hidden="true" />
        : status === "recording" ? <Square size={14} aria-hidden="true" />
          : <Mic size={16} aria-hidden="true" />}
      <span className="hidden min-[420px]:inline">{status === "recording" ? "Stop" : status === "transcribing" ? "Transcribing…" : "Speak"}</span>
    </button>
  );
}
