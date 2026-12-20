import raw from '../../content/facts.md?raw';

export interface Job {
  company: string;
  role: string;
  dates: string;
  location?: string;
  bullets: string[];
}

export interface Project {
  slug: string;
  title: string;
  where: string;
  body: string;
}

export interface Facts {
  meta: Record<string, string>;
  summary: string;
  now: string;
  experience: Job[];
  projects: Project[];
  education: string[];
  skills: string[];
  /** The facts file without its front matter, as given to the chat model. */
  body: string;
}

const bullets = (text: string) =>
  text
    .split('\n')
    .filter((l) => l.startsWith('- '))
    .map((l) => l.slice(2).trim());

const entries = (text: string) =>
  text
    .split(/^### /m)
    .slice(1)
    .map((chunk) => {
      const [head, ...rest] = chunk.split('\n');
      return { fields: head.split('|').map((f) => f.trim()), rest: rest.join('\n').trim() };
    });

export function parseFacts(source: string): Facts {
  const match = source.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!match) throw new Error('facts.md is missing its front matter');
  const meta: Record<string, string> = {};
  for (const line of match[1].split('\n')) {
    const i = line.indexOf(':');
    if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  const body = match[2].trim();
  const sections: Record<string, string> = {};
  for (const chunk of body.split(/^## /m).slice(1)) {
    const [name, ...rest] = chunk.split('\n');
    sections[name.trim().toLowerCase()] = rest.join('\n').trim();
  }
  return {
    meta,
    summary: sections.summary ?? '',
    now: sections.now ?? '',
    experience: entries(sections.experience ?? '').map(({ fields, rest }) => ({
      company: fields[0],
      role: fields[1],
      dates: fields[2],
      location: fields[3],
      bullets: bullets(rest),
    })),
    projects: entries(sections.projects ?? '').map(({ fields, rest }) => ({
      slug: fields[0],
      title: fields[1],
      where: fields[2],
      body: rest,
    })),
    education: bullets(sections.education ?? ''),
    skills: bullets(sections.skills ?? ''),
    body,
  };
}

export const facts = parseFacts(raw);
