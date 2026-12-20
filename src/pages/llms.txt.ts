import type { APIRoute } from 'astro';
import { facts } from '../lib/facts';
import { llmsTxt } from '../lib/views';

export const GET: APIRoute = () =>
  new Response(llmsTxt(facts), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
