import { useSyncExternalStore } from 'react';

export interface TutorVoiceState {
  isSpeaking: boolean;
  activeSourceId: string | null;
  activeBcp47: string | null;
}

let voiceState: TutorVoiceState = {
  isSpeaking: false,
  activeSourceId: null,
  activeBcp47: null,
};

let playbackSessionId = 0;
let cachedVoices: SpeechSynthesisVoice[] = [];
// Keep strong module references so Chromium GC never drops active SpeechSynthesisUtterance objects mid-speech
let activeUtterance: SpeechSynthesisUtterance | null = null;
let pendingStartTimer: number | null = null;
let pendingNextChunkTimer: number | null = null;
let keepAliveInterval: number | null = null;
const listeners = new Set<() => void>();

function notifyListeners() {
  listeners.forEach((listener) => {
    try {
      listener();
    } catch {}
  });
}

function setVoiceState(next: Partial<TutorVoiceState>) {
  voiceState = { ...voiceState, ...next };
  notifyListeners();
}

function clearTimers() {
  if (typeof window === 'undefined') return;
  if (pendingStartTimer !== null) {
    window.clearTimeout(pendingStartTimer);
    pendingStartTimer = null;
  }
  if (pendingNextChunkTimer !== null) {
    window.clearTimeout(pendingNextChunkTimer);
    pendingNextChunkTimer = null;
  }
  if (keepAliveInterval !== null) {
    window.clearInterval(keepAliveInterval);
    keepAliveInterval = null;
  }
}

function refreshVoices() {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    const list = window.speechSynthesis.getVoices();
    if (Array.isArray(list) && list.length > 0) {
      cachedVoices = list;
    }
  } catch {}
}

if (typeof window !== 'undefined') {
  if ('speechSynthesis' in window) {
    refreshVoices();
    try {
      window.speechSynthesis.addEventListener?.('voiceschanged', refreshVoices);
    } catch {
      window.speechSynthesis.onvoiceschanged = refreshVoices;
    }
  }

  const handleStopEvent = () => {
    stopTutorSpeech();
  };

  window.addEventListener('studyverse:stop-tts', handleStopEvent);
  window.addEventListener('pagehide', handleStopEvent);
  window.addEventListener('beforeunload', handleStopEvent);
}

/**
 * Strip markdown formatting, code fences, brackets, emojis, and symbols,
 * and convert line breaks into natural pauses so TTS sounds like a calm human tutor.
 */
export function cleanTextForSpeech(rawText: string): string {
  if (!rawText) return '';

  let text = String(rawText);

  // Replace fenced code blocks with a gentle verbal transition or clean readable lines
  text = text.replace(/```[a-zA-Z0-9_-]*\n([\s\S]*?)```/g, (_match, codeBody) => {
    const cleanCode = String(codeBody || '')
      .replace(/\/\/.*$/gm, '')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .trim();
    if (!cleanCode) return '';
    const lines = cleanCode.split('\n').filter((l) => l.trim().length > 0);
    if (lines.length > 4) {
      return '. Code example provided on screen. ';
    }
    return `. ${lines.join('. ')}. `;
  });

  // Convert markdown links [label](url) -> label
  text = text.replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '$1');

  // Remove raw URLs
  text = text.replace(/https?:\/\/[^\s)]+/g, '');

  // Remove markdown heading markers (###, ##, #)
  text = text.replace(/^\s{0,3}#{1,6}\s+/gm, '');

  // Remove blockquote markers
  text = text.replace(/^\s*>\s*/gm, '');

  // Remove bold, italic, strikethrough, inline code ticks
  text = text
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/_([^_]+)_/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/[*_`~]/g, '');

  // Strip emojis & decorative symbols that can trip OS speech engines
  text = text.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, ' ');

  // Strip bullet symbols and list prefixes
  text = text.replace(/^\s*[-*+•▪▸◦‣✓✔✗✕⚡💡🔹🔸]+\s*/gm, '');
  text = text.replace(/[•▪▸◦‣✓✔✗✕⚡💡🔹🔸]/g, ' ');
  text = text.replace(/\s*(?:→|➜|⇒|->|=>)\s*/g, ', then ');
  text = text.replace(/\s+-\s+/g, ', ');

  // Strip brackets cleanly while keeping inner text readable
  text = text.replace(/[\[\]{}<>]/g, ' ');

  // Convert line breaks into natural pauses
  const rawLines = text
    .split(/\r?\n+/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  text = rawLines
    .map((line) => {
      if (/[.!?।:;]$/.test(line)) return line;
      return `${line}.`;
    })
    .join(' ');

  // Normalize punctuation and whitespace
  text = text
    .replace(/\s+([.,!?;:])/g, '$1')
    .replace(/\.{2,}/g, '.')
    .replace(/,\s*,+/g, ',')
    .replace(/\s{2,}/g, ' ')
    .trim();

  return text;
}

/**
 * Select the most natural-sounding available voice for the target BCP-47 locale.
 * Prioritizes Natural, Online, Google, and Microsoft voices over basic robotic voices.
 */
export function selectNaturalVoice(bcp47: string): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;

  refreshVoices();
  const voices = cachedVoices.length > 0 ? cachedVoices : window.speechSynthesis.getVoices();
  if (!voices || voices.length === 0) return null;

  const targetLower = (bcp47 || 'en-US').toLowerCase();
  const baseLang = targetLower.split('-')[0];

  const matchingVoices = voices.filter((v) => {
    const vLang = (v.lang || '').toLowerCase();
    return vLang === targetLower || vLang.startsWith(`${baseLang}-`) || vLang === baseLang;
  });

  if (matchingVoices.length === 0) {
    return null;
  }

  const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;

  const scoreVoice = (voice: SpeechSynthesisVoice): number => {
    const name = (voice.name || '').toLowerCase();
    const vLang = (voice.lang || '').toLowerCase();
    let score = 0;

    if (vLang === targetLower) score += 100;
    else if (vLang.startsWith(`${baseLang}-`) || vLang === baseLang) score += 50;

    if (name.includes('natural')) score += 45;
    if (name.includes('online') || name.includes('neural')) score += 35;
    if (name.includes('google')) score += 30;
    if (name.includes('microsoft')) score += 25;

    // Prefer local voices if browser is offline so remote cloud voices don't error
    if (isOffline) {
      if (voice.localService) score += 60;
      else score -= 50;
    } else if (!voice.localService) {
      score += 10;
    }

    if (name.includes('aria') || name.includes('jenny') || name.includes('neerja') || name.includes('swara') || name.includes('elena')) {
      score += 5;
    }

    if (name.includes('espeak') || name.includes('festival') || name.includes('mbrola') || name.includes('compact') || name.includes('robot')) {
      score -= 40;
    }

    return score;
  };

  const sorted = [...matchingVoices].sort((a, b) => scoreVoice(b) - scoreVoice(a));
  return sorted[0] || null;
}

/**
 * Split long cleaned text into short sentence-aligned chunks so speechSynthesis never stalls or cuts off.
 */
function splitIntoNaturalChunks(text: string, maxChunkLength = 160): string[] {
  if (text.length <= maxChunkLength) return [text];

  const sentences = text.match(/[^.!?।]+[.!?।]*/g) || [text];
  const chunks: string[] = [];
  let current = '';

  for (const rawSentence of sentences) {
    const sentence = rawSentence.trim();
    if (!sentence) continue;

    if ((current + ' ' + sentence).trim().length <= maxChunkLength) {
      current = (current + ' ' + sentence).trim();
    } else {
      if (current) chunks.push(current);
      if (sentence.length <= maxChunkLength) {
        current = sentence;
      } else {
        const words = sentence.split(/\s+/);
        let sub = '';
        for (const w of words) {
          if ((sub + ' ' + w).trim().length <= maxChunkLength) {
            sub = (sub + ' ' + w).trim();
          } else {
            if (sub) chunks.push(sub);
            sub = w;
          }
        }
        current = sub;
      }
    }
  }

  if (current) chunks.push(current);
  return chunks.length > 0 ? chunks : [text];
}

export function stopTutorSpeech(): void {
  playbackSessionId += 1;
  clearTimers();
  activeUtterance = null;
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {}
  }
  if (voiceState.isSpeaking || voiceState.activeSourceId !== null) {
    setVoiceState({
      isSpeaking: false,
      activeSourceId: null,
      activeBcp47: null,
    });
  }
}

export interface SpeakAsTutorOptions {
  bcp47?: string;
  sourceId?: string;
}

export function speakAsTutor(rawText: string, options: SpeakAsTutorOptions = {}): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return false;
  }

  const bcp47 = options.bcp47 || 'en-US';
  const sourceId = options.sourceId || 'global-tutor';
  const cleaned = cleanTextForSpeech(rawText);

  playbackSessionId += 1;
  const sessionId = playbackSessionId;
  clearTimers();
  activeUtterance = null;

  if (!cleaned) {
    try {
      if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
        window.speechSynthesis.cancel();
      }
    } catch {}
    setVoiceState({ isSpeaking: false, activeSourceId: null, activeBcp47: null });
    return false;
  }

  const chunks = splitIntoNaturalChunks(cleaned);

  setVoiceState({
    isSpeaking: true,
    activeSourceId: sourceId,
    activeBcp47: bcp47,
  });

  // Start Chrome keep-alive resume loop to prevent 15-second silent pauses on longer playback
  keepAliveInterval = window.setInterval(() => {
    if (sessionId !== playbackSessionId) {
      clearTimers();
      return;
    }
    try {
      if (window.speechSynthesis.paused) {
        window.speechSynthesis.resume();
      }
    } catch {}
  }, 3000);

  const finishPlayback = () => {
    if (sessionId !== playbackSessionId) return;
    clearTimers();
    activeUtterance = null;
    setVoiceState({
      isSpeaking: false,
      activeSourceId: null,
      activeBcp47: null,
    });
  };

  const speakChunk = (idx: number, fallbackLevel: 0 | 1 | 2 = 0) => {
    if (sessionId !== playbackSessionId) return;
    if (idx >= chunks.length) {
      finishPlayback();
      return;
    }

    const utterance = new SpeechSynthesisUtterance(chunks[idx]);
    activeUtterance = utterance;

    // fallbackLevel 0: best natural voice + requested bcp47
    // fallbackLevel 1: default browser voice for requested bcp47 (handles failed cloud/online voice)
    // fallbackLevel 2: system default language/voice (handles missing OS language pack)
    if (fallbackLevel === 0) {
      utterance.lang = bcp47;
      const preferredVoice = selectNaturalVoice(bcp47);
      if (preferredVoice) {
        utterance.voice = preferredVoice;
      }
    } else if (fallbackLevel === 1) {
      utterance.lang = bcp47;
    } else {
      utterance.lang = (typeof navigator !== 'undefined' && navigator.language) || 'en-US';
    }

    // Calm, patient, human tutor pacing and warm tone
    utterance.rate = 0.92;
    utterance.pitch = 0.98;
    utterance.volume = 1.0;

    let settled = false;

    utterance.onend = () => {
      if (settled || sessionId !== playbackSessionId) return;
      settled = true;
      activeUtterance = null;
      if (idx + 1 >= chunks.length) {
        finishPlayback();
      } else {
        // Brief yield between chunks avoids Chromium dropping back-to-back speak calls
        pendingNextChunkTimer = window.setTimeout(() => {
          pendingNextChunkTimer = null;
          speakChunk(idx + 1, fallbackLevel);
        }, 35);
      }
    };

    utterance.onerror = (event: SpeechSynthesisErrorEvent) => {
      if (settled || sessionId !== playbackSessionId) return;
      settled = true;
      activeUtterance = null;

      const errCode = event?.error || '';
      // If interrupted/canceled while still in the active session (Chromium cancel-race), do NOT fall back into infinite loop; retry once if fallbackLevel === 0 else stop cleanly
      if ((errCode === 'canceled' || errCode === 'interrupted') && fallbackLevel > 0) {
        finishPlayback();
        return;
      }

      if (fallbackLevel < 2) {
        pendingNextChunkTimer = window.setTimeout(() => {
          pendingNextChunkTimer = null;
          speakChunk(idx, (fallbackLevel + 1) as 1 | 2);
        }, 60);
        return;
      }

      finishPlayback();
    };

    try {
      if (window.speechSynthesis.paused) {
        window.speechSynthesis.resume();
      }
      window.speechSynthesis.speak(utterance);
    } catch {
      if (!settled && sessionId === playbackSessionId) {
        settled = true;
        if (fallbackLevel < 2) {
          speakChunk(idx, (fallbackLevel + 1) as 1 | 2);
        } else {
          finishPlayback();
        }
      }
    }
  };

  // Avoid Chromium cancel()+speak() synchronous queue race:
  // only cancel if speechSynthesis is already active/pending, and wait briefly before speaking.
  let needsCancelDelay = false;
  try {
    if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
      window.speechSynthesis.cancel();
      needsCancelDelay = true;
    }
  } catch {}

  if (needsCancelDelay) {
    pendingStartTimer = window.setTimeout(() => {
      pendingStartTimer = null;
      speakChunk(0, 0);
    }, 90);
  } else {
    speakChunk(0, 0);
  }

  return true;
}

export function subscribeTutorVoice(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getTutorVoiceSnapshot(): TutorVoiceState {
  return voiceState;
}

export function useTutorVoice(): TutorVoiceState {
  return useSyncExternalStore(
    subscribeTutorVoice,
    getTutorVoiceSnapshot,
    getTutorVoiceSnapshot
  );
}
