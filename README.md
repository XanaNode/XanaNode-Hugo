# XanaNode Hugo Theme

Created by [Christian Siefen](https://xananode.com/) for the [XanaNode project](https://xananode.com/).

This repository is a Hugo implementation of the XanaNode protocol.

Canonical protocol statement:

XanaNode is a protocol for independently authored knowledge substrates that preserve relationships, provenance, lineage, disagreement, and addressable fragments, so knowledge can move across tools and media without losing its structure.

The canonical protocol lives at [kingc95/xananode](https://github.com/kingc95/xananode). Use that repository as the source of truth for the core specs, schemas, governance model, registries, examples, and protocol proposals.

The renderer uses [kingc95/XanaNode-Core-SDK](https://github.com/kingc95/XanaNode-Core-SDK) as a Git submodule and validates generated protocol artifacts through the Core SDK. Core carries the canonical protocol schema submodule, so standalone Hugo users get the same protocol rules as Studio and Workspace.

This theme turns a Hugo content tree into a readable website plus machine-readable XanaNode substrate artifacts.

This project is an independent XanaNode-compatible renderer. Canonical specification: `https://github.com/XanaNode/XanaNode`. Theme/reference implementation code is licensed under `Apache-2.0`; the XanaNode name and logo remain project trademarks.

## Source Of Truth

Hugo now supports explicit authoring modes under `params.xananode.authoring_mode`:

- `substrate-first`: substrate and imported JSON are authoritative. Markdown is optional. If a Markdown node shadows an imported substrate node and differs on key fields, the prepare step fails loudly and tells you to edit the substrate source instead.
- `markdown-authoring`: Markdown/front matter is authoritative and Hugo derives substrate artifacts from it.
- `projection-only`: Hugo ignores node-authoring Markdown and publishes only the mounted/imported substrate data.

For the XanaNode stack, `substrate-first` is the normal mode. Markdown is there when you want authored renderer-side prose, not as a second competing source of truth.

## Repository substrate source

This repository now also emits its own explicit `substrate-source/` folder. That generated substrate treats the Hugo theme itself as a first-class XanaNode substrate so higher layers can federate with this projection layer instead of re-deriving Hugo facts ad hoc.

From `XanaNode-Master/`:

```bash
npm run hugo:build-substrate-source
```

From this repository directly:

```bash
node tools/build-substrate-source.mjs
```

That writes:

- `substrate-source/substrate.json`
- `substrate-source/nodes.json`
- `substrate-source/relationships.json`
- `substrate-source/nodes/*.json`
- preserved raw repository artifacts under `substrate-source/assets/raw/repository/`

## Proper Build

Run these from the `XanaNode-Hugo/` theme repository.

For the example site bundled with the theme, the normal production build is:

```bash
npm run example:build
```

That runs `npm run prepare` first, which validates Markdown-authored nodes plus imported protocol JSON, regenerates the protocol artifacts, and then runs Hugo against `exampleSite`.

Use this before publishing or checking the example:

```bash
npm run validate
npm run example:build
```

Use this for local theme/example development:

```bash
npm run example:dev
```

Do not use plain `hugo` by itself unless you already ran `npm run prepare`; otherwise generated protocol files can be stale.

## What It Publishes

A Hugo site using this theme can publish:

1. Human-readable HTML pages.
2. A Cytoscape-powered relationship graph.
3. The legacy Hugo viewer feed at `/index.json`.
4. Protocol artifacts:
   - `/substrate.json`
   - `/nodes-index.json`
   - `/relationships.json`
   - `/nodes/*.json`
   - `/substrate-bundle.json`
   - `/substrate-bundle.jsonl`
   - `/schemas/*.json`
5. Machine discovery endpoints:
   - `/.well-known/xananode`
   - `/.well-known/xananode.json`
   - `/robots.txt`
   - page-head discovery links for the protocol artifacts
6. Tumbler fragment data:
   - `/xananode-fragments.json`
7. Human-review suggestions for links and transclusions:
   - `/xananode-suggestions.json`
   - `/xananode-suggestions.md`
8. Optional portable substrate download:
   - `archives/<namespace>.substrate` by default when enabled in `params.xananode.downloadSubstrate`

The theme does not replace the protocol. It is one static-site renderer and validator for authoring a XanaNode-compatible substrate with Markdown, front matter, schemas, relationships, trails, sources, claims, media, and revisions.

## Repository Layout

```text
themes/xananode-hugo/
  archetypes/                 Starter node templates
  assets/                     Base CSS
  layouts/                    Hugo templates and JSON export
  static/js/xananode.js       Cytoscape-powered graph viewer
  static/schemas/             Bundled XanaNode schemas and registries
  tools/prepare-xananode.mjs  Hugo adapter that prepares Core-validated artifacts
  vendor/xananode-core/       Core SDK submodule used for protocol validation
  exampleSite/                Self-hosting example substrate
  package.json                Validation/build scripts for the example
```

## Protocol Alignment

The build tool validates generated substrate artifacts with `@xananode/core`. It also copies the latest protocol schemas from the Core SDK submodule into the example site's static output so the published Hugo site and the machine-readable artifacts stay aligned.

`tools/prepare-xananode.mjs` intentionally remains in this repository because it is Hugo-specific glue. It reads Hugo Markdown/front matter conventions, resolves Hugo shortcodes, writes files into Hugo's `data/` and `static/` folders, and prepares the viewer feed used by the theme. Protocol rules should live in Core; renderer concerns should stay here. If this script needs a protocol rule that Core does not expose, that rule belongs upstream in Core rather than being reimplemented permanently in Hugo.

Configured `params.xananode.links` are part of the site projection. Public links without an existing `node` are emitted as lightweight `source` nodes so the graph can represent project homes, social profiles, support pages, and documentation links with normal substrate identity. Set `private: true` or `generate_node: false` on a link when it should remain a UI link only.

Configured `params.xananode.downloadSubstrate` turns on an optional one-click download of the current portable substrate bundle. The button is rendered in the tools tray, and the build writes a `.substrate` archive containing the current substrate artifacts plus preserved substrate roots such as `imports/`, `packs/`, `reports/`, `schemas/`, generated `nodes/*.json`, and non-renderer media under `assets/`. The archive intentionally excludes the Hugo projection layer such as `content/`, `layouts/`, HTML output, and JavaScript renderer assets.

Generated link nodes can also connect back into the substrate with flat config keys:

```yaml
params:
  xananode:
    links:
      - label: "Support"
        url: "https://github.com/sponsors/example"
        summary: "Support ongoing substrate creation."
        relationship_type: "supports"
        relationship_target: "xananode"
```

Current generated protocol files include:

- `substrate.json`: substrate manifest with namespace, version, imports, and schema version.
- `nodes-index.json`: static-host friendly index of published node record files.
- `relationships.json`: typed protocol relationship records.
- `nodes/*.json`: per-node protocol records with incoming/outgoing relationship summaries.
- `substrate-bundle.json`: one mass JSON file with the manifest, all nodes, relationships, fragments, and review suggestions.
- `substrate-bundle.jsonl`: the same bundle in JSON Lines form for stream-oriented tools and current LLM workflows.
- `schemas/*.json`: canonical registries and substrate/report schemas.
- `xananode-viewer.json`: browser-ready read-only viewer feed derived from the protocol records.
- `.well-known/xananode`: the boring machine handshake for crawlers, validators, agents, and federation tooling.
- `robots.txt`: standard crawl hints plus XanaNode-specific discovery pointers.

## Import Protocol JSON

Hugo sites do not need to recreate every protocol object as Markdown.

Drop generated and validated protocol JSON into one of these source folders:

```text
imports/
data/imports/
data/xananode-imports/
```

Supported import shapes:

- A substrate node object.
- An array of substrate node objects.
- An object with a `nodes` array.
- A relationship-list object with a `relationships` array.
- An array of relationship objects.

Then run:

```bash
npm run validate
npm run build
```

The prepare step validates the effective substrate through Core, writes `/substrate.json`, `/nodes-index.json`, `/nodes/*.json`, `/relationships.json`, and updates `/xananode-viewer.json` for the browser.

It also writes discovery metadata so a site is both a human-facing viewer and a machine-facing protocol endpoint. Machines can start at `/.well-known/xananode` or the head links, then fetch `substrate.json`, `nodes-index.json`, and `relationships.json` without scraping the graph UI.

Use JSON or mounted substrates as the main authoring source whenever the substrate already exists. Use Markdown when you are deliberately authoring in `markdown-authoring` mode or adding renderer-side prose that does not compete with an imported substrate node.

If `authoring_mode` is `substrate-first` and a Markdown node tries to redefine an imported substrate node, the build fails on purpose. That is the guardrail that keeps “edit the substrate or edit the Markdown?” from becoming a permanent source of confusion.

Core owns the review logic. The Hugo prepare step asks `@xananode/core` to analyze the current substrate plus incoming packs for possible same-entity merges, incoming relationships that touch existing nodes, possible Markdown links, and possible transclusions. Hugo only formats those Core suggestions for static review.

The example site also includes a "Protocol Artifacts Trail" that explains the concrete files, reports, registries, extension model, and federation governance described by the protocol.

The bundled example uses protocol JSON substrates:

- `params.xananode.packs` in `exampleSite/hugo.yaml` mounts the protocol minimal substrate from the Core/Protocol submodule.
- In a `XanaNode-Master` development checkout, the example mounts `../../XanaNode-Canonical-Substrate` for the canonical XanaNode substrate. That repo is the source of truth; the Hugo theme does not own or copy it.
- `exampleSite/imports/lineage/` is the extended XanaNode lineage substrate layer, covering the historical and conceptual branches that lead into XanaNode.

These are intentionally not recreated as Markdown pages. They demonstrate substrate federation: a mounted substrate remains governed by its source repository, while a local imported substrate can later be merged after review. Generated or validated protocol JSON can be mounted or dropped into a Hugo site, merged with authored Markdown nodes, validated by Core, and rendered by the read-only viewer.

For fresh clones outside `XanaNode-Master`, use the Protocol registry target or Workspace federation tooling to clone the canonical substrate repository, then point `params.xananode.packs[].source` at that local checkout. The `.substrate` archive is a release/transmission artifact; the Git repository is preferred when you need current source history. In other words: Hugo should list substrate sources in config, then let Core resolve and validate them.

## Core Authoring Model

### Nodes

A node is a typed knowledge object. Core node types come from the protocol registry and include objects such as:

- `person`
- `concept`
- `claim`
- `source`
- `essay`
- `observation`
- `media`
- `project`
- `technology`
- `trail`
- `schema`
- `fragment`

### Relationships

Relationships are typed edges with meanings, inverses, categories, default weights, and default visibility.

Authors should normally define one direction:

```yaml
relationships:
  - type: explains
    target: knowledge-substrate
```

The validator warns when an inverse is manually duplicated elsewhere.

### Trails

A trail is a curated route through the graph:

```yaml
type: trail
nodes:
  - start-here
  - xananode
  - knowledge-substrate
```

### Tumbler-Addressed Transclusion

XanaNode supports stable authored fragments plus generated fallback fragments.

Prefer declaring important fragments in the source node front matter:

```yaml
fragments:
  - id: "0004"
    title: "Associative Trails Fragment"
    summary: "Bush's argument that knowledge systems need associative navigation and recall."
    text: "Bush argued that the growing record of knowledge required better associative methods for navigation and recall."
    selector:
      type: "semantic-anchor"
      value: "associative-trails-discussion"
```

Then transclude that stable fragment from Markdown:

```go-html-template
{{</* xana ref="as-we-may-think@v1/0004" */>}}
```

The build tool publishes that fragment with protocol metadata:

```text
xananode.example:source/as-we-may-think#fragment/0004
```

It also emits a protocol `fragment` node and a `transcludes` relationship for shortcode usage.

For convenience, the generator still creates position-based fallback fragments:

```text
xana://node-id@v1/1.2-1.4
```

That means:

```text
node-id   = stable node identifier
@v1       = version
/1.2-1.4  = generated block range inside that version
```

Generated ranges are useful for drafts and review suggestions, but authored fragment ids are safer for stable quotation identity because paragraph numbering can drift after edits.

Fragments are not limited to paragraph-like chunks. Across the protocol, a selector may also point to:

- a quoted sentence or exact text span
- a word or character range
- a page or bounded document region
- an audio/video time segment
- an image or media region

In practice that means the tumbler remains the durable address, while the selector carries the granular locating detail for that source version. If you later build a richer viewer, the same fragment can still resolve cleanly.

## Automatic Review Suggestions

The build tool scans Markdown for possible links and transclusions, but it does not rewrite content.

It suggests:

- The first mention of another node title or alias on a page.
- Case-insensitive matches, such as `xananode` matching `XanaNode`.
- No self-links.
- No duplicate suggestions for the same target node on the same page.
- No matches inside existing Markdown links, images, inline code, fenced code, HTML anchors, or Hugo shortcodes.
- Potential transclusions when duplicated fragment text appears in another node.

Suggestions are written for human approval:

```text
data/xananode_suggestions.json
static/xananode-suggestions.json
static/xananode-suggestions.md
```

Every suggestion is marked `approved: false`. Apply approved changes manually or with a future review tool.

Official authoring tools should go one step further when a user intentionally pastes quoted source material into a node: create or reuse the fragment immediately, preserve the direction with a `transcludes` relationship, and let the person confirm the result instead of forcing a later cleanup pass.

## Quick Start

```bash
git submodule update --init --recursive
npm install
npm run validate
npm run example:dev
```

The example site is intentionally small enough to copy: it shows how XanaNode nodes, relationships, trails, schemas, and generated protocol artifacts render in Hugo. The fuller XanaNode doctrine, lineage, and implementation stack should be treated as a substrate layer that can be mounted when a site wants that layer.

To generate the optional canonical pack from the current example substrate:

```bash
npm run pack:canonical
```

That writes `exampleSite/packs/xananode-canonical/`. It is present as an opt-in substrate source in `exampleSite/hugo.yaml` with `enabled: false`; flip that to `true` when you want Hugo to mount it. In normal use, Workspace should provide the substrate chooser and import/merge review flow, while Core enforces the protocol behavior and Hugo renders the resulting artifacts.

## Use This Theme In Another Hugo Site

```bash
hugo new site my-substrate
cd my-substrate
git init
git submodule add https://github.com/XanaNode/XanaNode-Hugo.git themes/xananode-hugo
git submodule update --init --recursive themes/xananode-hugo
cp themes/xananode-hugo/exampleSite/hugo.yaml ./hugo.yaml
npm init -y
npm install --save-dev ./themes/xananode-hugo/vendor/xananode-core ajv gray-matter glob
```

Add scripts to your site's `package.json`:

```json
{
  "scripts": {
    "prepare": "node themes/xananode-hugo/tools/prepare-xananode.mjs .",
    "validate": "node themes/xananode-hugo/tools/prepare-xananode.mjs .",
    "dev": "npm run prepare && hugo server",
    "build": "npm run prepare && hugo --gc --minify"
  }
}
```

Then either:

- mount/import an existing substrate and run in `substrate-first`, or
- create content nodes under `content/` and run in `markdown-authoring`.

## White-Labeling The Example

The example site is meant to teach the model. For a real project, copy its
configuration as a starting point, then replace the XanaNode example identity in
your site's `hugo.yaml`.

The main knobs live under `params.xananode`:

```yaml
params:
  description: "Your public site description for search engines and previews."
  author: "Your team or organization"
  tagline: "Your site tagline"
  image: "your-social-card.png"
  analytics:
    gtag: "G-XXXXXXXXXX"
    plausibleDomain: "example.org"
  xananode:
    namespace: "example.org"
    authoring_mode: "substrate-first"
    homeNode: "welcome"
    brand:
      name: "Your Project"
      tagline: "Your relationship-first knowledge base"
      icon: "your-icon.svg"
      homeLabel: "Go to the project home node"
      attributionLabel: "Your Project"
      attributionText: "example.org"
      attributionUrl: "https://example.org"
    searchPrompts:
      - "explore the project archive"
      - "trace a claim to its source"
      - "follow a trail"
    downloadSubstrate:
      enabled: true
      label: "Download current substrate"
      path: "archives/example.org.substrate"
```

`homeNode` is the stable node id used when a visitor opens the bare site URL or
clicks the brand/home button. If it is missing or points to a node that does not
exist, the viewer falls back to `start-here`, then to the first available node.

Keep `namespace` stable once published. It becomes part of protocol ids,
fragment addresses, generated node records, and federation references.

`authoring_mode` decides what Hugo treats as authoritative:

- `substrate-first`: imported substrate data wins; Markdown duplicates are rejected.
- `markdown-authoring`: Markdown/front matter wins and Hugo derives substrate artifacts from it.
- `projection-only`: Hugo ignores node-authoring Markdown and only projects substrate data.

Optional packs live under `params.xananode.packs`:

```yaml
params:
  xananode:
    packs:
      - id: "xananode.canonical"
        source: "packs/xananode-canonical"
        mode: "mounted"
        enabled: false
```

Use `mounted` when the pack should remain externally governed, `imported` when generated local artifacts should include copied pack records with provenance, and `merged` when Workspace/Core should reconcile identity and conflicts through review. `absorbed` remains a legacy alias for `imported`, but new configs should not use it.

White-label the content too:

- Replace or remove the example nodes under `content/`.
- Keep any example node only if it is genuinely part of your substrate.
- Mount optional XanaNode packs instead of copying canonical XanaNode content into your own substrate.
- Replace `xananode-icon.svg`, social images, and brand copy.
- Update `params.keywords`, analytics settings, and `baseURL`.
- Choose a default visual mode from the in-browser settings; reader choices are
  stored locally per browser.

## Static-Site Rule

XanaNode does not require an API, database, or user account system.

The static build does the enforcement:

- Schema registries validate.
- Node types validate.
- Relationship types validate.
- Targets validate.
- Duplicate authored inverses warn.
- Tumbler references validate.
- Fragment data generates.
- Link/transclusion suggestions generate for review.
- Hugo publishes HTML, `/index.json`, and protocol artifacts.

## Related Repositories

- Protocol source of truth: [kingc95/xananode](https://github.com/kingc95/xananode)
- Core SDK: [kingc95/XanaNode-Core-SDK](https://github.com/kingc95/XanaNode-Core-SDK)
- This repository: a Hugo theme and example substrate implementation of that protocol

## Philosophy

HTML made documents easy to publish.

XanaNode tries to make relationships easy to publish.

The goal is not to replace prose. The goal is to let prose, claims, sources, trails, media, schemas, reports, and revisions remain connected in a form humans can read and machines can follow.

## Public projection checks

Run `npm run test:projection` for search, trail, namespace and private-export regressions. `npm run example:build` also checks the finished site for missing/colliding node URLs, dangling index edges, sanitizer placeholder links and development-server metadata.

Public `.substrate` downloads use the Core-native archive format and exclude raw import/report trees. Private records belong in substrate packs with `sharing.shareable: false` or `sharing.scope: private`; private authored Markdown stops the publication build.

See [the projection fidelity audit](docs/projection-fidelity-audit-2026-12-10.md) for implementation details, browser checks and reproduction commands.
