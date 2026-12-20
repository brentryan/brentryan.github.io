import github from '../../data/github.json';
import x from '../../data/x.json';
import linkedin from '../../data/linkedin.json';

export interface ActivityItem {
  /** ISO 8601 timestamp of the real event. */
  ts: string;
  source: 'github' | 'x' | 'linkedin';
  text: string;
  url?: string;
  /** Short id, such as a commit SHA. */
  ref?: string;
}

/** Merge feeds newest first. */
export function mergeActivity(...feeds: ActivityItem[][]): ActivityItem[] {
  return feeds.flat().sort((a, b) => b.ts.localeCompare(a.ts));
}

export const activity = mergeActivity(
  github as ActivityItem[],
  x as ActivityItem[],
  linkedin as ActivityItem[],
);

/** One line per item, oldest first, the way a log file reads. */
export function activityLog(items: ActivityItem[]): string[] {
  return [...items]
    .reverse()
    .map((i) => `${i.ts} [${i.source}] ${i.text}${i.url ? ' ' + i.url : ''}`);
}

/** GitHub items in `git log` format, newest first. */
export function gitLog(items: ActivityItem[]): string[] {
  const out: string[] = [];
  for (const i of items.filter((i) => i.source === 'github')) {
    out.push(
      `commit ${i.ref ?? i.ts.replace(/\D/g, '').slice(0, 12)}`,
      'Author: Brent Ryan',
      `Date:   ${new Date(i.ts).toUTCString()}`,
      '',
      `    ${i.text}`,
      ...(i.url ? [`    ${i.url}`] : []),
      '',
    );
  }
  return out;
}
