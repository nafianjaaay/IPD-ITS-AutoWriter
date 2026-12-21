# Contributing

When SIAKAD ITS updates its HTML structure, almost all changes live in `src/adapters/siakad/`.

## Running checks

```bash
npm install
npm test
npm run typecheck
npm run build
```

## Adding HTML fixtures

Save sanitized snapshots (remove NRP, student name, lecturer names, NIPs, and cookies) under `tests/fixtures/`, then add assertions in `tests/parser.test.ts`.

## Code conventions

- Keep modules small and direct. Avoid speculative abstractions.
- Scope DOM queries to `#sipform` or `#form2` because SIAKAD duplicates `id="act"`.
- Decode server responses as `windows-1252`.
- Keep comments short and focused on non-obvious constraints.
