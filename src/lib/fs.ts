import type { Facts } from './facts';
import { manPage, resumeText, wrap } from './views';

export type FsNode =
  | { type: 'dir'; children: Record<string, FsNode> }
  | { type: 'file'; content: string; exec?: boolean };

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

const file = (content: string, exec = false): FsNode => ({ type: 'file', content, exec });

/** The fake home directory, generated from the facts file. */
export function buildFs(f: Facts, activityLines: string[], chat = true): FsNode {
  const career: Record<string, FsNode> = {};
  for (const j of f.experience) {
    const year = j.dates.match(/\d{4}/)?.[0] ?? '0000';
    const name = `${year}-${slug(j.company.split(/[,/]/)[0])}-${slug(j.role)}.md`;
    career[name] = file(
      [
        `# ${j.role}, ${j.company}`,
        `${j.dates}${j.location ? ' | ' + j.location : ''}`,
        '',
        ...j.bullets.map((b) => wrap(b, 78, '  ', '- ')),
      ].join('\n'),
    );
  }
  const projects: Record<string, FsNode> = {};
  for (const p of f.projects) {
    projects[`${p.slug}.md`] = file([`# ${p.title} (${p.where})`, '', wrap(p.body)].join('\n'));
  }
  return {
    type: 'dir',
    children: {
      'README.md': file(
        [
          `# ${f.meta.name}`,
          `${f.meta.title} at ${f.meta.employer} | ${f.meta.location}`,
          '',
          wrap(f.summary),
          '',
          chat
            ? 'Try: ls career, cat now.md, man brent, ./defend, or just ask a question.'
            : 'Try: ls career, cat now.md, man brent, or ./defend.',
        ].join('\n'),
      ),
      'now.md': file(wrap(f.now)),
      'resume.txt': file(resumeText(f)),
      'brent.1': file(manPage(f)),
      'activity.log': file(activityLines.join('\n') || '(no activity yet)'),
      defend: file('Binary file. Run it with ./defend', true),
      career: { type: 'dir', children: career },
      projects: { type: 'dir', children: projects },
    },
  };
}

/** Resolve a path against the current directory. The home directory is the root. */
export function resolvePath(cwd: string, path: string): string {
  const start = path.startsWith('/') || path.startsWith('~') ? [] : cwd.split('/').filter(Boolean);
  const parts = path.replace(/^~/, '').split('/').filter(Boolean);
  for (const p of parts) {
    if (p === '.') continue;
    if (p === '..') start.pop();
    else start.push(p);
  }
  return '/' + start.join('/');
}

export function lookup(root: FsNode, abs: string): FsNode | undefined {
  let node: FsNode | undefined = root;
  for (const part of abs.split('/').filter(Boolean)) {
    if (!node || node.type !== 'dir') return undefined;
    node = node.children[part];
  }
  return node;
}

export const showPath = (abs: string) => (abs === '/' ? '~' : '~' + abs);

/** Names that complete a partial path, with a trailing slash on directories. */
export function completePath(root: FsNode, cwd: string, partial: string): string[] {
  const cut = partial.lastIndexOf('/');
  const dirPart = cut >= 0 ? partial.slice(0, cut + 1) : '';
  const namePart = cut >= 0 ? partial.slice(cut + 1) : partial;
  const dir = lookup(root, resolvePath(cwd, dirPart || '.'));
  if (!dir || dir.type !== 'dir') return [];
  return Object.entries(dir.children)
    .filter(([name]) => name.startsWith(namePart))
    .map(([name, node]) => dirPart + name + (node.type === 'dir' ? '/' : ''))
    .sort();
}
