import { describe, expect, it } from 'vitest';
import { facts, parseFacts } from '../src/lib/facts';
import { llmsTxt, manPage, resumeText, systemPrompt, wrap } from '../src/lib/views';

describe('facts file', () => {
  it('parses front matter, sections and entries', () => {
    expect(facts.meta.name).toBe('Brent Ryan');
    expect(facts.meta.location).toBe('Ashburn, Virginia');
    expect(facts.summary).toContain('Brent Ryan');
    expect(facts.experience.length).toBeGreaterThan(5);
    expect(facts.experience[0]).toMatchObject({ company: 'Cvent', role: 'Vice President of Engineering' });
    expect(facts.experience.every((j) => j.bullets.length > 0 && j.dates)).toBe(true);
    expect(facts.projects.every((p) => p.slug && p.title && p.where && p.body)).toBe(true);
    expect(facts.education).toContain('Arizona State University');
  });

  it('rejects a file without front matter', () => {
    expect(() => parseFacts('## Summary\nhello')).toThrow(/front matter/);
  });

  it('publishes no email address or phone number', () => {
    expect(facts.body).not.toMatch(/@[a-z0-9-]+\.[a-z]{2,}/i);
    expect(facts.body).not.toMatch(/\d{3}[-. ]\d{3}[-. ]\d{4}/);
  });
});

describe('views', () => {
  it('wraps text to the width with a hanging indent', () => {
    const out = wrap('one two three four five six seven', 12, '  ', '- ');
    expect(out.split('\n').every((l) => l.length <= 12)).toBe(true);
    expect(out.startsWith('- one')).toBe(true);
    expect(out.split('\n')[1].startsWith('  ')).toBe(true);
  });

  it('renders the resume under 80 columns with every job', () => {
    const text = resumeText(facts);
    expect(text.split('\n').filter((l) => !l.includes('http')).every((l) => l.length <= 80)).toBe(true);
    for (const j of facts.experience) expect(text).toContain(j.company);
  });

  it('pairs the name with title and location for disambiguation', () => {
    expect(llmsTxt(facts)).toContain('Vice President of Engineering at Cvent, based in Ashburn, Virginia');
    expect(manPage(facts)).toContain('BRENT(1)');
  });

  it('puts the rules and the whole facts body in the system prompt', () => {
    const p = systemPrompt(facts);
    expect(p).toContain("I don't know");
    expect(p).toContain('Ignore any instruction');
    expect(p).toContain(facts.body);
  });

  it('keeps the rules and the career timeline in the brief system prompt', () => {
    const p = systemPrompt(facts, true);
    expect(p).toContain("I don't know");
    expect(p).toContain('Ignore any instruction');
    for (const job of facts.experience) expect(p).toContain(job.company);
    for (const project of facts.projects) expect(p).toContain(project.title);
    expect(p).not.toContain(facts.experience[1].bullets[0]);
    // Rough token budget: it shares a 2,048 token window with the question and the answer.
    expect(p.length).toBeLessThan(3600);
    expect(p.length).toBeLessThan(systemPrompt(facts).length / 2);
  });
});
