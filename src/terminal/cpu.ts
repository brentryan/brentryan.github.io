import { LoggerWithoutDebug, Wllama } from '@wllama/wllama';
import wasmUrl from '@wllama/wllama/esm/wasm/wllama.wasm?url';
// Safari cannot run the main build, so wllama swaps in this one there.
import compatWasmUrl from '@wllama/wllama-compat/wasm/wllama.wasm?url';

/**
 * Chat engine for phones: llama.cpp compiled to WebAssembly (wllama), run on
 * the CPU. Phone browsers take the GPU away from a tab that uses too much
 * graphics memory, which killed the WebGPU engine mid-answer. This module is
 * only imported when a phone loads the model.
 */

export interface Message {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

let wllama: Wllama | undefined;
let abort: AbortController | undefined;

/** Download (or read from cache) a GGUF file from Hugging Face and start it on the CPU. */
export async function load(
  source: { repo: string; quant: string },
  contextWindow: number,
  onProgress: (text: string, fraction: number) => void,
): Promise<void> {
  const next = new Wllama({ default: wasmUrl }, { logger: LoggerWithoutDebug });
  next.setCompat({ wasm: compatWasmUrl });
  await next.loadModelFromHF(source, {
    n_gpu_layers: 0,
    n_ctx: contextWindow,
    progressCallback: ({ loaded, total }) => onProgress('downloading', total ? loaded / total : 0),
  });
  wllama = next;
}

export async function ask(
  messages: Message[],
  maxTokens: number,
  onToken: (delta: string) => void,
): Promise<{ text: string; tokens: number }> {
  if (!wllama) throw new Error('model not loaded');
  abort = new AbortController();
  let text = '';
  let tokens = 0;
  try {
    const stream = await wllama.createChatCompletion({
      messages,
      max_tokens: maxTokens,
      temperature: 0.2,
      stream: true,
      abortSignal: abort.signal,
    });
    for await (const chunk of stream) {
      const delta = chunk.choices[0]?.delta?.content ?? '';
      if (delta) {
        text += delta;
        onToken(delta);
      }
      // The last chunk carries llama.cpp's timings, which count the prompt and the answer.
      const t = chunk.timings;
      if (t) tokens = t.cache_n + t.prompt_n + t.predicted_n;
    }
  } catch (err) {
    // Ctrl+C stops the answer; keep what was written so far.
    if (!abort.signal.aborted) throw err;
  }
  return { text, tokens };
}

export function interrupt(): void {
  abort?.abort();
}

export async function unload(): Promise<void> {
  await wllama?.exit().catch(() => {});
  wllama = undefined;
}
