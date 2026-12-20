import type { APIRoute } from 'astro';
import { facts } from '../lib/facts';
import { resumeText } from '../lib/views';

export const GET: APIRoute = () =>
  new Response(resumeText(facts), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
