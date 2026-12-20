import type { MLCEngineInterface } from '@mlc-ai/web-llm';
import { facts } from '../lib/facts';
import { systemPrompt } from '../lib/views';

/**
 * In-browser models, as listed in WebLLM's prebuilt config. Weights are
 * downloaded from WebLLM's Hugging Face hosting on first use, then cached.
 * /model-test compares them all.
 */
export const MODELS = [
  { id: 'Llama-3.2-3B-Instruct-q4f16_1-MLC', label: 'Llama 3.2 3B', download: 'about 2 GB' },
  { id: 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC', label: 'Qwen2.5 1.5B', download: 'about 1 GB' },
  { id: 'Llama-3.2-1B-Instruct-q4f16_1-MLC', label: 'Llama 3.2 1B', download: 'about 0.8 GB' },
  { id: 'SmolLM2-360M-Instruct-q4f16_1-MLC', label: 'SmolLM2 360M', download: 'a few hundred MB' },
];
const DESKTOP_MODEL = MODELS[0];
/** Small enough for a phone browser tab: about 0.4 GB of GPU memory against 2.3 GB. */
const PHONE_MODEL = MODELS[3];

/** Phones and tablets. iPads report a Mac user agent, so touch points give them away. */
export const isPhone = (userAgent: string, maxTouchPoints = 0) =>
  /Android|iPhone|iPad|iPod|Mobile/i.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);

/** The larger model crashes phone browsers when it loads, so phones get the small one. */
export const pickModel = (userAgent: string, maxTouchPoints = 0) =>
  isPhone(userAgent, maxTouchPoints) ? PHONE_MODEL : DESKTOP_MODEL;

export const MODEL =
  typeof navigator === 'undefined' ? DESKTOP_MODEL : pickModel(navigator.userAgent, navigator.maxTouchPoints);

/**
 * Phone browsers drop the model mid-answer when the tab runs out of GPU memory
 * ("Object has already been disposed"). Half the context window and a brief
 * facts prompt cut what an answer needs.
 */
const LITE = MODEL === PHONE_MODEL;
const LITE_CONTEXT_WINDOW = 2048;

/**
 * Models served from this site's own domain (the brentryan/models repo on
 * GitHub Pages) instead of Hugging Face, which some networks block.
 */
export const SELF_HOSTED: Record<string, string> = {
  [PHONE_MODEL.id]: `https://brentryan.com/models/${PHONE_MODEL.id}`,
};

export const MAX_INPUT = 500;
export const MAX_TOKENS = 300;
/** Earlier question and answer pairs sent with each request. */
export const HISTORY_TURNS = LITE ? 1 : 3;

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
  const { CreateWebWorkerMLCEngine, prebuiltAppConfig } = await import('@mlc-ai/web-llm');
  await unload();
  worker = new Worker(new URL('./llm.worker.ts', import.meta.url), { type: 'module' });
  engine = await CreateWebWorkerMLCEngine(
    worker,
    modelId,
    {
      initProgressCallback: (p) => onProgress(p.text, p.progress),
      appConfig: {
        ...prebuiltAppConfig,
        model_list: prebuiltAppConfig.model_list.map((m) =>
          m.model_id in SELF_HOSTED ? { ...m, model: SELF_HOSTED[m.model_id] } : m,
        ),
      },
    },
    LITE ? { context_window_size: LITE_CONTEXT_WINDOW } : undefined,
  );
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
      { role: 'system', content: systemPrompt(facts, LITE) },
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

/**
 * WebLLM's worker sends failures back as plain strings, not Error objects, so
 * reading `.message` alone prints "undefined".
 */
export const errorText = (err: unknown): string =>
  err instanceof Error ? err.message : typeof err === 'string' ? err : err == null ? '' : String(err);

/** WebLLM unloads the model when the browser takes the GPU away, and later calls fail like this. */
export const modelDropped = (reason: string): boolean => /disposed|device.*lost/i.test(reason);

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
