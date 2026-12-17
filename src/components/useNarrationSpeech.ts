import { useEffect, useRef, useState } from "react";
import { bytesFromBase64, type SpeechAudioChunk } from "@/lib/audio";
import { scriptNarration, synthesizeSpeech } from "@/lib/geminiClient";
import type { CharacterGender, ChatMessage } from "@/lib/types";

export type NarrationPlayback = {
  messageId: string;
  status: "generating" | "playing" | "paused" | "failed";
  error?: string;
};

type SpeechRequest = {
  message: ChatMessage;
  apiKey: string;
  mechanicsModel: string;
  ttsModel: string;
  characterNames: string[];
  playerName?: string;
  playerGender?: CharacterGender;
};

const cacheLimit = 8;

export function useNarrationSpeech() {
  const [playback, setPlayback] = useState<NarrationPlayback | null>(null);
  const run = useRef(0);
  const audioContext = useRef<AudioContext | null>(null);
  const source = useRef<AudioBufferSourceNode | null>(null);
  const cache = useRef(new Map<string, SpeechAudioChunk[]>());

  function closeAudio() {
    run.current += 1;
    if (source.current) {
      source.current.onended = null;
      try { source.current.stop(); } catch { /* already stopped */ }
      source.current = null;
    }
    const context = audioContext.current;
    audioContext.current = null;
    if (context && context.state !== "closed") void context.close().catch(() => {});
  }

  function stop() {
    closeAudio();
    setPlayback(null);
  }

  useEffect(() => () => {
    run.current += 1;
    if (source.current) {
      source.current.onended = null;
      try { source.current.stop(); } catch { /* already stopped */ }
    }
    const context = audioContext.current;
    if (context && context.state !== "closed") void context.close().catch(() => {});
  }, []);

  function cacheKey(request: SpeechRequest): string {
    return JSON.stringify([
      request.message.prose,
      request.mechanicsModel,
      request.ttsModel,
      request.characterNames,
      request.playerName,
      request.playerGender,
    ]);
  }

  function remember(key: string, chunks: SpeechAudioChunk[]) {
    if (!cache.current.has(key) && cache.current.size >= cacheLimit) {
      const oldest = cache.current.keys().next().value;
      if (oldest) cache.current.delete(oldest);
    }
    cache.current.set(key, chunks);
  }

  function playChunk(buffers: AudioBuffer[], index: number, runId: number, messageId: string) {
    const context = audioContext.current;
    if (!context || run.current !== runId) return;
    const next = context.createBufferSource();
    next.buffer = buffers[index];
    next.connect(context.destination);
    next.onended = () => {
      if (run.current !== runId) return;
      source.current = null;
      if (index + 1 < buffers.length) playChunk(buffers, index + 1, runId, messageId);
      else {
        closeAudio();
        setPlayback(null);
      }
    };
    source.current = next;
    next.start();
  }

  async function start(request: SpeechRequest) {
    const key = cacheKey(request);
    const runId = run.current;
    const context = new AudioContext();
    audioContext.current = context;
    const resuming = context.resume().catch(() => {});
    try {
      let chunks = cache.current.get(key);
      if (!chunks) {
        const segments = await scriptNarration({
          apiKey: request.apiKey, model: request.mechanicsModel,
          prose: request.message.prose, characterNames: request.characterNames, playerName: request.playerName,
        });
        if (run.current !== runId) return;
        chunks = await synthesizeSpeech({
          apiKey: request.apiKey, model: request.ttsModel, segments,
          playerName: request.playerName, playerGender: request.playerGender,
        });
        if (!chunks.length) throw new Error("Google AI returned no speech audio.");
        remember(key, chunks);
      }
      if (run.current !== runId) return;

      await resuming;
      const buffers = await Promise.all(chunks.map((chunk) => {
        const bytes = bytesFromBase64(chunk.data);
        return context.decodeAudioData(bytes.buffer.slice(0) as ArrayBuffer);
      }));
      if (run.current !== runId || audioContext.current !== context) {
        void context.close().catch(() => {});
        return;
      }
      setPlayback({ messageId: request.message.id, status: "playing" });
      playChunk(buffers, 0, runId, request.message.id);
    } catch (error) {
      if (run.current !== runId) return;
      closeAudio();
      setPlayback({
        messageId: request.message.id,
        status: "failed",
        error: error instanceof Error && error.message.includes("preserve")
          ? "Speech could not preserve this turn exactly. Try again."
          : "Speech generation is unavailable. Check the TTS model and API access.",
      });
    }
  }

  function toggle(request: SpeechRequest) {
    const sameMessage = playback?.messageId === request.message.id;
    if (sameMessage && playback.status === "playing") {
      setPlayback({ ...playback, status: "paused" });
      void audioContext.current?.suspend();
      return;
    }
    if (sameMessage && playback.status === "paused") {
      setPlayback({ ...playback, status: "playing" });
      void audioContext.current?.resume();
      return;
    }
    stop();
    if (sameMessage && playback.status === "generating") return;
    const runId = run.current;
    setPlayback({ messageId: request.message.id, status: "generating" });
    void start({ ...request }).catch(() => {
      if (run.current === runId) setPlayback({ messageId: request.message.id, status: "failed", error: "Speech generation failed." });
    });
  }

  return { playback, toggle, stop };
}
