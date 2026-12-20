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
| `src/pages/index.astro` | The page: static HTML for crawlers, styled as terminal output. |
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

The chat uses [WebLLM](https://github.com/mlc-ai/web-llm) and runs entirely in
the visitor's browser. There is no backend, no API key and no logging. The
model downloads from huggingface.co only after the visitor asks a question and
accepts the download. It needs WebGPU; browsers without it get the commands
without chat. Networks that block
huggingface.co cannot load it.

Desktops load the larger model and phones and tablets load a small one, because
the larger model crashes phone browsers when it loads. Both are picked in
`src/terminal/chat.ts`. Compare the candidates at `/model-test` before changing
either.

## When the title or employer changes

1. Edit the front matter and the Summary in `content/facts.md`.
2. Update the suggested questions in `src/pages/index.astro` if they name the employer.
3. Replace `public/og.jpg` (1200 x 630) with a fresh screenshot of the page.
4. Push to `master`.

## Deploy

GitHub Pages must be set to deploy from GitHub Actions (Settings, Pages,
Source). `public/CNAME` keeps the custom domain `brentryan.com`. The old
Docusaurus source is archived on the `gh-pages` branch.
