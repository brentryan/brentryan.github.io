import { facts } from '../lib/facts';
import { activity, activityLog } from '../lib/activity';
import { buildFs, showPath } from '../lib/fs';
import { COMMANDS, complete, run, type Ctx, type Line } from './commands';
import * as chat from './chat';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const screen = $('screen');
const output = $('output');
const form = $<HTMLFormElement>('prompt');
const input = $<HTMLInputElement>('input');
const ps1 = $('ps1');
const menu = $('menu');
const chips = $('chips');
const statusModel = $('status-model');
const statusTokens = $('status-tokens');

const ctx: Ctx = {
  cwd: '/',
  root: buildFs(facts, activityLog(activity), chat.ENABLED),
  facts,
  activity,
  history: [],
  chat: chat.ENABLED,
};

let histIndex = -1;
let menuIndex = 0;
let busy = false;
let stopFollow: (() => void) | undefined;
let pendingQuestion: string | undefined;
let consented = false;
let totalTokens = 0;
const turns: chat.Turn[] = [];

// Without chat, drop everything on the page that invites a question.
if (!chat.ENABLED) {
  document.querySelectorAll('[data-chat]').forEach((el) => el.remove());
  document.querySelectorAll<HTMLElement>('[data-no-chat]').forEach((el) => (el.hidden = false));
  input.setAttribute('aria-label', 'Type a command');
  input.placeholder = 'Try "/resume"';
}

// ---------- output ----------

function lineEl(line: Line): HTMLElement {
  const el = document.createElement('div');
  el.className = 'line' + (line.cls ? ' ' + line.cls : '');
  if (line.href) {
    const a = document.createElement('a');
    a.href = line.href;
    a.textContent = line.text;
    if (line.href.startsWith('http')) {
      a.target = '_blank';
      a.rel = 'noopener';
    }
    el.append(a);
  } else {
    el.textContent = line.text || '\u00a0';
  }
  return el;
}

const toBottom = () => (screen.scrollTop = screen.scrollHeight);

function print(lines: Line[]): void {
  output.append(...lines.map(lineEl));
  toBottom();
}

const say = (text: string, cls?: Line['cls']) => print([{ text, cls }]);

function echo(value: string): void {
  const el = document.createElement('div');
  el.className = 'line echo';
  const p = document.createElement('span');
  p.className = 'ps1';
  p.textContent = ps1.textContent;
  el.append(p, ' ' + value);
  output.append(el);
}

const setPrompt = () => (ps1.textContent = ctx.cwd === '/' ? '❯' : `${showPath(ctx.cwd)} ❯`);

// ---------- chips and slash menu ----------

function setChips(labels: string[] = []): void {
  chips.hidden = labels.length === 0;
  chips.innerHTML = labels.map((l) => `<button type="button" data-run="${l}">${l}</button>`).join('');
}

// Buttons in the hint line and the chips run their command.
$('app').addEventListener('click', (e) => {
  const run = (e.target as HTMLElement).closest<HTMLElement>('#hint button, #chips button')?.dataset.run;
  if (run) exec(run);
});

function menuItems() {
  const v = input.value;
  return v.startsWith('/') ? COMMANDS.filter((c) => c.name.startsWith(v)) : [];
}

function renderMenu(): void {
  const items = menuItems();
  menu.hidden = items.length === 0;
  menuIndex = Math.min(menuIndex, Math.max(items.length - 1, 0));
  menu.innerHTML = items
    .map(
      (c, i) =>
        `<button type="button" role="option" aria-selected="${i === menuIndex}" data-run="${c.name}">` +
        `<span>${c.name}</span><span class="dim">${c.desc}</span></button>`,
    )
    .join('');
}

menu.addEventListener('click', (e) => {
  const run = (e.target as HTMLElement).closest('button')?.dataset.run;
  if (run) exec(run);
});

// ---------- chat ----------

async function loadModel(): Promise<boolean> {
  const el = lineEl({ text: 'Loading model...', cls: 'dim' });
  output.append(el);
  try {
    await chat.load((text, fraction) => {
      el.textContent = `Loading ${chat.MODEL.label}: ${Math.round(fraction * 100)}%  ${text}`.slice(0, 160);
      toBottom();
    });
    el.textContent = `${chat.MODEL.label} loaded. It runs on your device.`;
    statusModel.textContent = chat.MODEL.label;
    return true;
  } catch (err) {
    const reason = chat.errorText(err);
    el.textContent = `Could not load the model${reason ? ': ' + reason : ''}.`;
    el.className = 'line error';
    // A blocked download surfaces as a bare fetch failure with no useful message.
    if (!chat.MODEL.selfHosted && (!reason || /fetch|network|load failed/i.test(reason)))
      say('The model files come from huggingface.co, which some networks block.', 'dim');
    say('Commands still work: /help', 'dim');
    return false;
  }
}

async function ask(question: string): Promise<void> {
  if (!chat.ENABLED) {
    print([
      { text: 'Not a command. Chat is only available on desktop browsers.', cls: 'error' },
      { text: 'Try: /help, /resume, man brent, ls, cat, ./defend', cls: 'dim' },
    ]);
    return;
  }
  if (question.length > chat.MAX_INPUT) {
    say(`Keep questions under ${chat.MAX_INPUT} characters.`, 'error');
    return;
  }
  if (!chat.supported()) {
    print([
      { text: "Chat needs WebGPU, which this browser doesn't have. Try Chrome or Edge on a desktop.", cls: 'error' },
      { text: 'Everything else works here: /help, /resume, man brent, ls, cat, ./defend', cls: 'dim' },
    ]);
    return;
  }
  if (!chat.loaded()) {
    if (!consented) {
      pendingQuestion = question;
      print([
        { text: `Answering runs ${chat.MODEL.label} inside your browser.` },
        { text: `First use downloads ${chat.MODEL.download}, then it is cached. Nothing you type leaves this page.` },
        { text: 'Download the model? [y/N]', cls: 'accent' },
      ]);
      setChips(['y', 'n']);
      return;
    }
    if (!(await loadModel())) return;
  }
  // The CPU engine on phones can take a while to read the prompt, so show it is working.
  const el = lineEl({ text: 'thinking...', cls: 'dim' });
  output.append(el);
  let started = false;
  try {
    const { text, tokens } = await chat.ask(question, turns, (delta) => {
      if (!started) {
        started = true;
        el.className = 'line answer';
        el.textContent = '';
      }
      el.textContent += delta;
      toBottom();
    });
    if (!started) el.remove();
    turns.push({ question, answer: text });
    totalTokens += tokens;
    statusTokens.textContent = `${totalTokens.toLocaleString()} tokens`;
  } catch (err) {
    // Drop the empty answer line and show what the engine reported.
    if (!started) el.remove();
    const reason = chat.errorText(err);
    if (chat.modelDropped(reason)) {
      // Clear the dead engine so the next question reloads the model from cache.
      await chat.unload();
      say('Chat failed: the browser ran out of graphics memory and dropped the model. Ask again to reload it.', 'error');
    } else {
      say(`Chat failed: ${reason || 'no reason given'}`, 'error');
    }
  }
}

// ---------- follow mode and game ----------

function follow(lines: Line[]): Promise<void> {
  return new Promise((resolve) => {
    let i = 0;
    let done = false;
    const timer = setInterval(() => {
      if (i < lines.length) print([lines[i++]]);
      else if (!done) {
        done = true;
        say('-- following. Press any key or tap to stop --', 'dim');
      }
    }, 60);
    stopFollow = () => {
      clearInterval(timer);
      if (i < lines.length) print(lines.slice(i));
      stopFollow = undefined;
      say('^C', 'dim');
      resolve();
    };
  });
}

async function playGame(): Promise<void> {
  const host = $('game');
  host.hidden = false;
  try {
    const { start } = await import('../game/uptime');
    const result = await start(host);
    say(`Uptime: ${result.uptime}% over ${result.waves} incident${result.waves === 1 ? '' : 's'}. Score ${result.score}.`, 'accent');
  } finally {
    host.hidden = true;
    host.replaceChildren();
  }
}

// ---------- command loop ----------

async function exec(value: string): Promise<void> {
  if (busy) return;
  value = value.trim();
  input.value = '';
  renderMenu();
  if (!value) return;
  echo(value);
  ctx.history.push(value);
  histIndex = -1;

  busy = true;
  try {
    if (pendingQuestion) {
      const question = pendingQuestion;
      pendingQuestion = undefined;
      setChips();
      if (/^y(es)?$/i.test(value)) {
        consented = true;
        await ask(question);
      } else {
        say('Okay, no download. Commands still work: /help', 'dim');
      }
      return;
    }
    const result = run(value, ctx);
    if (result.clear) {
      output.replaceChildren();
      $('static').hidden = true;
    }
    if (result.cwd) {
      ctx.cwd = result.cwd;
      setPrompt();
    }
    if (result.follow) await follow(result.lines);
    else print(result.lines);
    if (result.open) window.open(result.open, '_blank', 'noopener');
    if (result.game) await playGame();
    if (result.chat) await ask(result.chat);
  } finally {
    busy = false;
    toBottom();
  }
}

form.addEventListener('submit', (e) => {
  e.preventDefault();
  const items = menuItems();
  const picked = items[menuIndex]?.name;
  exec(picked && picked !== input.value && items.length ? picked : input.value);
});

input.addEventListener('input', () => {
  menuIndex = 0;
  renderMenu();
});

input.addEventListener('keydown', (e) => {
  const items = menuItems();
  if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    e.preventDefault();
    const step = e.key === 'ArrowUp' ? -1 : 1;
    if (items.length) {
      menuIndex = (menuIndex + step + items.length) % items.length;
      renderMenu();
    } else if (ctx.history.length) {
      if (histIndex === -1) histIndex = ctx.history.length;
      histIndex = Math.max(0, Math.min(ctx.history.length, histIndex + step));
      input.value = ctx.history[histIndex] ?? '';
    }
  } else if (e.key === 'Tab') {
    e.preventDefault();
    if (items.length) {
      input.value = items[menuIndex].name;
    } else {
      const options = complete(input.value, ctx);
      if (options.length === 1) input.value = options[0] + (options[0].endsWith('/') ? '' : ' ');
      else if (options.length > 1) {
        echo(input.value);
        say(options.map((o) => o.split(' ').pop()).join('  '), 'dim');
      }
    }
    renderMenu();
  } else if (e.key === 'l' && e.ctrlKey) {
    e.preventDefault();
    exec('clear');
  }
});

// Any key or tap stops `tail -f`; Escape or Ctrl+C stops a streaming answer.
document.addEventListener(
  'keydown',
  (e) => {
    if (stopFollow) {
      e.preventDefault();
      stopFollow();
    } else if (busy && (e.key === 'Escape' || (e.key === 'c' && e.ctrlKey))) {
      chat.interrupt();
    }
  },
  true,
);
document.addEventListener('pointerdown', () => stopFollow?.(), true);

// Clicking anywhere in the terminal focuses the prompt, unless the visitor is selecting text.
const finePointer = matchMedia('(pointer: fine)').matches;
$('app').addEventListener('click', (e) => {
  if (!getSelection()?.toString() && !(e.target as HTMLElement).closest('a, summary, button')) input.focus();
});
if (finePointer) input.focus({ preventScroll: true });

// Keep the prompt above the on-screen keyboard.
const vv = window.visualViewport;
if (vv) {
  const fit = () => {
    document.documentElement.style.setProperty('--vvh', `${vv.height}px`);
    document.documentElement.style.setProperty('--vvt', `${vv.offsetTop}px`);
  };
  vv.addEventListener('resize', fit);
  vv.addEventListener('scroll', fit);
  fit();
}

setPrompt();
if (!chat.ENABLED) statusModel.textContent = 'chat: desktop only';
else if (!chat.supported()) statusModel.textContent = 'chat: needs WebGPU';

// ---------- boot animation ----------

function boot(): void {
  const canvas = $<HTMLCanvasElement>('boot');
  if (!canvas || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    canvas?.remove();
    return;
  }
  // Drawn at 1x and about 30 frames a second: it is on screen for one second,
  // so sharpness matters less than keeping the main thread free.
  const g = canvas.getContext('2d', { alpha: false })!;
  canvas.width = innerWidth;
  canvas.height = innerHeight;
  const size = 18;
  const drops = Array.from({ length: Math.ceil(innerWidth / size) }, () => Math.random() * -20);
  const glyphs = 'BRENTRYAN01<>/{}[]$#=+*';
  g.font = `${size}px monospace`;
  const began = performance.now();
  let frame = 0;
  let skip = false;
  const end = () => {
    cancelAnimationFrame(frame);
    canvas.classList.add('done');
    setTimeout(() => canvas.remove(), 300);
    removeEventListener('keydown', end);
    removeEventListener('pointerdown', end);
  };
  const tick = (now: number) => {
    skip = !skip;
    if (!skip) {
      g.fillStyle = 'rgba(10, 10, 10, 0.3)';
      g.fillRect(0, 0, innerWidth, innerHeight);
      g.fillStyle = '#00ff66';
      drops.forEach((y, i) => {
        g.fillText(glyphs[(Math.random() * glyphs.length) | 0], i * size, y * size);
        drops[i] = y * size > innerHeight && Math.random() > 0.9 ? 0 : y + 2.4;
      });
    }
    if (now - began > 1000) end();
    else frame = requestAnimationFrame(tick);
  };
  addEventListener('keydown', end, { once: true });
  addEventListener('pointerdown', end, { once: true });
  frame = requestAnimationFrame(tick);
}
boot();
