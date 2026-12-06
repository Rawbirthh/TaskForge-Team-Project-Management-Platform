---
description: Run project checks, then stage, commit, and push current changes to the configured GitHub remote
---

Handle the `/push` command.

1. Inspect `git status --short`, `git branch --show-current`, and `git remote -v`. Never overwrite unrelated user changes.
2. Review the changed files. Do not stage or commit secrets, `.env` files, credentials, private keys, generated junk, or unrelated local artifacts. If anything looks risky or ambiguous, report it and stop.
3. If there are no changes to commit, report that and stop.
4. Run the required pre-push checks in this order and report exact outcomes:
   - `pnpm test`
   - `pnpm db:status`
   - `pnpm db:status:test`
   - `pnpm lint`
   - `pnpm typecheck`
   - `pnpm format:check`
   - `pnpm build`
   If a check fails because of the current changes, fix the issue, rerun the affected check(s), then continue until all required checks pass. Do not weaken tests, do not make unrelated refactors, and do not install/update packages or edit lockfiles just to make a check pass without explicit approval. If a failure is an environment/blocker you cannot safely fix (e.g. DB unavailable/auth/network), stop before committing/pushing and report the exact command and blocker. Do not claim success.
5. Stage the intended project files (prefer explicit file paths over a blind `git add .` when practical). Show/confirm the staged scope in the report.
6. Create a concise, accurate commit message from the actual changes (use Conventional Commit style when clear). Commit the staged changes.
7. Push the current branch to its configured remote (normally `origin`). Do not force-push, do not rewrite history, and do not use destructive Git commands.
8. Report the branch, remote, checks run/outcomes, commit hash/message, pushed result, and any blockers. If push fails (auth/network/no upstream), report the exact error and the next safe action.

Do not claim tests/checks passed unless they were actually run and their results inspected.
