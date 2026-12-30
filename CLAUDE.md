## Agent skills

### Issue tracker

Issues and specs are tracked in GitHub Issues via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.

## Ticket workflow

After implementation and code review, check the ticket on a live server:

- Start the real server and check every acceptance criterion of the ticket with `curl`, including errors and role permissions.
- Use a temporary database outside the repository, port 3100, and a made-up username and password, all set through environment variables. Do not read or change the user's `.env` and `data/`: run the scripts with `node` directly, because the npm scripts load `.env`.
- If the code changes after the check, repeat the check.
- Show the user a table: request, expected status, actual status, important part of the response. Keep passwords and tokens out of it.
- At the end, stop only the server you started and delete the temporary files.

This check does not replace the user's review.

After implementation, a ticket waits for the user's review. Local commits are allowed before the review; push and close the issue only after the user says the review has passed. The ticket is done only then. In this order:

1. Commit any of the ticket's changes that are still uncommitted.
2. Push the commits.
3. Close the GitHub issue.

Commit messages are in English and follow Conventional Commits. Each ticket commit references its issue number in parentheses: `feat: add stock endpoint (#3)`. Use only this form in commits and PR descriptions: `Closes`, `Fixes` or `Resolves` with an issue number makes GitHub close the issue before the user's review is finished.

## Code comments

Write code comments in English.
