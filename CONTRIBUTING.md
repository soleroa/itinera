# Contributing to Itinera

Thanks for wanting to help. Itinera is a small, open source trip planner, and contributions of any
size are welcome: bug reports, ideas, docs, tests, code.

## The one design rule

**Everything verifiable is computed by code.** Prices, dates, budgets, flights, hotels, routes and
itineraries never come from a language model. The only model call is `POST /trips/parse`, which
reads a sentence into form fields; its output is sanitized in code and shown to the traveler for
review. A change that lets a model invent a price or a place will not be merged.

Also: Itinera plans **itineraries**; the budget is a constraint, not the headline.

## Getting set up

You need Node.js >= 22.12; CI uses the exact version in `.nvmrc` (`nvm install` reads it). The README explains the API keys; none of the
tests need them.

```bash
cd backend  && cp .env.example .env && npm install && npm run start:dev   # :3001
cd frontend && npm install && npm run dev                                 # :5173
```

Optional PostgreSQL for saved and shared trips: `docker compose up -d`.

## Before you open a pull request

Run what CI runs:

```bash
cd backend  && npm ci && npm audit --audit-level=high && npm run lint && npm run typecheck && npm test && npm run build
cd frontend && npm ci && npm audit --audit-level=high && npm run lint && npm run typecheck && npm test && npm run build
cd frontend && npx playwright install chromium && npm run test:e2e   # browser tests, canned backend
```

- The tests never call Google, SerpApi or Anthropic. Backend end-to-end tests use fakes
  (`backend/src/e2e/harness.ts`); keep it that way, and add a test with your change.
- Keep pull requests focused: one feature or fix each.
- Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/)
  (`feat(backend): ...`, `fix(frontend): ...`, `docs: ...`).
- Never commit `.env` files or API keys.

## Ideas that would help

See the Roadmap in the README. Good first areas: more airports and cities, accessibility of the
form, translations, and more test coverage for edge cases in multi-city trips.

## Reporting bugs and security issues

Bugs and ideas: open an issue using the templates. Security problems: please do **not** open a
public issue; see [SECURITY.md](SECURITY.md).

By contributing you agree that your work is released under the [MIT license](LICENSE) and that you
follow the [Code of Conduct](CODE_OF_CONDUCT.md).
