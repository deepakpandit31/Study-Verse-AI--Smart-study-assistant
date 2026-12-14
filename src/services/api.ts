/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface ApiResponse<T = any> {
  success: boolean;
  data?: T;
  reply?: string;
  result?: string;
  interviewData?: any;
  error?: string;
}

interface RequestOptions {
  retries?: number;
  backoffMs?: number;
  headers?: Record<string, string>;
}

const LANGUAGE_NAMES: Record<string, { bcp47: string; languageName: string }> = {
  en: { bcp47: 'en-US', languageName: 'English' },
  'en-IN': { bcp47: 'en-IN', languageName: 'English (India)' },
  hi: { bcp47: 'hi-IN', languageName: 'Hindi (Devanagari script)' },
};

function withActiveLanguage(body: any): any {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return body;
  try {
    const lang = localStorage.getItem('studyverse_language') || 'en';
    const meta = LANGUAGE_NAMES[lang] || LANGUAGE_NAMES.en;
    return {
      language: body.language || lang,
      bcp47: body.bcp47 || localStorage.getItem('studyverse_bcp47') || meta.bcp47,
      languageName: body.languageName || meta.languageName,
      ...body,
    };
  } catch {
    return body;
  }
}

/**
 * Centralized API service with exponential backoff, jitter, and error normalization.
 */
export async function apiPost<T = any>(
  endpoint: string,
  body: any,
  options: RequestOptions = {}
): Promise<ApiResponse<T>> {
  const { retries = 3, backoffMs = 1000, headers = {} } = options;
  const payloadBody = withActiveLanguage(body);

  let attempt = 0;
  let lastError: any = null;

  while (attempt < retries) {
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...headers,
        },
        body: JSON.stringify(payloadBody),
      });

      const data = await res.json();

      if (!res.ok || data.success === false) {
        const errorMsg = data.error || `Server responded with status ${res.status}`;
        
        // Handle 503 Service Unavailable or Rate limits (429) with retry
        if (res.status === 503 || res.status === 429 || errorMsg.includes('503') || errorMsg.includes('UNAVAILABLE') || errorMsg.includes('high demand')) {
          throw new Error(errorMsg);
        }

        return {
          success: false,
          error: errorMsg,
        };
      }

      return data;
    } catch (err: any) {
      lastError = err;
      attempt++;
      if (attempt >= retries) {
        break;
      }
      // Exponential backoff with jitter
      const jitter = Math.random() * 200;
      const delay = backoffMs * Math.pow(2, attempt - 1) + jitter;
      console.warn(`API request to ${endpoint} failed (attempt ${attempt}/${retries}). Retrying in ${Math.round(delay)}ms...`, err);
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }

  return {
    success: false,
    error: lastError?.message || 'Network connection failed or service unavailable after multiple retries.',
  };
}

export interface StreamEvent<T = any> {
  type: 'start' | 'chunk' | 'status' | 'complete' | 'error';
  text?: string;
  stage?: string;
  message?: string;
  progress?: number;
  data?: T;
  error?: string;
}

/**
 * Streaming API client for Server-Sent Events (SSE) and progressive JSON generation.
 */
export async function apiStreamPost<T = any>(
  endpoint: string,
  body: any,
  onEvent: (event: StreamEvent<T>) => void,
  options: { headers?: Record<string, string>; signal?: AbortSignal } = {}
): Promise<ApiResponse<T>> {
  try {
    const payloadBody = withActiveLanguage(body);
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'text/event-stream, application/json',
        ...(options.headers || {}),
      },
      body: JSON.stringify(payloadBody),
      signal: options.signal,
    });

    if (!res.ok) {
      let errText = `Server responded with status ${res.status}`;
      try {
        const errJson = await res.json();
        if (errJson.error) errText = errJson.error;
      } catch (_) {}
      throw new Error(errText);
    }

    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('text/event-stream') || !res.body) {
      // Non-streaming fallback
      const data = await res.json();
      if (data.data) {
        onEvent({ type: 'complete', data: data.data, progress: 100 });
      }
      return data;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let finalData: T | undefined = undefined;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || !trimmed.startsWith('data:')) continue;
        const payload = trimmed.replace(/^data:\s*/, '').trim();
        if (payload === '[DONE]') {
          break;
        }
        try {
          const parsed = JSON.parse(payload) as StreamEvent<T>;
          if (parsed.data) {
            finalData = parsed.data;
          }
          onEvent(parsed);
        } catch (_) {
          onEvent({ type: 'chunk', text: payload });
        }
      }
    }

    if (buffer.trim().startsWith('data:')) {
      const payload = buffer.trim().replace(/^data:\s*/, '').trim();
      if (payload !== '[DONE]') {
        try {
          const parsed = JSON.parse(payload) as StreamEvent<T>;
          if (parsed.data) finalData = parsed.data;
          onEvent(parsed);
        } catch (_) {
          onEvent({ type: 'chunk', text: payload });
        }
      }
    }

    return {
      success: true,
      data: finalData,
    };
  } catch (err: any) {
    onEvent({ type: 'error', error: err?.message || 'Streaming failed' });
    return {
      success: false,
      error: err?.message || 'Streaming request failed.',
    };
  }
}
