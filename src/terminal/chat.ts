import type { MLCEngineInterface } from '@mlc-ai/web-llm';
import { facts } from '../lib/facts';
import { systemPrompt } from '../lib/views';

/**
 * In-browser models, as listed in WebLLM's prebuilt config. Weights are
 * downloaded from WebLLM's Hugging Face hosting on first use, then cached.
 * The first entry is the one the terminal uses; /model-test compares them all.
 */
export const MODELS = [
  { id: 'Llama-3.2-3B-Instruct-q4f16_1-MLC', label: 'Llama 3.2 3B', download: 'about 2 GB' },
  { id: 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC', label: 'Qwen2.5 1.5B', download: 'about 1 GB' },
  { id: 'Llama-3.2-1B-Instruct-q4f16_1-MLC', label: 'Llama 3.2 1B', download: 'about 0.8 GB' },
];
export const MODEL = MODELS[0];

export const MAX_INPUT = 500;
export const MAX_TOKENS = 300;
/** Earlier question and answer pairs sent with each request. */
export const HISTORY_TURNS = 3;

export interface Turn {
  question: string;
  answer: string;
}

let engine: MLCEngineInterface | undefined;
let worker: Worker | undefined;

export const supported = () => typeof navigator !== 'undefined' && 'gpu' in navigator;
export const loaded = () => engine !== undefined;

/** Download (or read from cache) and start the model. WebLLM is only imported here. */
export async function load(
  onProgress: (text: string, fraction: number) => void,
  modelId = MODEL.id,
): Promise<void> {
  const { CreateWebWorkerMLCEngine } = await import('@mlc-ai/web-llm');
  await unload();
  worker = new Worker(new URL('./llm.worker.ts', import.meta.url), { type: 'module' });
  engine = await CreateWebWorkerMLCEngine(worker, modelId, {
    initProgressCallback: (p) => onProgress(p.text, p.progress),
  });
}

export async function ask(
  question: string,
  history: Turn[],
  onToken: (delta: string) => void,
): Promise<{ text: string; tokens: number }> {
  if (!engine) throw new Error('model not loaded');
  const stream = await engine.chat.completions.create({
    stream: true,
    stream_options: { include_usage: true },
    max_tokens: MAX_TOKENS,
    temperature: 0.2,
    messages: [
      { role: 'system', content: systemPrompt(facts) },
      ...history.slice(-HISTORY_TURNS).flatMap((t) => [
        { role: 'user' as const, content: t.question },
        { role: 'assistant' as const, content: t.answer },
      ]),
      { role: 'user', content: question.slice(0, MAX_INPUT) },
    ],
  });
  let text = '';
  let tokens = 0;
  for await (const chunk of stream) {
    const delta = chunk.choices[0]?.delta?.content ?? '';
    if (delta) {
      text += delta;
      onToken(delta);
    }
    if (chunk.usage) tokens = chunk.usage.total_tokens;
  }
  return { text, tokens };
}

export function interrupt(): void {
  engine?.interruptGenerate();
}

/** Free the model and its worker. */
export async function unload(): Promise<void> {
  await engine?.unload().catch(() => {});
  worker?.terminate();
  engine = undefined;
  worker = undefined;
}
