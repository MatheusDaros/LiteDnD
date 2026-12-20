import { useEffect, useRef, useState } from "react";
import { bytesFromBase64, type SpeechAudioChunk } from "@/lib/audio";
import { scriptNarration, synthesizeSpeech } from "@/lib/geminiClient";
import { waitForPlaybackPermission } from "@/lib/audioPermission";
import type { GenerationCostReporter } from "@/lib/generationCosts";
import type { CharacterGender, ChatMessage, ThinkingPreference } from "@/lib/types";

export type NarrationPlayback = {
  messageId: string;
  status: "generating" | "playing" | "paused" | "failed";
  error?: string;
  position?: number;
  duration?: number;
  playbackRate?: number;
};

type SpeechRequest = {
  message: ChatMessage;
  apiKey: string;
  mechanicsModel: string;
  mechanicsThinking: ThinkingPreference;
  ttsModel: string;
  narratorVoice: string;
  characterNames: string[];
  playerName?: string;
  playerGender?: CharacterGender;
  onGenerationCost?: GenerationCostReporter;
};

const cacheLimit = 8;

function clampPosition(position: number, duration: number): number {
  return Math.min(Math.max(0, position), Math.max(0, duration - 0.05));
}

function concatenateBuffers(context: AudioContext, buffers: AudioBuffer[]): AudioBuffer {
  if (buffers.length === 1) return buffers[0];
  const channels = Math.max(...buffers.map((buffer) => buffer.numberOfChannels));
  const length = buffers.reduce((total, buffer) => total + buffer.length, 0);
  const combined = context.createBuffer(channels, length, context.sampleRate);
  for (let channel = 0; channel < channels; channel += 1) {
    const output = combined.getChannelData(channel);
    let offset = 0;
    for (const buffer of buffers) {
      const input = buffer.getChannelData(Math.min(channel, buffer.numberOfChannels - 1));
      output.set(input, offset);
      offset += buffer.length;
    }
  }
  return combined;
}

export function useNarrationSpeech() {
  const [playback, setPlayback] = useState<NarrationPlayback | null>(null);
  const run = useRef(0);
  const audioContext = useRef<AudioContext | null>(null);
  const source = useRef<AudioBufferSourceNode | null>(null);
  const buffer = useRef<AudioBuffer | null>(null);
  const startedAt = useRef(0);
  const startOffset = useRef(0);
  const resumingPlayback = useRef(false);
  const pausedPosition = useRef(0);
  const playbackRate = useRef(1);
  const cache = useRef(new Map<string, SpeechAudioChunk[]>());

  function stopSource() {
    const current = source.current;
    if (!current) return;
    source.current = null;
    current.onended = null;
    try { current.stop(); } catch { /* already stopped */ }
  }

  function closeAudio() {
    run.current += 1;
    stopSource();
    buffer.current = null;
    pausedPosition.current = 0;
    playbackRate.current = 1;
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
    stopSource();
    const context = audioContext.current;
    if (context && context.state !== "closed") void context.close().catch(() => {});
  }, []);

  const playbackMessageId = playback?.messageId;
  const playbackStatus = playback?.status;

  useEffect(() => {
    if (!playbackMessageId || (playbackStatus !== "playing" && playbackStatus !== "paused")) return;
    const interval = window.setInterval(() => {
      setPlayback((current) => {
        if (!current || current.messageId !== playbackMessageId ||
            (current.status !== "playing" && current.status !== "paused") || !buffer.current) return current;
        const context = audioContext.current;
        const duration = buffer.current.duration;
        const position = current.status === "playing" && context
          ? Math.min(duration, startOffset.current + (context.currentTime - startedAt.current) * playbackRate.current)
          : pausedPosition.current;
        if (Math.abs((current.position ?? 0) - position) < 0.05 && current.duration === duration) return current;
        return { ...current, position, duration, playbackRate: playbackRate.current };
      });
    }, 250);
    return () => window.clearInterval(interval);
  }, [playbackMessageId, playbackStatus]);

  function cacheKey(request: SpeechRequest): string {
    return JSON.stringify([
      request.message.prose,
      request.mechanicsModel,
      request.mechanicsThinking,
      request.ttsModel,
      request.narratorVoice,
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

  function currentPosition(): number {
    const audio = buffer.current;
    if (!audio) return 0;
    if (playback?.status !== "playing" || !audioContext.current) return pausedPosition.current;
    return Math.min(audio.duration, startOffset.current + (audioContext.current.currentTime - startedAt.current) * playbackRate.current);
  }

  function finishPlayback() {
    closeAudio();
    setPlayback(null);
  }

  function playFrom(position: number, messageId: string) {
    const context = audioContext.current;
    const audio = buffer.current;
    if (!context || !audio) return;
    const offset = clampPosition(position, audio.duration);
    stopSource();
    const next = context.createBufferSource();
    next.buffer = audio;
    next.playbackRate.value = playbackRate.current;
    next.connect(context.destination);
    next.onended = () => {
      if (source.current !== next) return;
      source.current = null;
      finishPlayback();
    };
    source.current = next;
    startedAt.current = context.currentTime;
    startOffset.current = offset;
    next.start(0, offset);
    setPlayback((current) => current?.messageId === messageId
      ? { ...current, status: "playing", position: offset, duration: audio.duration, playbackRate: playbackRate.current }
      : current);
  }

  async function start(request: SpeechRequest) {
    const key = cacheKey(request);
    const runId = run.current;
    const context = new AudioContext();
    audioContext.current = context;
    const resumeAttempt = context.resume();
    void resumeAttempt.catch(() => {});
    try {
      let chunks = cache.current.get(key);
      if (!chunks) {
        const segments = await scriptNarration({
          apiKey: request.apiKey, model: request.mechanicsModel, thinkingLevel: request.mechanicsThinking,
          prose: request.message.prose, characterNames: request.characterNames, playerName: request.playerName,
          onGenerationCost: request.onGenerationCost,
        });
        if (run.current !== runId) return;
        chunks = await synthesizeSpeech({
          apiKey: request.apiKey, model: request.ttsModel, segments,
          playerName: request.playerName, playerGender: request.playerGender, narratorVoice: request.narratorVoice,
          onGenerationCost: request.onGenerationCost,
        });
        if (!chunks.length) throw new Error("Google AI returned no speech audio.");
        remember(key, chunks);
      }
      if (run.current !== runId) return;

      const buffers = await Promise.all(chunks.map((chunk) => {
        const bytes = bytesFromBase64(chunk.data);
        return context.decodeAudioData(bytes.buffer.slice(0) as ArrayBuffer);
      }));
      const canPlay = await waitForPlaybackPermission(context, 400, resumeAttempt);
      if (run.current !== runId || audioContext.current !== context) {
        void context.close().catch(() => {});
        return;
      }
      buffer.current = concatenateBuffers(context, buffers);
      playbackRate.current = 1;
      pausedPosition.current = 0;
      if (!canPlay) {
        setPlayback({
          messageId: request.message.id, status: "paused", position: 0,
          duration: buffer.current.duration, playbackRate: 1,
        });
        return;
      }
      setPlayback({
        messageId: request.message.id, status: "playing", position: 0,
        duration: buffer.current.duration, playbackRate: 1,
      });
      playFrom(0, request.message.id);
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

  function seek(position: number) {
    if (!buffer.current || !playback || (playback.status !== "playing" && playback.status !== "paused")) return;
    const next = clampPosition(position, buffer.current.duration);
    if (playback.status === "paused") {
      pausedPosition.current = next;
      setPlayback({ ...playback, position: next, duration: buffer.current.duration, playbackRate: playbackRate.current });
    } else {
      playFrom(next, playback.messageId);
    }
  }

  function skip(seconds: number) {
    seek(currentPosition() + seconds);
  }

  function setRate(rate: number) {
    if (!buffer.current || !playback || (playback.status !== "playing" && playback.status !== "paused")) return;
    const position = currentPosition();
    playbackRate.current = Math.min(2, Math.max(0.5, rate));
    if (playback.status === "playing") playFrom(position, playback.messageId);
    else setPlayback({ ...playback, playbackRate: playbackRate.current });
  }

  function toggle(request: SpeechRequest) {
    const sameMessage = playback?.messageId === request.message.id;
    if (sameMessage && playback.status === "playing") {
      pausedPosition.current = currentPosition();
      stopSource();
      setPlayback({ ...playback, status: "paused", position: pausedPosition.current });
      return;
    }
    if (sameMessage && playback.status === "paused") {
      const context = audioContext.current;
      if (!context || resumingPlayback.current) return;
      resumingPlayback.current = true;
      const resumeRun = run.current;
      void waitForPlaybackPermission(context).then((canPlay) => {
        if (canPlay && run.current === resumeRun && audioContext.current === context) {
          playFrom(pausedPosition.current, playback.messageId);
        }
      }).finally(() => {
        resumingPlayback.current = false;
      });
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

  return { playback, toggle, stop, seek, skip, setRate };
}
