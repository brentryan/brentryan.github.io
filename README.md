# brentryan.com

A terminal-style personal site. Visitors type commands or questions, and a
small language model running in their own browser answers from a curated facts
file. Built with Astro and deployed to GitHub Pages by a GitHub Action.

## How it fits together

| Path | What it is |
|---|---|
| `content/facts.md` | The single source of facts. It feeds the static page, the fake filesystem, `man brent`, `/resume`, `resume.txt`, `llms.txt` and the chat model's prompt. |
| `data/github.json` | Public GitHub activity, refreshed daily by `.github/workflows/activity.yml`. |
| `data/x.json`, `data/linkedin.json` | X and LinkedIn activity, written by the weekly local job in `jobs/social-activity/TASK.md`. |
| `src/pages/index.astro` | The page: a short header, with the prompt pinned to the bottom. The resume is also in the HTML for crawlers and visitors without scripts, hidden otherwise. |
| `src/terminal/` | The terminal: commands, history, tab completion, slash menu, chat. |
| `src/game/uptime.ts` | Uptime, the game behind `./defend`. Loaded only when it runs. |
| `src/pages/model-test.astro` | `/model-test`: compares the candidate chat models. Not linked or indexed. |

Updating the site is an edit and a push to `master`.

## Develop

```bash
pnpm install
```

```bash
pnpm dev
```

```bash
pnpm test
```

```bash
pnpm build
```

The lockfile must resolve from the public npm registry. If your machine uses a
private registry mirror, check that `pnpm-lock.yaml` contains no `tarball:`
entries before committing a dependency change.

## Chat

The chat runs entirely in the visitor's browser. There is no backend, no API
key and no logging. The model downloads only after the visitor asks a
question and accepts the download. The desktop model is served from
brentryan.com/models (the brentryan/models and brentryan/models-2 repos).

Chat is off on phones and tablets, which get the commands only: the small
model that fits on a phone made false claims about Brent's career. To turn it
back on, set `PHONE_CHAT` in `src/terminal/chat.ts`. The phone model comes from
huggingface.co, so networks that block it cannot load it.

There are two engines, picked with the model in `src/terminal/chat.ts`:

- Desktops run the larger model on the GPU with
  [WebLLM](https://github.com/mlc-ai/web-llm). It needs WebGPU; desktop
  browsers without it get the commands without chat.
- Phones and tablets, when chat is on, run a small model on the CPU with
  [wllama](https://github.com/ngxson/wllama) (`src/terminal/cpu.ts`). On the
  GPU an iPhone crashed loading the larger model and dropped the small one as
  soon as it started answering. The CPU is slow to read a prompt, so phones
  get a brief version of the facts and a short "thinking..." wait.

Compare the candidates at `/model-test` before changing either.

## When the title or employer changes

1. Edit the front matter and the Summary in `content/facts.md`.
2. Update the prompt's placeholder question in `src/pages/index.astro` if it names the employer.
3. Replace `public/og.jpg` (1200 x 630) with a fresh screenshot of the page.
4. Push to `master`.

## Deploy

GitHub Pages must be set to deploy from GitHub Actions (Settings, Pages,
Source). `public/CNAME` keeps the custom domain `brentryan.com`. The old
Docusaurus source is archived on the `gh-pages` branch.
