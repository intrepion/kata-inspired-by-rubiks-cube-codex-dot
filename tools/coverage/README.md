# Chromatic Cube coverage

With Node.js 24, run `npm ci --prefix tools/coverage --ignore-scripts` and
`npm run coverage`. The report covers authored executable lines and branch
alternatives in the deployed browser app: model.ts, session.ts, and game.ts.
The shipped JavaScript mirrors are checked against the pinned compiler, not
counted twice. Tests exercise the rules and app handlers using DOM stand-ins;
the existing CI job separately runs real Chromium.

GitHub Pages serves this game as static files. It does not execute server.py.
That loopback-only, no-cache server is for development preview and is not
part of the coverage denominator. No Python coverage is reported. Coverage
percentages are reported, not enforced as pass/fail thresholds.
