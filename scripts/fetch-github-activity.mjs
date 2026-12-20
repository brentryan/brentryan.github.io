// Pulls public GitHub events for one user into data/github.json.
// Run by .github/workflows/activity.yml. Existing entries are kept, so the
// file holds more history than the events API returns.
import { readFile, writeFile } from 'node:fs/promises';

const USER = 'brentryan';
const FILE = new URL('../data/github.json', import.meta.url);
const KEEP = 200;

const describe = (e) => {
  const repo = e.repo.name;
  const p = e.payload;
  switch (e.type) {
    case 'PushEvent': {
      const n = p.size ?? p.commits?.length;
      const branch = p.ref?.replace('refs/heads/', '');
      return {
        text: `pushed ${n ? `${n} commit${n === 1 ? '' : 's'} ` : ''}to ${repo}${branch ? ` (${branch})` : ''}`,
        url: `https://github.com/${repo}/commits/${p.head ?? ''}`,
        ref: p.head?.slice(0, 12),
      };
    }
    case 'PullRequestEvent':
      return { text: `${p.action} pull request #${p.number} in ${repo}`, url: `https://github.com/${repo}/pull/${p.number}` };
    case 'IssuesEvent':
      return { text: `${p.action} issue #${p.issue.number} in ${repo}`, url: p.issue.html_url };
    case 'CreateEvent':
      return { text: `created ${p.ref_type}${p.ref ? ' ' + p.ref : ''} in ${repo}`, url: `https://github.com/${repo}` };
    case 'ReleaseEvent':
      return { text: `released ${p.release.tag_name} of ${repo}`, url: p.release.html_url };
    case 'ForkEvent':
      return { text: `forked ${repo}`, url: p.forkee.html_url };
    case 'WatchEvent':
      return { text: `starred ${repo}`, url: `https://github.com/${repo}` };
    default:
      return undefined;
  }
};

const res = await fetch(`https://api.github.com/users/${USER}/events/public?per_page=100`, {
  headers: {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'brentryan.com-activity',
    ...(process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}),
  },
});
if (!res.ok) throw new Error(`GitHub API returned ${res.status}`);

const fresh = (await res.json())
  .map((e) => {
    const d = describe(e);
    return d && { ts: e.created_at, source: 'github', ...d, id: e.id };
  })
  .filter(Boolean);

const old = JSON.parse(await readFile(FILE, 'utf8'));
const seen = new Set();
const merged = [...fresh, ...old]
  .filter((i) => !seen.has(i.id) && seen.add(i.id))
  .sort((a, b) => b.ts.localeCompare(a.ts))
  .slice(0, KEEP);

await writeFile(FILE, JSON.stringify(merged, null, 2) + '\n');
console.log(`${fresh.length} events fetched, ${merged.length} stored`);
