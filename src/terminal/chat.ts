import type { MLCEngineInterface } from '@mlc-ai/web-llm';
import { facts } from '../lib/facts';
import { systemPrompt } from '../lib/views';

/**
 * In-browser models. The first four run on the GPU through WebLLM, as listed
 * in its prebuilt config. The last runs on the CPU through wllama (see cpu.ts).
 * WebLLM's weights are downloaded from Hugging Face on first use, then cached.
 * The CPU model is served from this site's own domain (the brentryan/models
 * repo on GitHub Pages, split into parts under its 100 MB file limit), so
 * phone chat works on networks that block Hugging Face.
 * /model-test compares them all.
 */
interface Model {
  id: string;
  label: string;
  download: string;
  /** URL of a GGUF file for the CPU engine (the first part, when it is split). Without it the model runs on WebLLM. */
  gguf?: string;
}
export const MODELS: Model[] = [
  { id: 'Llama-3.2-3B-Instruct-q4f16_1-MLC', label: 'Llama 3.2 3B', download: 'about 2 GB' },
  { id: 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC', label: 'Qwen2.5 1.5B', download: 'about 1 GB' },
  { id: 'Llama-3.2-1B-Instruct-q4f16_1-MLC', label: 'Llama 3.2 1B', download: 'about 0.8 GB' },
  { id: 'SmolLM2-360M-Instruct-q4f16_1-MLC', label: 'SmolLM2 360M', download: 'a few hundred MB' },
  {
    id: 'SmolLM2-360M-Instruct-Q4_K_M',
    label: 'SmolLM2 360M (CPU)',
    download: 'about 270 MB',
    gguf: 'https://brentryan.com/models/SmolLM2-360M-Instruct-Q4_K_M/SmolLM2-360M-Instruct-Q4_K_M-00001-of-00004.gguf',
  },
];
const DESKTOP_MODEL = MODELS[0];
/**
 * Phones get the small model on the CPU. On the GPU an iPhone crashed loading
 * the large model and dropped the small one as soon as it started answering.
 */
const PHONE_MODEL = MODELS[4];

/** Phones and tablets. iPads report a Mac user agent, so touch points give them away. */
export const isPhone = (userAgent: string, maxTouchPoints = 0) =>
  /Android|iPhone|iPad|iPod|Mobile/i.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);

export const pickModel = (userAgent: string, maxTouchPoints = 0) =>
  isPhone(userAgent, maxTouchPoints) ? PHONE_MODEL : DESKTOP_MODEL;

export const MODEL =
  typeof navigator === 'undefined' ? DESKTOP_MODEL : pickModel(navigator.userAgent, navigator.maxTouchPoints);

/**
 * The CPU engine is slow to read a prompt, so it gets the brief facts prompt,
 * one turn of history and a context window sized to match.
 */
const CPU_CONTEXT_WINDOW = 2048;
const CPU_HISTORY_TURNS = 1;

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
let cpu: typeof import('./cpu') | undefined;

/** The GPU engine needs WebGPU. The CPU engine only needs WebAssembly. */
export const supported = () =>
  typeof navigator !== 'undefined' && (MODEL.gguf ? typeof WebAssembly !== 'undefined' : 'gpu' in navigator);
export const loaded = () => engine !== undefined || cpu !== undefined;

/** Download (or read from cache) and start the model. The engines are only imported here. */
export async function load(
  onProgress: (text: string, fraction: number) => void,
  modelId = MODEL.id,
): Promise<void> {
  await unload();
  const gguf = MODELS.find((m) => m.id === modelId)?.gguf;
  if (gguf) {
    const mod = await import('./cpu');
    await mod.load(gguf, CPU_CONTEXT_WINDOW, onProgress);
    cpu = mod;
    return;
  }
  const { CreateWebWorkerMLCEngine } = await import('@mlc-ai/web-llm');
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
  const messages = [
    { role: 'system' as const, content: systemPrompt(facts, cpu !== undefined) },
    ...history.slice(-(cpu ? CPU_HISTORY_TURNS : HISTORY_TURNS)).flatMap((t) => [
      { role: 'user' as const, content: t.question },
      { role: 'assistant' as const, content: t.answer },
    ]),
    { role: 'user' as const, content: question.slice(0, MAX_INPUT) },
  ];
  if (cpu) return cpu.ask(messages, MAX_TOKENS, onToken);
  if (!engine) throw new Error('model not loaded');
  const stream = await engine.chat.completions.create({
    stream: true,
    stream_options: { include_usage: true },
    max_tokens: MAX_TOKENS,
    temperature: 0.2,
    messages,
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

/**
 * WebLLM's worker sends failures back as plain strings, not Error objects, so
 * reading `.message` alone prints "undefined".
 */
export const errorText = (err: unknown): string =>
  err instanceof Error ? err.message : typeof err === 'string' ? err : err == null ? '' : String(err);

/** WebLLM unloads the model when the browser takes the GPU away, and later calls fail like this. */
export const modelDropped = (reason: string): boolean => /disposed|device.*lost/i.test(reason);

export function interrupt(): void {
  cpu?.interrupt();
  engine?.interruptGenerate();
}

/** Free the model and its worker. */
export async function unload(): Promise<void> {
  await cpu?.unload();
  await engine?.unload().catch(() => {});
  worker?.terminate();
  cpu = undefined;
  engine = undefined;
  worker = undefined;
}
