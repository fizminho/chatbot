---
name: boxcompute-github
description: "Push code, commit or open a pull request on this repository from a BoxCompute sandbox. Use when a task ends in a commit, push, branch or PR, when a GitHub tool reports missing auth, or when the user says 'push it', 'open a PR', 'connect GitHub' or 'the last model couldn't push'."
allowed-tools: Read, Write, Edit, Glob, Grep, Bash
---
# boxcompute-github

How a BoxCompute agent gets this repository in and out of GitHub. The short version: **the GitHub App holds the token, not the sandbox.** There is nothing to authenticate, no `gh auth login`, no SSH key, no PAT. If a step below seems to need a token, that step is wrong.

## Step 0 — prove the connection before promising anything

Never say "I can't push" and never ask the user for a token. Check instead:

1. `github_1cc1b5f48697__get_me` → returns the connected login (`fizminho`).
2. `github_list_repositories` → the repo row for `fizminho/chatbot` carries a **writable** flag.

`writable` means the App installation has push rights on this repo. That is the whole gate. If the row is missing or shows checkout-only, the connection exists but this repo was not granted — see "When the repo is not granted" below.

To batch these, run both inside one `codemode` script; it keeps a large repository listing out of the transcript.

## Step 1 — check out into the sandbox

`github_checkout_repository` with `repository: "fizminho/chatbot"` and a `directory` relative to the workspace (`chatbot`, not `/workspace/chatbot`). It needs no credentials.

Then do every read, edit and test with ordinary sandbox tools (`bash`, `read`, `write`, `edit`) in that directory. Checkout alone is never completion: a task is finished when the change is verified **and** published.

Two behaviours to expect:

- **`directory already exists`** — an earlier turn's checkout is still there. Reuse it (`cd` into it, check `git status` and `git branch --show-current`). Do not create a second copy unless you need a *newer* upstream state.
- **The checkout has no git remote you can push to.** That is by design, not a misconfiguration. Newer commits arrive by checking out again into a fresh directory, not by `git pull`.

## Step 2 — edit and verify in the sandbox

Read the code before changing it, then run the narrowest check that covers the change before any broad one:

- TypeScript/Workers source: `npx tsc --noEmit`, or the repo's `npm run build`.
- Frontend/UI: `npm run build`, then `npm run test:vitest`.
- Tests for one area: `npx vitest run <path>`.
- Docs-only: at minimum confirm the file parses (frontmatter intact) and `git diff --stat` touches nothing but the intended files.

Inspect `git diff` yourself before publishing. Long builds belong in `start_process` with `inspect_process`, not a blocking `bash` call.

## Step 3 — publish

Two routes. Pick by what the user asked for, not by what is convenient.

| User asked | Tool | Effect |
|---|---|---|
| "open a PR", "send it for review", nothing explicit | `github_submit_pull_request` | Commits to a `boxcompute/<branch>` branch, then opens or updates the PR on `main` |
| "push it", "commit directly", "just merge it" | `github_push` | Commits straight onto the checked-out branch; refuses if the branch moved or is protected |

Both ask the user for approval before writing, so state clearly what is about to be published. `github_submit_pull_request` needs `directory`, `branch`, `title`, `body`, `commit_message`. `github_push` needs `directory` and `commit_message` only.

When the upstream is not writable, `github_submit_pull_request` borrows an accessible fork and returns the upstream compare URL for the user to send. If no fork is usable it returns a fork/setup URL instead: report that URL and that the sandbox work is preserved for a retry. Never claim the App created a fork when GitHub did not allow it.

## Failure modes seen in this repo

- **`BadObjectState`** from a publish tool — almost always a stale or missing checkout, not a credential problem. Re-checkout into a fresh directory and retry. Do not go hunting for auth.
- **Branch name mismatch** — this repo's default is `main`. Older notes and some branches say `master`; a local commit on `master` will not publish cleanly. Confirm the default branch before choosing a base.
- **`edit` fails on a frontend file** — prettier-driven formatting makes the old text not match exactly. Rewrite the whole file with `read` + `write` instead of retrying the edit.
- **`github_list_pull_requests` fails while `github_1cc1b5f48697__list_pull_requests` works** — use the MCP tool for listings.
- **A tool name is not in the list** — call `search_tools` with what you want to do. Absence from the visible list is not absence of the capability.

## Never do these

- Never ask the user for a GitHub token, PAT, password or SSH key, and never call `gh auth login`.
- Never run an anonymous `git clone` of this repository to work around a publish failure, and never `git push` by hand.
- Never force-push, and never push to `main` by hand to route around a protected branch.
- Never report a PR as opened without the URL the tool returned.

## When the repo is not granted

The user does this part; the agent cannot. In BoxCompute, open the connectors/settings page and pick **Connect GitHub**, complete the GitHub App installation, and grant it access to `fizminho/chatbot` on that installation. Once it is granted, `github_list_repositories` shows the repo as writable and everything above works with no token in the sandbox.

## Smoke test

A 60-second proof that the whole path works, run before promising a big change:

1. `get_me` returns `fizminho`.
2. `github_list_repositories` shows `fizminho/chatbot` as writable.
3. Checkout, then `github_1cc1b5f48697__list_commits` for `owner: fizminho, repo: chatbot` shows a HEAD commit without a token prompt.

Three green lines mean push and PR both work. Say that, with the HEAD SHA as evidence, instead of telling the user to reconnect.
