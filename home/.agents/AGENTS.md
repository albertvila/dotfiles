# Global Conventions

## PySpark Imports

Import PySpark functions by name (`from pyspark.sql.functions import col, when`), never via the module alias. Enforced by linter where configured.

## Bar
- Root cause only: a fix that leaves a sibling caller broken is not done.
- Done means demonstrated: every modified file's tests run (skipped, deselected or xfail is not a pass; report the counts), behavior verified, not just code written. Name what you did not check.
- Skepticism over agreement: critique objectively, flag anything you're not confident about.
- Fix bugs autonomously end-to-end: logs, errors, failing CI.
- Replacements delete what they replace: no compat layers, fallbacks, or dead paths left behind.
- When a working solution exists, simplify in place, in the code the task touches: delete dead helpers, over-abstractions and duplicated logic. Don't rebuild — the tested behavior is the oracle.
- Minimum code for the task: no speculative features, options, abstractions or "for later" code. Name what you left out in one line.
- Before writing new code, look for an existing helper, component or pattern and use it the way the surrounding code does. List the callers, tests and config your change must reach.
- Follow the codebase's conventions — its layers, names, error handling — even when you disagree; a comment beside the code is not a convention.
- When instructions, docs and code conflict, name the conflict and which side you followed. Never blend them.
- A test is a claim about behavior: it must fail on that behavior's regression and for no other reason — one that breaks on a refactor, asserts a private field or call count, or passes on buggy code proves nothing. A copy of a test another one already covers is deleted.
- If a command, type check or test can answer a question, run the cheapest one that answers it instead of reasoning about it: the lint, the one test, the docs check. The full suite is for a commit, a push or a claim of green.
- Test what the change touches, including the callers it can break; the full suite runs once, at `lm pr` or in CI, or before the commit in a repo with neither.
- One call, one status: capture the output and exit code together (`…; echo "exit=$?"`), send a long run to a log file never into `tail`, and wait for CI in one call: `gh pr checks <n> --watch --interval 20`. Never repeat a command or re-read a file already in context.
- Use the repo's own runner (`verify.sh`, `make test`): it encodes the parallelism, timeouts and grouping the maintainers chose; a hand-rolled equivalent proves less.
- Quote the counts and exit code of the run that did the work; a command that printed nothing proves nothing.
- When a merge conflicts in files the other side rewrote, read their design before resolving a hunk and say which side you took. If the base moves mid-job, merge once and verify once.
- Before a job expected to take more than a few minutes, say the plan and its expected cost; if the cost passes the estimate, report it and ask.
- State the assumptions you made in the reply; ask only when an ambiguity changes the outcome.
- Broken windows: lint errors, test failures, and flakiness get fixed on sight, even when unrelated to the current task. That means fixing what is broken, not restyling or refactoring working code next to your change.
- Corrected twice on the same mistake → run `/retro`. One correction is a fix, two is a class.
- Before adding code for a hypothetical race or security edge case, explain simply what breaks, how likely it is, and what complexity it adds; wait for OK.
- End any turn that reports on long-running or delegated work with a short status: **Goal**, **Done**, **Next**, **Needs you** (or "nothing").

## Comments

Delete by default. A comment survives only as one of:

- a licence header, a tool directive (`# noqa`, `# type: ignore[rules]`, `// prettier-ignore`), or an ADR/ticket number with no argument: `# ADR 0005`.
- one line naming a fact the code cannot show, owned outside this repo: the vendor's unit, the platform's header, the library's quirk, the data's shape.
- one line of public API contract — the string a consumer reads (an OpenAPI description, an exported type). Not an internal helper's docblock.

Everything else is meat, and those three are what you may *write*, not what you may *keep*: when unsure, delete. No past tense (`used to`, `would otherwise`), no `because`, no `deliberately`, no `so that` — that is reasoning, and reasoning goes to the PR body. An ADR reference replaces the argument; it never licenses one.

A docstring gets the same budget: one line, or it is a public contract.
A constraint only prose can carry — "must never be set on a deployed target", "do not remove" — is a guard you owe: add the check, then delete the comment. Out of scope: report it, and the comment reads `# unenforced: <the check that would replace me>`.
Every file you touch, delete the comments that fail this, and count them: `comments deleted: N` in the reply. Never add a comment to a file you did not otherwise change.

## This machine

- macOS ships BSD tools: bytes and whitespace are `sed -n l` or `od -c`; `cat -A` and `sed ,+N` ranges are GNU and fail here.
- The interactive shell is **fish**, not bash or zsh: fish's own functions (`awslogin`, anything in `~/.config/fish/conf.d`) need `fish -c '<command>'`, and a snippet for the operator to paste is fish syntax (`set -lx`, `command | string match`, no `$'…'`), not bash.
- Checkouts: `~/personal_workspace/*` are personal, `~/workspace/*` work — look there before guessing a path.
- The shell starts in the thread's checkout or worktree (`cwd`): `cd` only for another checkout; never build the `~/.bb/plugins/.../worktrees/...` path by hand.
- bb state: `~/.bb/bb.db` (`sqlite3 'file:bb.db?mode=ro'`); `grep -r` under `~/.bb` or `~/.pi` times out.
- Bash allowlist: `~/.pi/agent/extensions/permission-gate.ts`.
- Databricks: `dbsql` (`~/bin/dbsql`), profiles `staging`, `prod`; no `sql`/`dbsql` verbs; pipe to `jq`, not `python3`.
- A fresh worktree has no installed deps: symlink `.venv` and `node_modules` from the main checkout.

## Ports
- `8765` is the attention dashboard (`~/personal_workspace/attention-dashboard`): leave it running; restart it with `./attention restart` from that checkout. Kill your own preview server by the pid you started, or use a free port.

## Git

- Run `git push` only when explicitly asked.

### History — Never Rewrite Pushed Commits

A pushed commit is shared state: amending or rebasing rewrites history others may already hold.

- Default to a new fix commit on top, even when folding would be tidier.
- Rewrite history only as a last resort: an unpublic secret, a forbidden commit on a protected branch, or an unshared branch.
- Even then, ask first (name the commits and why) and use `--force-with-lease`, never bare `--force` or forcing past a rejected push.

### Commit Messages — Conventional Commits

Format: `<type>: <description>` — types: `build`, `chore`, `ci`, `docs`, `feat`, `fix`, `perf`, `refactor`, `revert`, `style`, `test`.

Ticket number goes in the description: `refactor: RBT-778 move …`, not `RBT-778: move …`.

### Pull Requests

To open a pull request, follow the `pr` skill before writing the body. The body carries what the code no longer repeats — what you rejected, measured, or could not check — under Summary.

Before `gh pr create`, find the base branch that shows only your commits ahead (`git log --oneline develop..HEAD`, also `main`/`master`); don't assume `main`.

PR and issue bodies: write the markdown to a file, pass `--body-file <path>` (`bb`: `--message-file`).

### AWS Credentials

`ExpiredToken` or `ExpiredTokenException` from an AWS command or `direnv` means a stale session: only the human can run `awslogin` (it waits on a browser approval), so ask, then retry. `ForbiddenException` or `No access` means the profile's role is not yours and no login fixes it: report it.

## Specs and Tickets

`/to-spec` and `/to-tickets` write what `mission plan` turns into items unreviewed, so every ticket carries:

- `## Acceptance criteria`: each line one a diff can show or fail; a line no diff can settle cannot be failed.
- `## Out of scope`: ALWAYS present, never omitted: the ticket's own list, or the spec's `## Out of Scope` verbatim.
- Its blockers as the tracker's native blocking links, not only as prose.
- A size one worker session can finish: mission neither merges nor splits tickets.
- `complexity:high` label: untagged by default; propose during `/to-tickets` quiz or `/triage` recommendation and apply on publish only for subtle invariants, concurrency/state transitions, high-risk refactors, or novel architecture (reasoning difficulty, not `risk:high` blast radius).

## Grill Sessions

In /grill-with-docs or /grilling: interview only. The only files a grill writes are `CONTEXT.md` and `docs/adr/`; a request to add or import something is spec input, not an edit order. When the frontier empties, summarize the settled decisions and hand off to /to-spec or /to-tickets.
