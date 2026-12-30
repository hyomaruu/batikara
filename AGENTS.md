# Project Rules & Context

## Stack & Layout
- Stack: Go 1.27.5 (stdlib `net/http`, `spf13/viper`, `bcrypt`, pure-Go SQLite `modernc.org/sqlite`, no CGO) + frontend vanilla JS ES modules / HTML / CSS (no build step).
- Layout: `cmd/server/` (entrypoint, port `PORT` default 8080), `internal/` (`store/`, `httpapi/`, `config/`, `logging/`, `worker/`), `static/` (`js/`, `css/`, `index.html` at root), `.github/workflows/ci.yml`. Data: SQLite per tenant (`data.db`, `tenants/<slug>/`); `data.json` legacy seed only. Tests: `*_test.go` in `internal/store` and `internal/worker`.

## Exact Commands (Do not guess)
- Scoped check/test: `go test -count=1 ./internal/store -run <TestName> -v`
- Full check/build: `go test -count=1 ./... && go build ./...`
- Lint/Vet: `go vet ./...` and `gofmt -l .`
- JS syntax check: `Get-ChildItem static/js/*.js | ForEach-Object { node --check $_.FullName }`

## Reasoning & Token Economy
- Reply in Indonesian (let active `caveman` handle brevity).
- Never trade engineering rigor for brevity: verify edge cases, error paths, state/concurrency safety, and timeouts.
- Use LSP / grep / symbol search first; read only targeted line ranges, never dump whole large files blindly.
- Batch independent reads/searches into a single turn; for multi-file edits, state a 3-5 line plan first.
- Run scoped checks first; run full suite only before final wrap-up.
- Circuit breaker: max 2 fix attempts per hypothesis. If still failing, stop and summarize proven facts before spending more hits.

## Skill Routing (Load MAX 1 per task; 0 for trivial edits)
- Feature, refactor, stack idioms -> `go-vanilla-web`
- Bug, error, crash, race condition, failing test -> `systematic-debug`
- User correction or durable repo gotcha -> `self-improve`

## Tools, Memory & Safety
- `context7`: NEVER call for language stdlib, Web/DOM basics, or repo code. Use ONLY for unfamiliar 3rd-party APIs with a tight query.
- Read `.opencode/memory/lessons.md` once at the start of non-trivial tasks; update ONLY via `self-improve` (max 20 lines).
- Never silently swallow errors, weaken assertions, or use sleep hacks for race conditions.
- Ask before installing packages, running DB migrations, or executing destructive git/DB commands.
