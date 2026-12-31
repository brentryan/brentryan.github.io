# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

brentryan.com: a terminal-style personal site. Static Astro, no backend; chat runs on an LLM in the visitor's browser. Pushing to `master` deploys to production.

## Commands

Node is pinned in `.tool-versions` and pnpm by `packageManager` in `package.json`, which CI also reads. If `node` or `pnpm` is not on the PATH, prefix commands with `mise exec node@24.21.0 pnpm@12.31.0 --`.

pnpm settings, including the security overrides, live in `pnpm-workspace.yaml`; pnpm 12 ignores a `pnpm` block in `package.json`. It also holds back package versions less than a day old and blocks dependency install scripts unless they are approved there.

```bash
pnpm install --frozen-lockfile
pnpm dev
pnpm test                                             # all tests
pnpm vitest run tests/facts.test.ts -t "rejects a file"  # one file, one test
pnpm build                                            # static output in dist/
pnpm activity:github                                  # rewrites data/github.json from the GitHub API
```

There is no lint or type-check script. CI runs the tests and the build, and neither checks types.

`pnpm-lock.yaml` must resolve from the public npm registry: check that it has no `tarball:` entries before committing a dependency change.

## Architecture

**Facts pipeline.** `content/facts.md` is the single source of biographical facts. `src/lib/facts.ts` parses it at import time, and `src/lib/views.ts` renders it into the resume, man page, `llms.txt` and chat system prompt. `src/lib/fs.ts` builds the terminal's fake filesystem from the same data. Change facts there, not in the views. The parser depends on the format:
- Front matter is flat `key: value` lines, not full YAML.
- `##` section names are fixed: Summary, Now, Experience, Projects, Education, Skills.
- Entries are `### company | role | dates | location` and `### slug | title | where`.
- Lists use `- ` on a single line; wrapped continuation lines are dropped.

Some copy is still hardcoded: the prompt's placeholder question and the JSON-LD address in `src/pages/index.astro`, and jokes and the 1996 start year in `views.ts` and `commands.ts`. The README lists the steps for a title or employer change.

**Terminal.** `src/terminal/commands.ts` is pure: `run(input, ctx)` returns a `Result` describing lines and effects (`open`, `cwd`, `follow`, `game`, `chat`), and `src/terminal/main.ts` owns the DOM and carries them out. Put new command logic in `commands.ts`, where it can be tested without a browser. `COMMANDS` drives `/help`, tab completion and the slash menu, but dispatch is the separate `switch` in `run`, so a new command needs both. Unmatched input goes to the chat model.

**Chat.** `src/terminal/chat.ts` picks one of two engines by device: WebLLM on WebGPU in a worker (`llm.worker.ts`) for desktops, wllama on the CPU (`cpu.ts`) for phones and tablets. Phone chat is currently off (`PHONE_CHAT`) because the small model made false claims; `/model-test` still runs it. New copy that invites questions needs a `data-chat` attribute on the page (`data-no-chat` for its replacement) or a `ctx.chat` check in commands. The CPU engine has a 2,048-token window and gets the brief system prompt; a test caps that prompt at 3,600 characters, so adding facts can fail it. `MODELS` is indexed by position (`DESKTOP_MODEL`, `PHONE_MODEL`), so take care when reordering. Compare candidates at `/model-test` before changing a model.

The engines and the game (`src/game/uptime.ts`) must stay behind dynamic `import()`, and the model downloads only after the visitor agrees.

**Activity feeds.** `src/lib/activity.ts` merges `data/*.json` at build time. These files are written by automation: `github.json` by a daily workflow, `x.json` and `linkedin.json` by the weekly local job in `jobs/social-activity/TASK.md`. Both commit straight to `master`, so pull before starting work. Pushes made with `GITHUB_TOKEN` don't trigger other workflows, which is why `activity.yml` starts the deploy explicitly.

## Constraints

- Do not publish an email address or phone number; a test checks the facts file for both.
- Resume lines must be at most 80 columns, except lines with URLs (also tested).
- `public/CNAME` keeps the custom domain. The `gh-pages` branch is an archive of the old site, not the deploy target.
