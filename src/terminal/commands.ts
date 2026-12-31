import type { Facts } from '../lib/facts';
import type { ActivityItem } from '../lib/activity';
import { activityLog, gitLog } from '../lib/activity';
import { completePath, lookup, resolvePath, showPath, type FsNode } from '../lib/fs';
import { manPage, resumeText } from '../lib/views';

export interface Line {
  text: string;
  cls?: 'accent' | 'dim' | 'error';
  href?: string;
}

export interface Result {
  lines: Line[];
  clear?: boolean;
  /** URL to open in a new tab. */
  open?: string;
  game?: boolean;
  /** Lines to print one at a time, then keep following until a key is pressed. */
  follow?: boolean;
  /** Not a command: send this text to the chat model. */
  chat?: string;
  cwd?: string;
}

export interface Ctx {
  cwd: string;
  root: FsNode;
  facts: Facts;
  activity: ActivityItem[];
  history: string[];
  /** Whether this device offers chat. */
  chat: boolean;
}

export const COMMANDS: { name: string; desc: string }[] = [
  { name: '/help', desc: 'list commands' },
  { name: '/resume', desc: 'show my resume' },
  { name: '/now', desc: "what I'm working on" },
  { name: '/github', desc: 'open my GitHub profile' },
  { name: '/linkedin', desc: 'open my LinkedIn profile' },
  { name: '/twitter', desc: 'open my X profile' },
  { name: 'ls', desc: 'list files' },
  { name: 'cd', desc: 'change directory' },
  { name: 'cat', desc: 'print a file' },
  { name: 'man brent', desc: 'the manual' },
  { name: 'git log', desc: 'recent GitHub activity' },
  { name: 'tail -f activity.log', desc: 'activity from GitHub, X and LinkedIn' },
  { name: './defend', desc: 'play Uptime' },
  { name: 'clear', desc: 'clear the screen' },
];

const text = (s: string, cls?: Line['cls']): Line[] => s.split('\n').map((t) => ({ text: t, cls }));
const say = (s: string, cls?: Line['cls']): Result => ({ lines: text(s, cls) });

function eggs(cmd: string, args: string[], ctx: Ctx): Result | undefined {
  const rest = args.join(' ');
  switch (cmd) {
    case 'whoami':
      return say('visitor. Could be a recruiter, a crawler, or me checking my own site.');
    case 'sudo':
      return rest === 'make me a sandwich'
        ? say('Okay.')
        : say('visitor is not in the sudoers file. This incident will be reported.', 'error');
    case 'rm':
      return say('Nice try. This filesystem is read-only, like production should be.', 'error');
    case 'vim':
    case 'vi':
    case 'emacs':
    case 'nano':
      return say("You'd never get out. Try cat.");
    case 'exit':
    case 'logout':
    case 'quit':
      return say('There is no exit. There is only /help.');
    case 'pwd':
      return say(showPath(ctx.cwd));
    case 'echo':
      return say(rest);
    case 'date':
      return say(new Date().toString());
    case 'uname':
      return say('BrentOS 14.0 (since 1996) x86_64, mostly stable');
    case 'uptime':
      return say(`up ${new Date().getFullYear() - 1996} years, load average: it depends`);
    case 'history':
      return say(ctx.history.map((h, i) => `${String(i + 1).padStart(4)}  ${h}`).join('\n'));
    case 'ping':
      return say('PONG');
    case 'coffee':
      return say("418 I'm a teapot", 'error');
    case 'top':
    case 'ps':
      return say(
        ['  PID  %CPU  COMMAND', '    1  42.0  architecture', '    2  31.0  mentoring', '    3  20.0  meetings', '    4   7.0  writing-code'].join('\n'),
      );
  }
  return undefined;
}

export function run(input: string, ctx: Ctx): Result {
  const raw = input.trim();
  if (!raw) return { lines: [] };
  const [cmd, ...args] = raw.split(/\s+/);
  const plain = args.filter((a) => !a.startsWith('-'));
  const m = ctx.facts.meta;

  switch (cmd) {
    case '/help':
    case 'help':
      return {
        lines: [
          ...COMMANDS.map((c) => ({ text: `  ${c.name.padEnd(24)}${c.desc}` })),
          ...(ctx.chat
            ? [{ text: '' }, { text: 'Anything else is a question for the chat model.', cls: 'dim' as const }]
            : []),
        ],
      };
    case '/resume':
      return {
        lines: [
          ...text(resumeText(ctx.facts)),
          { text: `Plain text: ${m.site}/resume.txt`, href: '/resume.txt', cls: 'accent' },
        ],
      };
    case '/now':
      return say(ctx.facts.now);
    case '/github':
      return { lines: [{ text: m.github, href: m.github, cls: 'accent' }], open: m.github };
    case '/linkedin':
      return { lines: [{ text: m.linkedin, href: m.linkedin, cls: 'accent' }], open: m.linkedin };
    case '/twitter':
    case '/x':
      return { lines: [{ text: m.x, href: m.x, cls: 'accent' }], open: m.x };
    case 'clear':
      return { lines: [], clear: true };
    case './defend':
    case 'defend':
      return { lines: [{ text: 'Launching Uptime...', cls: 'dim' }], game: true };

    case 'ls': {
      const abs = resolvePath(ctx.cwd, plain[0] ?? '.');
      const node = lookup(ctx.root, abs);
      if (!node) return say(`ls: ${plain[0]}: No such file or directory`, 'error');
      if (node.type === 'file') return say(plain[0]);
      return {
        lines: Object.entries(node.children).map(([name, n]) => ({
          text: n.type === 'dir' ? name + '/' : n.exec ? name + '*' : name,
          cls: n.type === 'dir' || n.exec ? 'accent' : undefined,
        })),
      };
    }
    case 'cd': {
      const abs = resolvePath(ctx.cwd, plain[0] ?? '~');
      const node = lookup(ctx.root, abs);
      if (!node) return say(`cd: ${plain[0]}: No such file or directory`, 'error');
      if (node.type !== 'dir') return say(`cd: ${plain[0]}: Not a directory`, 'error');
      return { lines: [], cwd: abs };
    }
    case 'cat': {
      if (!plain.length) return say('usage: cat <file>', 'error');
      const lines: Line[] = [];
      for (const p of plain) {
        const node = lookup(ctx.root, resolvePath(ctx.cwd, p));
        if (!node) lines.push({ text: `cat: ${p}: No such file or directory`, cls: 'error' });
        else if (node.type === 'dir') lines.push({ text: `cat: ${p}: Is a directory`, cls: 'error' });
        else lines.push(...text(node.content));
      }
      return { lines };
    }
    case 'man':
      if (!plain.length) return say('What manual page do you want? Try: man brent', 'error');
      return plain[0] === 'brent'
        ? say(manPage(ctx.facts))
        : say(`No manual entry for ${plain[0]}`, 'error');
    case 'git':
      if (args[0] === 'log') {
        const log = gitLog(ctx.activity);
        return log.length ? { lines: log.map((t) => ({ text: t })) } : say('No GitHub activity yet.', 'dim');
      }
      if (args[0] === 'status') return say('On branch master\nnothing to commit, working tree clean');
      if (args[0] === 'push') return say('rejected: you do not have write access. Open a PR.', 'error');
      return say(`git: '${args[0] ?? ''}' is not available here. Try: git log`, 'error');
    case 'tail': {
      const target = plain[plain.length - 1];
      if (target !== 'activity.log' && resolvePath(ctx.cwd, target ?? '') !== '/activity.log')
        return say('usage: tail -f activity.log', 'error');
      const log = activityLog(ctx.activity);
      if (!log.length) return say('(no activity yet)', 'dim');
      return { lines: log.map((t) => ({ text: t })), follow: args.includes('-f') };
    }
  }

  return eggs(cmd, args, ctx) ?? { lines: [], chat: raw };
}

/** Completions for the text typed so far: command names first, then file paths. */
export function complete(input: string, ctx: Ctx): string[] {
  const tokens = input.split(/\s+/);
  if (tokens.length <= 1) {
    const names = [...new Set(COMMANDS.map((c) => c.name))];
    return names.filter((n) => n.startsWith(input) && n !== input);
  }
  const head = tokens.slice(0, -1).join(' ');
  if (head === 'man') return 'brent'.startsWith(tokens[1]) ? ['man brent'] : [];
  if (head === 'git') return 'log'.startsWith(tokens[1]) ? ['git log'] : [];
  return completePath(ctx.root, ctx.cwd, tokens[tokens.length - 1]).map((p) => `${head} ${p}`);
}
