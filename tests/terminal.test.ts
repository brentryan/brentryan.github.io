import { describe, expect, it } from 'vitest';
import { facts } from '../src/lib/facts';
import { activityLog, gitLog, mergeActivity, type ActivityItem } from '../src/lib/activity';
import { buildFs, completePath, lookup, resolvePath } from '../src/lib/fs';
import { complete, run, type Ctx } from '../src/terminal/commands';
import { chatOff, errorText, isPhone, modelDropped, pickModel } from '../src/terminal/chat';

const items: ActivityItem[] = [
  { ts: '2026-12-02T10:00:00Z', source: 'github', text: 'pushed 2 commits to a/b', ref: 'abc123' },
  { ts: '2026-12-03T10:00:00Z', source: 'linkedin', text: 'posted about architecture' },
  { ts: '2026-12-01T10:00:00Z', source: 'x', text: 'posted a note' },
];
const activity = mergeActivity(items);
const ctx = (cwd = '/'): Ctx => ({ cwd, root: buildFs(facts, activityLog(activity)), facts, activity, history: ['ls'], chat: true });
const out = (input: string, c = ctx()) => run(input, c).lines.map((l) => l.text).join('\n');

describe('fake filesystem', () => {
  it('resolves relative, parent and home paths', () => {
    expect(resolvePath('/career', '..')).toBe('/');
    expect(resolvePath('/career', '../projects')).toBe('/projects');
    expect(resolvePath('/career', '~')).toBe('/');
    expect(resolvePath('/', '../..')).toBe('/');
    expect(resolvePath('/', './career/')).toBe('/career');
  });

  it('builds career and project files from the facts', () => {
    const root = ctx().root;
    const career = lookup(root, '/career');
    expect(career?.type === 'dir' && Object.keys(career.children).length).toBe(facts.experience.length);
    expect(lookup(root, '/projects/zsaas.md')?.type).toBe('file');
    expect(lookup(root, '/nope')).toBeUndefined();
  });

  it('completes paths', () => {
    const root = ctx().root;
    expect(completePath(root, '/', 'car')).toEqual(['career/']);
    expect(completePath(root, '/', 'projects/zs')).toEqual(['projects/zsaas.md']);
  });
});

describe('commands', () => {
  it('lists commands in /help', () => {
    expect(out('/help')).toContain('./defend');
  });

  it('does not offer chat where it is off', () => {
    const off: Ctx = { ...ctx(), chat: false, root: buildFs(facts, [], false) };
    expect(out('/help')).toContain('chat model');
    expect(out('/help', off)).not.toContain('chat model');
    expect(out('cat README.md')).toContain('ask a question');
    expect(out('cat README.md', off)).not.toContain('question');
  });

  it('ls, cd and cat walk the filesystem', () => {
    expect(out('ls')).toContain('career/');
    expect(run('cd career', ctx()).cwd).toBe('/career');
    expect(out('cd nope')).toContain('No such file');
    expect(out('cat now.md')).toContain('brentryan.com');
    expect(out('cat career')).toContain('Is a directory');
    expect(out('ls -la projects')).toContain('zsaas.md');
  });

  it('shows the resume, the man page and /now', () => {
    expect(out('/resume')).toContain('EXPERIENCE');
    expect(run('/resume', ctx()).lines.at(-1)?.href).toBe('/resume.txt');
    expect(out('man brent')).toContain('SYNOPSIS');
    expect(out('man ls')).toContain('No manual entry');
    expect(out('/now')).toBe(facts.now);
  });

  it('opens profiles', () => {
    expect(run('/github', ctx()).open).toBe(facts.meta.github);
    expect(run('/linkedin', ctx()).open).toBe(facts.meta.linkedin);
    expect(run('/twitter', ctx()).open).toBe(facts.meta.x);
  });

  it('merges activity by timestamp and shows real timestamps', () => {
    expect(activity.map((i) => i.source)).toEqual(['linkedin', 'github', 'x']);
    const tail = run('tail -f activity.log', ctx());
    expect(tail.follow).toBe(true);
    expect(tail.lines[0].text).toBe('2026-12-01T10:00:00Z [x] posted a note');
    expect(out('git log')).toContain('commit abc123');
    expect(gitLog(activity).join('\n')).not.toContain('linkedin');
  });

  it('runs the game, clear and easter eggs', () => {
    expect(run('./defend', ctx()).game).toBe(true);
    expect(run('clear', ctx()).clear).toBe(true);
    expect(out('sudo rm -rf /')).toContain('sudoers');
    expect(out('whoami')).toContain('visitor');
  });

  it('sends anything else to the chat', () => {
    expect(run('What did you build at Zynga?', ctx()).chat).toBe('What did you build at Zynga?');
    expect(run('   ', ctx()).chat).toBeUndefined();
  });

  it('tab-completes commands and file names', () => {
    expect(complete('/re', ctx())).toEqual(['/resume']);
    expect(complete('cat no', ctx())).toEqual(['cat now.md']);
    expect(complete('cd ca', ctx())).toEqual(['cd career/']);
    expect(complete('man b', ctx())).toEqual(['man brent']);
  });
});

describe('chat model selection', () => {
  const iphone =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
  const android =
    'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
  const mac =
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
  const windows = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

  it('treats phones and tablets as phones, including iPads with a Mac user agent', () => {
    expect(isPhone(iphone, 5)).toBe(true);
    expect(isPhone(android, 5)).toBe(true);
    expect(isPhone(mac, 5)).toBe(true);
    expect(isPhone(mac, 0)).toBe(false);
    expect(isPhone(windows, 0)).toBe(false);
  });

  it('turns chat off on phones and tablets only', () => {
    expect(chatOff(iphone, 5)).toBe(true);
    expect(chatOff(android, 5)).toBe(true);
    expect(chatOff(mac, 5)).toBe(true);
    expect(chatOff(mac, 0)).toBe(false);
    expect(chatOff(windows, 10)).toBe(false);
  });

  it('gives phones the small model and desktops the large one', () => {
    expect(pickModel(iphone, 5).id).toBe('SmolLM2-360M-Instruct-Q4_K_M');
    expect(pickModel(android, 5).id).toBe('SmolLM2-360M-Instruct-Q4_K_M');
    expect(pickModel(mac, 0).id).toBe('SmolLM2-1.7B-Instruct-q4f16_1-MLC');
    expect(pickModel(windows, 10).id).toBe('SmolLM2-1.7B-Instruct-q4f16_1-MLC');
    // The desktop model is served from the site's own domain, not Hugging Face.
    expect(pickModel(mac, 0).selfHosted).toBe('https://brentryan.com/models/SmolLM2-1.7B-Instruct-q4f16_1-MLC');
  });
});

describe('chat error text', () => {
  it('reads Error objects and the plain strings the WebLLM worker sends', () => {
    expect(errorText(new Error('boom'))).toBe('boom');
    expect(errorText('ContextWindowSizeExceededError: too long')).toBe('ContextWindowSizeExceededError: too long');
    expect(errorText(undefined)).toBe('');
  });

  it('recognises a model the browser dropped', () => {
    expect(modelDropped('Object has already been disposed')).toBe(true);
    expect(modelDropped('The WebGPU device was lost')).toBe(true);
    expect(modelDropped('Failed to fetch')).toBe(false);
  });
});
