# Weekly X and LinkedIn activity pull

This is the prompt for a Claude desktop scheduled task. It runs on Brent's own
Mac, weekly, and only while the Claude desktop app is open. It never runs in CI,
and no session cookies or credentials are stored in this repo.

Known tradeoff: reading these pages with an automated browser is outside the
terms of service of both X and LinkedIn. It is low volume, limited to Brent's
own content, and runs from his own signed-in browser.

## Prompt

Update the X and LinkedIn activity feeds for brentryan.com.

1. Work in the local clone of `brentryan/brentryan.github.io`. Run
   `git pull --ff-only` on `master` first. Stop if the pull fails.
2. In the built-in browser, open `https://x.com/tweetbrentryan/with_replies`.
   If the page shows a sign-in screen, do not try to sign in. Skip X and note
   that it needs a manual sign-in.
3. Read Brent's own posts and replies dated 2026-12-01 or later. Skip reposts,
   likes, and anything written by someone else. For each one record the real
   timestamp (ISO 8601, UTC), the text Brent wrote, and the post URL.
4. Open `https://www.linkedin.com/in/brentryan/recent-activity/all/` and do the
   same for LinkedIn: Brent's own posts and comments dated 2026-12-01 or later.
   Skip reactions and other people's posts. If it shows a sign-in screen, skip
   LinkedIn and note that it needs a manual sign-in.
5. Merge the results into `data/x.json` and `data/linkedin.json`. Each entry is
   `{ "ts": "...", "source": "x" | "linkedin", "text": "...", "url": "..." }`.
   Keep existing entries, do not add duplicates (match on `url`), sort newest
   first, and keep each `text` under 280 characters. Never include another
   person's name or words.
6. If either file changed, run `pnpm test`, then commit only those two files
   with the message "Update X and LinkedIn activity feeds" and push to `master`.
   The push starts the site deploy.
7. If either site needed a sign-in, send Brent one email saying which site to
   sign in to in the Claude desktop browser. Do not send anything else.
