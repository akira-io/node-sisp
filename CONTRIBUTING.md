# Contributing to node-sisp

Thanks for your interest in contributing.

## Bugs and feature requests

Open an issue at https://github.com/akira-io/node-sisp/issues. Include:

- What you expected to happen.
- What actually happened.
- A minimal reproduction.
- Versions: node-sisp, the language runtime, and the OS.

## Working on a pull request

1. Fork the repo and create a branch from `main`.
2. Add tests for the change.
3. Run the checks listed under [Running the checks locally](#running-the-checks-locally)
   before pushing.
4. Follow the [conventions](#conventions) below.
5. Open the PR against `main`. Keep the diff focused: refactors,
   feature work, and dependency bumps belong in separate PRs.

## Conventions

Rules marked CI fail the `conventions` check or the `test` matrix. The
others are checked in review.

- Conventional Commits on every commit: `type(scope): subject`, with type
  one of `feat`, `fix`, `perf`, `refactor`, `docs`, `style`, `test`, `ci`,
  `chore` (the groups in `cliff.toml`). Merge commits are ignored. (CI)
- A breaking change puts `!` before the colon: `feat(storage)!: rename the
  transactions table`. A `BREAKING CHANGE:` footer can explain it but does
  not replace the `!`.
- One subject per commit. Split unrelated changes into separate commits.
- No comments in TypeScript and JavaScript files (`.ts`, `.tsx`, `.mts`,
  `.cts`, `.js`, `.jsx`, `.mjs`, `.cjs`) under `src/`, `tests/` and
  `scripts/`. Name things so the code explains itself. Allowed: `// TODO:`,
  `// FIXME:`, `biome-ignore`, `@ts-expect-error`, `@ts-ignore`,
  `/// <reference ... />`, `/* v8 ignore ... */`, shebangs.
  Generated files (`*.generated.ts`) are exempt. (CI)
- At most 300 lines per file in `src/` and `tests/`, generated files
  excepted. Split the file rather than raising the limit. (CI, via
  `npm run lint`)
- A pull request that changes `src/` also changes `tests/`. (CI)
- No secrets in any commit of the pull request, checked with gitleaks. (CI)
- No emojis in code, docs, commit messages, or the pull request title and
  body. (CI)
- Match the formatter and linter output; no drive-by refactors in feature
  pull requests.

Greptile also reviews each pull request against the design rules in
`.greptile/config.json` (SOLID, DRY, KISS, naming, dead code, comments,
breaking-change markers, tests). Its comments do not block the merge.

### Running the checks locally

```bash
npm run typecheck
npm run lint
npm test
npm run check:conventions
```

`check:conventions` needs Node 22.6 or later. It checks the tracked files
and the commits between `origin/main` and `HEAD`; set `CONVENTIONS_BASE`
and `CONVENTIONS_HEAD` to check another range, and `PR_TITLE` and
`PR_BODY` to check pull request text. To scan for secrets, install
[gitleaks](https://github.com/gitleaks/gitleaks) and run:

```bash
gitleaks git --log-opts="origin/main..HEAD"
```

## npm dist-tags

Until a stable version ships, `latest` is the only npm dist-tag: every
prerelease publishes to it, and once a stable version is out, prereleases
publish to the tag named after their identifier (`beta`, `rc`). The publish
workflow fails when the registry disagrees and prints the exact
`npm dist-tag` command a maintainer runs by hand, because trusted publishing
cannot move tags.

## Generated fixtures and parity vectors

Some files are generated, not hand-edited. Regenerate them after the relevant upstream change and commit the result. Fingerprint parity with the PHP package is enforced by `tests/fixtures/golden-vectors.json`, generated from the real `laravel-sisp` 2.x code by `scripts/generate-golden-vectors.php`; regenerate it after upstream fingerprint changes.

```bash
git clone --branch 2.x https://github.com/akira-io/laravel-sisp /tmp/laravel-sisp-2x
php scripts/generate-golden-vectors.php > tests/fixtures/golden-vectors.json
php scripts/generate-countries.php
```

## License

By contributing, you agree that your contributions will be dual-licensed
under MIT and Apache-2.0, as described in [LICENSE-MIT](LICENSE-MIT) and
[LICENSE-APACHE](LICENSE-APACHE).
