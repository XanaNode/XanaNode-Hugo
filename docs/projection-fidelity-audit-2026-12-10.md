# Public projection fidelity audit — 2026-12-10

This implements the six priorities in the supplied XanaNode-Hugo browser audit. It verifies a local production build, not the deployed website.

## Changes

- Core search now requires a lexical match before importance affects ranking.
- Core viewer normalization converts trail steps and branch references to the same protocol IDs used by graph nodes. Short aliases are resolved only when unique.
- Hugo preserves trail identity and validated branch choices in shared URLs. Reload restores a paused player; it does not start speech automatically. Next offers a branch even at the last ordinary step.
- Imported record routes and machine-readable node filenames derive from the complete protocol identity, including namespace. Fixed-length SHA-256 keys avoid both duplicate-tail collisions and Windows path-length limits. Authored routes follow Hugo slugs; the build gate checks that every node URL exists.
- The legacy index and viewer feed use the same node/edge identities. Authored rendered HTML is added to the shared index, rather than maintaining another independent graph.
- Known protocol hyperlinks resolve to their public routes without declaring arbitrary URL schemes safe. Publication checks reject sanitizer placeholders.
- Transclusion details are visible and show source identity, content version, selector and tumbler. Source links navigate to and highlight the fragment. An explicit missing version no longer silently substitutes the latest version.
- Imported records use Core sharing policy. Edges to restricted records are removed after all packs load, preserving public cross-pack edges. Private authored Markdown fails preparation rather than allowing Hugo to publish it independently.
- Public downloads no longer copy entire imports, reports, packs or author-profile directories. Node files are written before packaging. Downloads use Core's native gzip/JSON `.substrate` format instead of a ZIP with that extension.
- Both bundled (`assets/js`) and standalone (`static/js`) viewer modules are synchronized from Core.
- Nested configuration parsing and equal-version schema source precedence are corrected. Canonical schemas recognize existing standards mappings and relationship directionality fields.
- The home page provides ordinary links before JavaScript loads.

## Verification

- Core basic and new publication regressions: **47 passed, 0 failed**.
- Local production output: **1,370 distinct node URLs, 1,398 HTML pages**. Every node URL resolves to a file. Legacy/index graph identities agree and have no dangling edge endpoints.
- No `ZgotmplZ` links, localhost canonical/social metadata, or live-reload scripts in the generated HTML.
- Real Edge browser: Protocol Artifacts trail completed, shared URL/reload retained context, both branching choices worked at 390px viewport and survived reload, exact transclusion source navigation worked, no JavaScript errors.
- This checkout's Protocol Artifacts trail contains **13 authored steps**, not the 14 reported in the external audit. A separate 14-step traversal regression also passes; authored content was not padded to match the report.
- Private EPUB fixture: public HTML, JSON and decoded downloadable files are scanned for the private marker. The private record and asset are omitted; a public link across two imported packs remains available.
- Native public archive reopened through Core: **1,370 nodes, 3,235 relationships, no loader errors** at the verified snapshot.

## Reproducing checks

Use a supported Hugo version (tested with Hugo Extended 0.150.1) and Node (tested with Node 24). Initialize the Core submodule for a standalone checkout. In the master workspace, runtime synchronization can use the sibling Core SDK; `XANANODE_SDK_ROOT` can select it explicitly.

```sh
npm run test:projection
npm run example:build
```

`example:build` prepares data, builds Hugo and runs the public-output gate. JavaScript is minified and fingerprinted by Hugo's JS pipeline. The extra HTML minifier flag is omitted because it stalled this environment's build.

For the private fixture's full Hugo build, set `XANANODE_HUGO` to the Hugo executable before running `test:projection`. The browser suite expects a production build at `tmp-audit-public`; run `node tools/tests/browser-regression.mjs` with Playwright installed (or `XANANODE_PLAYWRIGHT_MODULE` set to its module URL). It uses Edge by default; `XANANODE_BROWSER_CHANNEL` can override the channel.

The production audit gate can also inspect an arbitrary build directory:

```sh
node tools/tests/verify-public-build.mjs path/to/public
```

These tests cover the supplied audit cases. They are not a claim that every possible private-data convention or external media arrangement has been tested. Only the supported sharing policy is enforced. No deployment was performed.
