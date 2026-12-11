import { projectionEdgePath, projectionEdgeArrowPoints } from "./projection.js";
import {
    buildSharedViewerTreeMarkup,
    applyViewerPlaybackBranchChoice,
    applyViewerPlaybackSelection,
    buildReadableTravelOverlayMarkup,
    buildViewerPathStory,
    buildViewerGraphModel,
    buildViewerTravelPlan,
    closeViewerPathExplorer,
    closeViewerTrailPlaybackSession,
    createProjectionRegistry,
    createViewerPathState,
    createViewerPlaybackSessionForNode,
    executeViewerPathQuery,
    findViewerTrailContext,
    getViewerTimedDwellMs,
    getViewerTrailBranches,
    findViewerConnectivePaths,
    getViewerTrailLeadId,
    getViewerTrailPlaylistNodeIds,
    normalizeViewerCanvasSize,
    jumpViewerPlaybackSession,
    openViewerPathExplorer,
    pickNextViewerTourNode,
    pickNextViewerTrailNode,
    projectionEdgeLabelPoint,
    resolveProjectionNodeCollisions,
    resolveViewerNodeSelection,
    scoreViewerEdge,
    setViewerPathAllowReverse,
    setViewerPathEndpointFromFocus,
    setViewerPathMaxDepth,
    setViewerTrailPlayback,
    startViewerPlaybackSessionForNode,
    stopViewerPlaybackSession,
    swapViewerPathEndpoints,
    toggleViewerTrailPlaybackSession,
    updateViewerPathField,
    viewerGraphPointFromClient,
    buildSharedViewerProjectionState,
    DEFAULT_VIEWER_GRAPH_VIEWPORT,
    fitSharedViewerGraphViewport,
    measureViewerCanvasSize,
    buildSharedViewerControlsMarkup,
    buildSharedViewerDepthControlsMarkup,
    buildSharedViewerSearchState,
    materializeSharedViewerRelationships,
    prepareSharedViewerNodes,
    viewerRelationshipPhrase
} from "./viewer-app.js";
(function () {
    const graphEl = document.getElementById("xana-graph");
    const panelEl = document.getElementById("xana-panel");

    if (!graphEl || !panelEl) return;

    // Pending stagedReveal timer IDs — cleared on every new reveal so
    // in-flight timers from a previous navigation never fire against the new graph.
    let _revealTimers = [];

    // Monotonic counter bumped on every renderVisibleGraph call.
    // travelToNode captures its value at call time and bails out if it changes,
    // preventing stale zoom-complete callbacks from firing against a new graph.
    let _navGen = 0;

    // Tour timers — managed outside state so they survive renderVisibleGraph rebuilds.
    let _tourTimer = null;
    let _tourScrollInterval = null;
    let _aliveTimer = null;
    let _narrationAdvanceTimer = null;
    let _playbackCycle = 0;
    let TOUR_DWELL_MS = 9000;     // ms between node hops — updated by speed input
    const NARRATION_AFTER_END_PAUSE_MS = 1200;

    const STORAGE_KEYS = {
        panelWidth: "xananode.panelWidth",
        graphZoom: "xananode.graphZoom",
        viewerMode: "xananode.viewerMode",
        edgeScope: "xananode.edgeScope",
        edgeLabels: "xananode.edgeLabels",
        graphPan: "xananode.graphPan",
        searchQuery: "xananode.searchQuery",
        enabledTypes: "xananode.enabledTypes",
        enabledMediaTypes: "xananode.enabledMediaTypes",
        enabledRelationshipTypes: "xananode.enabledRelationshipTypes",
        enabledSubtypes: "xananode.enabledSubtypes",
        depth: "xananode.depth",
        connectionsOpen: "xananode.connectionsOpen",
        tourSpeed: "xananode.tourSpeed",
        tourMode: "xananode.tourMode",
        colorTheme: "xananode.colorTheme",
        uiDensity: "xananode.uiDensity",
        readerFontScale: "xananode.readerFontScale",
        graphAtmosphere: "xananode.graphAtmosphere",
        ttsNarrator: "xananode.ttsNarrator",
        ttsVoice: "xananode.ttsVoice",
        ttsRate: "xananode.ttsRate",
        ttsPitch: "xananode.ttsPitch",
        ttsDetail: "xananode.ttsDetail",
        interfaceTourCompleted: "xananode.interfaceTourCompleted"
    };

    const COOKIE_KEYS = {
        interfaceTourCompleted: "xananode_interface_tour_completed"
    };

    const DISPLAY_DEFAULTS = Object.freeze({
        viewerMode: "map",
        edgeScope: "paths",
        edgeLabels: "nearby",
        colorTheme: "dark",
        uiDensity: "comfortable",
        readerFontScale: 100,
        graphAtmosphere: "still",
        tourMode: "narration",
        ttsNarrator: true,
        ttsVoice: "",
        ttsRate: 0.95,
        ttsPitch: 1,
        ttsDetail: "full"
    });

    const DEFAULT_SEARCH_PROMPTS = [
        "explore the knowledge substrate",
        "trace an idea across sources",
        "follow a claim to evidence",
        "compare connected nodes",
        "search for provenance",
        "map a trail through context"
    ];

    const THEME_CONFIG = normalizeThemeConfig(window.XanaNodeTheme);
    const SEARCH_PROMPTS = THEME_CONFIG.searchPrompts.length
        ? THEME_CONFIG.searchPrompts
        : DEFAULT_SEARCH_PROMPTS;

    const FILTER_SCHEMA_VERSION = 3;

    function normalizeThemeConfig(config) {
        const raw = config && typeof config === "object" ? config : {};
        const brand = raw.brand && typeof raw.brand === "object" ? raw.brand : {};
        const prompts = Array.isArray(raw.searchPrompts)
            ? raw.searchPrompts
                .map((prompt) => String(prompt || "").trim())
                .filter(Boolean)
            : [];

        return {
            namespace: String(raw.namespace || "").trim(),
            homeNode: String(raw.homeNode || "start-here").trim() || "start-here",
            brand: {
                name: String(brand.name || "XanaNode"),
                tagline: String(brand.tagline || "Relationships preserve knowledge"),
                icon: String(brand.icon || "/xananode-icon.svg"),
                homeLabel: String(brand.homeLabel || "Go to home node"),
                attributionLabel: String(brand.attributionLabel || brand.name || "XanaNode"),
                attributionText: String(brand.attributionText || "xananode.com"),
                attributionUrl: String(brand.attributionUrl || "https://xananode.com")
            },
            links: normalizeThemeLinks(raw.links || brand.links || []),
            downloadSubstrate: normalizeDownloadSubstrate(raw.downloadSubstrate, String(raw.namespace || "").trim()),
            searchPrompts: prompts
        };
    }

    function normalizeDownloadSubstrate(value, namespace = "") {
        const basePath = `archives/${namespace || "substrate"}.substrate`;
        if (!value || value === false) {
            return {
                enabled: false,
                label: "Download current substrate",
                path: basePath,
                url: `/${basePath}`,
                filename: `${namespace || "substrate"}.substrate`,
                includeViewerArtifacts: false
            };
        }

        const raw = value && typeof value === "object" ? value : { enabled: value };
        const enabled = typeof raw.enabled === "boolean" ? raw.enabled : Boolean(raw.enabled ?? value);
        const path = String(raw.path || basePath).replace(/^\/+/, "");
        return {
            enabled,
            label: String(raw.label || "Download current substrate"),
            path,
            url: `/${path}`,
            filename: String(raw.filename || path.split("/").pop() || `${namespace || "substrate"}.substrate`),
            includeViewerArtifacts: Boolean(raw.includeViewerArtifacts || raw.include_viewer_artifacts || false)
        };
    }

    function normalizeThemeLinks(links) {
        if (!Array.isArray(links)) return [];

        return links
            .map((link) => {
                const raw = link && typeof link === "object" ? link : {};
                const label = String(raw.label || raw.title || "").trim();
                const node = String(raw.node || raw.nodeId || "").trim();
                const url = String(raw.url || raw.href || "").trim();

                if (!label || (!node && !url)) return null;

                return { label, node, url };
            })
            .filter(Boolean);
    }

    function resolveHomeNodeId(allNodes, nodeIds = new Set(allNodes.map((node) => node.id))) {
        const resolve = configured => {
            if (nodeIds.has(configured)) return configured;
            const matches = allNodes.filter(node => node.local_id === configured ||
                String(node.id).split("/").at(-1) === configured);
            const local = matches.filter(node => String(node.id).startsWith(`${THEME_CONFIG.namespace}:`));
            return local.length === 1 ? local[0].id : matches.length === 1 ? matches[0].id : null;
        };
        return resolve(THEME_CONFIG.homeNode) || resolve("start-here") || allNodes[0]?.id || "";
    }

    // Fallback valid types — overridden at runtime by /schemas/xananode-node-types.json
    // Note: "artifact" is intentionally absent — existing artifact nodes will be flagged.
    let VALID_NODE_TYPES = new Set([
        "person", "concept", "claim", "source", "essay", "observation",
        "media", "event", "place", "organization", "project", "technology",
        "publication", "community", "relationship", "revision", "trail", "schema"
    ]);

    // Fallback valid relationship types — overridden at runtime by /schemas/xananode-relationship-types.json
    let VALID_RELATIONSHIP_TYPES = new Set([
        "defines", "defined_by", "has_claim", "claim_of",
        "supports", "supported_by", "contradicts", "contradicted_by",
        "demonstrates", "demonstrated_by", "documents", "documented_by",
        "evidence_for", "has_evidence", "derived_from", "originates",
        "derives", "derived_from", "derived_into", "originates",
        "extends", "extended_by", "created", "created_by",
        "authored", "authored_by", "coined", "coined_by",
        "implements", "implemented_by", "preserves", "preserved_by",
        "enables", "enabled_by",
        "cites", "cited_by", "quotes", "quoted_by",
        "mentions", "mentioned_by", "participated_in", "had_participant",
        "spoke_at", "featured_speaker", "features", "featured_in",
        "influenced", "influenced_by", "popularized", "popularized_by",
        "anticipated", "anticipated_by",
        "contrasts_with", "alternative_to", "parallel_to",
        "explains", "explained_by", "context_for", "has_context",
        "motivated", "motivated_by",
        "arrives_at", "arrived_from",
        "part_of", "contains", "depends_on", "dependency_of", "required_by",
        "requires", "required_for",
        "depicts", "depicted_by", "represented_by", "represents",
        "used_as_primary_media_for", "has_primary_media",
        "occurred_at", "site_of",
        "preceded", "followed", "contemporary_of",
        "friend_of", "collaborated_with", "interviewed", "interviewed_by",
        "approved", "approved_by", "disputes", "disputed_by",
        "supersedes", "superseded_by", "related_to"
    ]);

    const RELATIONSHIP_TYPE_ALIASES = Object.freeze({
        situates: "context_for",
        contextualizes: "context_for",
        interprets: "explains",
        fundamental_to: "part_of",
        core_to: "part_of",
        instance_of: "included_in",
        used_for: "enables",
        produced_by: "created_by",
        associated_with: "related_to",
        featured: "features",
        contributed_by: "influenced_by",
        contributes_to: "influenced",
        predecessor_to: "derived_from",
        follows: "followed",
        followed_by: "preceded",
        traces: "derived_from",
        evolved_into: "derived_into",
        named_after: "derived_from",
        cofounded: "created_by",
        founded: "created",
        hosted_by: "presented_by",
        portrayed: "depicted_by",
        influences: "influenced",
        contributed_to: "participated_in",
        proposes: "proposed",
        introduces: "introduced",
        used_in: "used_by",
        used_objective: "uses",
        foundation_for: "enables",
        subclass_of: "extends",
        addresses: "related_to",
        demonstrated_in: "demonstrated_by",
        realizes: "implements",
        visualizes: "represents",
        generalizes: "extends",
        improves: "refines",
        formalizes: "defines",
        covers: "discusses",
        referenced_in: "mentioned_by",
        mentioned_in: "mentioned_by",
        starts_at: "starts_with",
        traverses: "includes",
        converges_at: "arrives_at",
        ends_at: "arrives_at"
    });

    const DEFAULT_MEDIA_TYPES = [
        "image",
        "svg",
        "video",
        "audio",
        "document",
        "diagram",
        "screenshot"
    ];

    const PATH_MAX_HOPS = 24;

    const TYPE_SECTION_PATHS = {
        artifact: "artifacts",
        claim: "claims",
        concept: "concepts",
        essay: "essays",
        event: "events",
        media: "media",
        observation: "observations",
        organization: "organizations",
        person: "people",
        project: "projects",
        schema: "schemas",
        source: "sources",
        technology: "technologies",
        trail: "trails"
    };

    const TYPE_PALETTE = {
        essay: { bg: "#f59ec3", fg: "#1f1020", outline: "#ffe3f0" },
        concept: { bg: "#91f2a6", fg: "#062010", outline: "#dcffe4" },
        source: { bg: "#57707f", fg: "#eef9ff", outline: "#bdefff" },
        person: { bg: "#8bd3ff", fg: "#071827", outline: "#d8f1ff" },
        observation: { bg: "#ef476f", fg: "#2a0610", outline: "#ffd7e0" },
        trail: { bg: "#fb8500", fg: "#241100", outline: "#ffe3be" },
        project: { bg: "#ffd166", fg: "#1d1500", outline: "#fff0c2" },
        artifact: { bg: "#a7f3d0", fg: "#042016", outline: "#dcfff0" },
        organization: { bg: "#f0abfc", fg: "#1e1028", outline: "#fde8ff" },
        media: { bg: "#55d6be", fg: "#04201a", outline: "#dcfff8" },
        claim: { bg: "#ff6b6b", fg: "#1a0000", outline: "#ffe0e0" },
        event: { bg: "#f59e0b", fg: "#1a0a00", outline: "#fff3e0" },
        place: { bg: "#84cc16", fg: "#0a1a00", outline: "#e8ffe0" },
        technology: { bg: "#06b6d4", fg: "#04131a", outline: "#d9fbff" },
        publication: { bg: "#a78bfa", fg: "#140f22", outline: "#ede3ff" },
        community: { bg: "#fb923c", fg: "#201006", outline: "#ffe7d6" },
        relationship: { bg: "#ec4899", fg: "#240812", outline: "#ffd8ea" },
        revision: { bg: "#94a3b8", fg: "#0f172a", outline: "#dde5f2" },
        schema: { bg: "#e2e8f0", fg: "#111827", outline: "#ffffff" }
    };

    const ACCESSIBLE_TYPE_PALETTE = {
        essay: { bg: "#cc79a7", fg: "#1a0712", outline: "#ffd8ed" },
        concept: { bg: "#009e73", fg: "#001f17", outline: "#bfffea" },
        source: { bg: "#0072b2", fg: "#eef9ff", outline: "#bdefff" },
        person: { bg: "#56b4e9", fg: "#061823", outline: "#d8f2ff" },
        observation: { bg: "#d55e00", fg: "#250d00", outline: "#ffd9c7" },
        trail: { bg: "#f0e442", fg: "#1d1a00", outline: "#fffbc5" },
        project: { bg: "#0072b2", fg: "#001524", outline: "#c7ecff" },
        artifact: { bg: "#009e73", fg: "#001f17", outline: "#bfffea" },
        organization: { bg: "#cc79a7", fg: "#1a0712", outline: "#ffd8ed" },
        media: { bg: "#56b4e9", fg: "#061823", outline: "#d8f2ff" },
        claim: { bg: "#d55e00", fg: "#250d00", outline: "#ffd9c7" },
        event: { bg: "#e69f00", fg: "#211500", outline: "#ffe6ad" },
        place: { bg: "#009e73", fg: "#001f17", outline: "#bfffea" },
        technology: { bg: "#0072b2", fg: "#001524", outline: "#c7ecff" },
        publication: { bg: "#cc79a7", fg: "#1a0712", outline: "#ffd8ed" },
        community: { bg: "#f0e442", fg: "#1d1a00", outline: "#fffbc5" },
        relationship: { bg: "#0072b2", fg: "#001524", outline: "#c7ecff" },
        revision: { bg: "#999999", fg: "#111827", outline: "#eeeeee" },
        schema: { bg: "#f7f7f7", fg: "#111827", outline: "#ffffff" }
    };

    function sourcePlatformFor(url) {
        try {
            const parsed = new URL(url);
            const host = parsed.hostname.replace(/^www\./, "").toLowerCase();
            const path = parsed.pathname.toLowerCase();

            if (host === "github.com" && path.startsWith("/sponsors/")) {
                return { key: "support", label: "Support", glyph: "$", color: "#55d6be", text: "#04201a" };
            }
            if (host === "github.com") return { key: "github", label: "GitHub", glyph: "GH", color: "#f8fafc", text: "#0f172a" };
            if (host === "youtube.com" || host === "youtu.be") return { key: "youtube", label: "YouTube", glyph: "YT", color: "#ff0033", text: "#ffffff" };
            if (host === "x.com" || host === "twitter.com") return { key: "x", label: "X", glyph: "X", color: "#f8fafc", text: "#0f172a" };
            if (host === "linkedin.com") return { key: "linkedin", label: "LinkedIn", glyph: "in", color: "#0a66c2", text: "#ffffff" };
            if (host === "mastodon.social" || host.endsWith(".social")) return { key: "social", label: "Social", glyph: "@", color: "#6364ff", text: "#ffffff" };
            if (host.includes("patreon")) return { key: "support", label: "Support", glyph: "$", color: "#ff424d", text: "#ffffff" };
            if (host.includes("opencollective")) return { key: "support", label: "Support", glyph: "$", color: "#7fadf2", text: "#071827" };

            return { key: "web", label: "Website", glyph: "↗", color: "#55d6be", text: "#04201a" };
        } catch (_) {
            return null;
        }
    }

    function sourcePlatformBadgeSvg(platform) {
        if (!platform) return "";
        const glyph = escapeHtml(platform.glyph || "↗");
        const color = platform.color || "#55d6be";
        const text = platform.text || "#04201a";
        const fontSize = glyph.length > 1 ? 13 : 17;
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect x="2" y="2" width="28" height="28" rx="8" fill="${color}" stroke="rgba(5,7,10,.72)" stroke-width="2"/><text x="16" y="21" text-anchor="middle" font-family="Arial, sans-serif" font-size="${fontSize}" font-weight="800" fill="${text}">${glyph}</text></svg>`;
        return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    }

    Promise.all([
        loadViewerData(),
        fetch("/schemas/xananode-node-types.json").then((r) => r.json()).catch(() => null),
        fetch("/schemas/xananode-relationship-types.json").then((r) => r.json()).catch(() => null),
        fetch("/xananode-fragments.json").then(r => r.json()).catch(() => ({}))
    ])
        .then(([data, nodeSchema, relSchema, fragments]) => {
            if (nodeSchema?.node_types) {
                VALID_NODE_TYPES = new Set(nodeSchema.node_types.map((t) => t.type));
            }
            if (relSchema?.relationship_types) {
                VALID_RELATIONSHIP_TYPES = new Set();
                relSchema.relationship_types.forEach((entry) => {
                    if (entry?.type) {
                        VALID_RELATIONSHIP_TYPES.add(entry.type);
                    }
                    if (entry?.inverse) {
                        VALID_RELATIONSHIP_TYPES.add(entry.inverse);
                    }
                });
            }
            init({ ...data, fragments }, nodeSchema, relSchema);
        })
        .catch((err) => {
            graphEl.innerHTML = `<p class="xana-error">${escapeHtml(err.message)}</p>`;
        });

    function loadViewerData() {
        const renderedIndexPromise = fetch("/index.json")
            .then((res) => {
                if (!res.ok) throw new Error(`Could not load /index.json (${res.status}).`);
                return res.json();
            })
            .catch(() => null);

        return fetch("/xananode-viewer.json")
            .then((res) => {
                if (!res.ok) throw new Error(`Could not load /xananode-viewer.json (${res.status}).`);
                return res.json();
            })
            .then((viewerData) => renderedIndexPromise.then((renderedIndex) => mergeRenderedHugoData(viewerData, renderedIndex)))
            .catch(() => renderedIndexPromise.then((renderedIndex) => {
                if (!renderedIndex) throw new Error("Could not load /xananode-viewer.json or /index.json.");
                return renderedIndex;
            }));
    }

    function mergeRenderedHugoData(viewerData, renderedIndex) {
        if (!viewerData || (!renderedIndex?.nodes?.length && !renderedIndex?.edges?.length)) return viewerData;

        const renderedById = new Map();
        for (const node of renderedIndex.nodes || []) {
            if (!node) continue;
            if (node.id) renderedById.set(String(node.id), node);
            if (node.protocol_id) renderedById.set(String(node.protocol_id), node);
        }

        const mergedEdges = [];
        const seenEdgeKeys = new Set();
        for (const edge of [...(viewerData.edges || []), ...(renderedIndex.edges || [])]) {
            if (!edge) continue;
            const key = `${String(edge.source || "")}::${String(edge.type || "related_to")}::${String(edge.target || "")}`;
            if (seenEdgeKeys.has(key)) continue;
            seenEdgeKeys.add(key);
            mergedEdges.push(edge);
        }

        return {
            ...viewerData,
            nodes: (viewerData.nodes || []).map((node) => {
                const rendered = renderedById.get(String(node.id)) || renderedById.get(String(node.protocol_id));
                if (!rendered) return node;
                return {
                    ...node,
                    html: rendered.html || node.html,
                    content: rendered.content || node.content,
                    url: rendered.url || node.url,
                    section: rendered.section || node.section
                };
            }),
            edges: mergedEdges
        };
    }

    function getTypeSectionHref(type) {
        const section = TYPE_SECTION_PATHS[(type || "").toLowerCase()];
        return section ? `/${section}/` : "";
    }

    function renderTypeBadge(type, sizeClass = "") {
        const safeType = escapeHtml(type || "");
        const label = escapeHtml(type || "node");
        const href = getTypeSectionHref(type);
        const classes = ["xana-type-badge", sizeClass].filter(Boolean).join(" ");

        if (!href) {
            return `<span class="${classes}" data-type="${safeType}">${label}</span>`;
        }

        return `<a class="${classes} xana-type-badge-link" data-type="${safeType}" href="${href}" title="Browse ${label} nodes">${label}</a>`;
    }

    function subtypeLabel(value) {
        return String(value || "")
            .replace(/^[a-z][a-z0-9_-]*:/, "")
            .replaceAll("_", " ")
            .replaceAll("-", " ");
    }

    function humanLabel(value) {
        const text = subtypeLabel(value);
        return text.charAt(0).toUpperCase() + text.slice(1);
    }

    function renderSubtypeBadges(node) {
        const values = [
            node.subtype,
            ...(Array.isArray(node.subtypes) ? node.subtypes : [])
        ].filter(Boolean);
        const unique = [...new Set(values.map((value) => String(value).trim()).filter(Boolean))];
        if (!unique.length) return "";

        return `
            <div class="xana-subtype-badges">
                ${unique.map((value) => `<span class="xana-subtype-badge" data-subtype="${escapeHtml(value)}">${escapeHtml(subtypeLabel(value))}</span>`).join("")}
            </div>
        `;
    }

    function renderYouTubeEmbed(url, linkText = "Watch on YouTube") {
        if (!url) return "";

        const match = String(url).match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/))([^?&/]+)/i);
        if (!match || !match[1]) {
            return `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(linkText)}</a>`;
        }

        const videoId = match[1];
        const safeUrl = escapeHtml(url);
        const safeText = escapeHtml(linkText);

        return `
            <div class="xana-youtube-embed">
                <div class="xana-youtube-embed__frame">
                    <iframe
                        src="https://www.youtube-nocookie.com/embed/${videoId}"
                        title="YouTube video player"
                        loading="lazy"
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                        allowfullscreen>
                    </iframe>
                </div>
                <a class="xana-youtube-embed__link" href="${safeUrl}" target="_blank" rel="noopener noreferrer">${safeText}</a>
            </div>
        `;
    }

    function relationshipTypesFromEdges(edges = []) {
        const types = new Set();
        for (const edge of edges) {
            const type = String(edge?.type || "").trim();
            if (type) types.add(type);
        }
        return [...types].sort((a, b) => humanLabel(a).localeCompare(humanLabel(b)));
    }

    function subtypesFromNodes(nodes = []) {
        const values = new Set();
        for (const node of nodes) {
            if (node?.subtype) values.add(String(node.subtype));
            if (Array.isArray(node?.subtypes)) {
                node.subtypes.forEach((subtype) => {
                    if (subtype) values.add(String(subtype));
                });
            }
            if (Array.isArray(node?.facets)) {
                node.facets.forEach((facet) => {
                    if (facet) values.add(String(facet));
                });
            }
        }
        return [...values].sort((a, b) => humanLabel(a).localeCompare(humanLabel(b)));
    }

    function init(data, nodeTypesData, relationshipTypesData) {
        const allNodes = prepareSharedViewerNodes(Array.isArray(data.nodes) ? data.nodes : []);
        const nodeTypeColors = buildTypeColorMap(nodeTypesData);
        const relationshipTypeStyles = buildRelationshipStyleMap(relationshipTypesData);
        const projectionRegistry = createProjectionRegistry({
            nodeTypes: Array.isArray(nodeTypesData?.node_types) ? nodeTypesData.node_types : [],
            relationshipTypes: Array.isArray(relationshipTypesData?.relationship_types) ? relationshipTypesData.relationship_types : []
        });
        const nodeIds = new Set(allNodes.map((node) => node.id));

        // allEdgesRaw: every edge as declared in frontmatter — used by audit to detect
        // dangling references. allEdges: only edges where both endpoints exist — used
        // for graph rendering and layout.
        const allEdgesRaw = materializeSharedViewerRelationships(
            allNodes,
            Array.isArray(data.edges) ? data.edges : []
        , {
            normalizeId: (value) => String(value || "").trim().toLowerCase()
        });
        const allEdges = allEdgesRaw.map(normalizeRelationshipEdge).filter((edge) => {
            return nodeIds.has(edge.source) && nodeIds.has(edge.target);
        });

        hydrateMedia(allNodes);

        window.__xanaAllNodes = allNodes;
        window.__xanaAllEdges = allEdges;

        // Resolve the requested node from the URL. The current public route is
        // type-aware (for example /concept/knowledge-substrate/), with support
        // for old /node/<id> links as a compatibility alias.
        const rawRequested = nodeIdFromUrl(allNodes);
        // Try the raw ID, then strip a leading "node/" segment in case of a doubled prefix.
        const requestedNode = rawRequested && (
            nodeIds.has(rawRequested)
                ? rawRequested
                : nodeIds.has(rawRequested.replace(/^node\//, ""))
                    ? rawRequested.replace(/^node\//, "")
                    : null
        );

        const homeNodeId = resolveHomeNodeId(allNodes, nodeIds);

        // Use the requested node if resolved; fall back to the configured home only when
        // there is genuinely no URL node (e.g. landing on the bare home page).
        let focusId = requestedNode
            ? requestedNode
            : rawRequested
                ? (nodeIds.has(rawRequested) ? rawRequested : homeNodeId)
                : homeNodeId;

        if (!nodeIds.has(focusId)) {
            focusId = allNodes[0]?.id || "";
        }

        const savedTypes = loadSavedTypeFilters(allNodes);
        const savedMediaTypes = loadSetting(STORAGE_KEYS.enabledMediaTypes, null);
        const savedRelationshipTypes = loadSetting(STORAGE_KEYS.enabledRelationshipTypes, null);
        const savedSubtypes = loadSetting(STORAGE_KEYS.enabledSubtypes, null);
        const savedDepth = clampNumber(loadSetting(STORAGE_KEYS.depth, 1), 1, 8, 1);
        const displaySettings = loadDisplaySettings();
        applyDisplaySettings(displaySettings);

        const state = {
            focusId,
            previousFocusId: null,
            depth: savedDepth,
            enabledTypes: new Set(savedTypes),
            enabledMediaTypes: savedMediaTypes ? new Set(savedMediaTypes) : new Set(DEFAULT_MEDIA_TYPES),
            enabledRelationshipTypes: savedRelationshipTypes ? new Set(savedRelationshipTypes) : new Set(relationshipTypesFromEdges(allEdges)),
            enabledSubtypes: savedSubtypes ? new Set(savedSubtypes) : new Set(subtypesFromNodes(allNodes)),
            searchQuery: loadSetting(STORAGE_KEYS.searchQuery, ""),
            searchResults: [],
            auditResults: [],
            auditMode: false,
            isTraveling: false,
            hasRenderedGraph: false,
            pathExplorer: createViewerPathState({
                active: false,
                sourceQuery: focusId || ""
            }),
            tourActive: false,
            tourIndex: 0,
            tourVisited: [],
            tourRecent: [],
            activeTrail: null,
            trailChoicePending: false,
            cy: null,
            allNodes,
            nodeIds,
            allEdges,
            allEdgesRaw,
            fragmentsData: data.fragments || {},
            pendingFragmentHighlight: null,
            displaySettings,
            nodeTypeColors,
            relationshipTypeStyles,
            projectionRegistry,
            graph: null,
            graphModel: { nodes: [], edges: [], distances: {} },
            graphViewport: null,
            graphCanvasSize: normalizeViewerCanvasSize()
        };

        if (requestedNode && window.location.hash) {
            state.pendingFragmentHighlight = fragmentHighlightFromHash(requestedNode, state);
        }

        if (rawRequested && !requestedNode) {
            const protocolTarget = resolveProtocolAddress(rawRequested, state);
            if (protocolTarget) {
                state.focusId = protocolTarget.nodeId;
                state.pendingFragmentHighlight = protocolTarget.fragmentId
                    ? {
                        nodeId: protocolTarget.nodeId,
                        fragmentId: protocolTarget.fragmentId,
                        fragment: protocolTarget.fragment
                    }
                    : null;
                state.pathExplorer.sourceQuery = protocolTarget.nodeId;
            }
        }

        if (state.focusId) {
            restoreTrailFromUrl(state);
            updateUrl(state.focusId, true, state);
        }

        renderChrome(state);

        const stageEl = document.getElementById("xana-stage");
        state.graph = createGraphView(stageEl, state);
        bindGraphCanvasSizing(stageEl, state);

        bindControls(state);
        startSearchVerbRotation();
        makeResizable(state);
        restorePanelWidth(state);

        window.addEventListener("resize", debounce(() => {
            if (!state.graph) return;
            state.graph.resize();
            fitReadableNeighborhood(state.graph);
        }, 180));

        window.addEventListener("popstate", () => {
            const nodeFromUrl = nodeIdFromUrl(allNodes);
            const protocolTarget = nodeFromUrl ? resolveProtocolAddress(nodeFromUrl, state) : null;
            const nextId = protocolTarget?.nodeId || nodeFromUrl;

            if (protocolTarget || (nodeFromUrl && allNodes.some((node) => node.id === nodeFromUrl))) {
                state.previousFocusId = state.focusId;
                state.focusId = nextId;
                state.pendingFragmentHighlight = protocolTarget?.fragmentId
                    ? {
                        nodeId: protocolTarget.nodeId,
                        fragmentId: protocolTarget.fragmentId,
                        fragment: protocolTarget.fragment
                    }
                    : fragmentHighlightFromHash(nextId, state);
                restoreTrailFromUrl(state);
                renderVisibleGraph(state, {
                    updateUrl: false,
                    stagedReveal: true,
                    preserveViewport: false
                });
            }
        });

        if (state.searchQuery.trim()) {
            runSearch(state.searchQuery, state);
        }

        renderVisibleGraph(state, {
            updateUrl: false,
            preserveViewport: true
        });

        window.setTimeout(() => ensureInterfaceTourSeen(state), 450);
    }

    function renderChrome(state) {
        const d = state.depth;
        const t = state.enabledTypes;
        const m = state.enabledMediaTypes;
        const r = state.enabledRelationshipTypes;
        const s = state.enabledSubtypes;

        const chk = (type) => t.has(type) ? "checked" : "";
        const mchk = (type) => m.has(type) ? "checked" : "";
        const rchk = (type) => r.has(type) ? "checked" : "";
        const schk = (type) => s.has(type) ? "checked" : "";
        const dact = (n) => d === n ? "class=\"active\"" : "";
        const brand = THEME_CONFIG.brand;
        const projectLinks = renderThemeLinks(state);
        const substrateDownload = renderThemeDownload();
        const relationshipFilterItems = relationshipTypesFromEdges(state.allEdges)
            .map((type) => `<label><input type="checkbox" data-relationship-type="${escapeHtml(type)}" ${rchk(type)}> ${escapeHtml(humanLabel(type))}</label>`)
            .join("");
        const subtypeFilterItems = subtypesFromNodes(state.allNodes)
            .map((type) => `<label><input type="checkbox" data-subtype-filter="${escapeHtml(type)}" ${schk(type)}> ${escapeHtml(humanLabel(type))}</label>`)
            .join("");

        // Inject navbar into the .xana-app parent (runs once; guard against duplicates)
        const appEl = graphEl.closest(".xana-app") || graphEl.parentElement;
        if (appEl && !appEl.querySelector(".xana-navbar")) {
            const nav = document.createElement("nav");
            nav.className = "xana-navbar";
            nav.setAttribute("aria-label", "XanaNode navigation");
            nav.innerHTML = `
                <button class="xana-brand-home" data-home-btn aria-label="${escapeHtml(brand.homeLabel)}">
                    <img src="${escapeHtml(brand.icon)}" alt="" class="xana-brand-icon" aria-hidden="true">
                    <div class="xana-brand-text">
                        <span class="xana-brand-name">${escapeHtml(brand.name)}</span>
                        <span class="xana-brand-tagline">${escapeHtml(brand.tagline)}</span>
                    </div>
                </button>
            `;
            appEl.insertBefore(nav, appEl.firstChild);
        }

        graphEl.innerHTML = `
            <!-- Attribution: bottom-right watermark -->
            <div class="xana-attribution">
                <button class="xana-attribution-home" data-home-jump aria-label="Go to ${escapeHtml(brand.attributionLabel)} node">${escapeHtml(brand.attributionLabel)}</button>
                &middot; <a href="${escapeHtml(brand.attributionUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(brand.attributionText)}</a>
            </div>

            <!-- Search portal: the primary navigation surface -->
            <div class="xana-searcher">
                <div class="xana-search-wrap">
                    <form class="xana-search-form" role="search">
                        <textarea
                            id="xana-search-input"
                            autocomplete="off"
                            spellcheck="false"
                            rows="1"
                            placeholder=""
                            aria-label="${escapeHtml(SEARCH_PROMPTS[0])}"
                        >${escapeHtml(state.searchQuery)}</textarea>
                        <span class="xana-search-prompt" data-search-prompt aria-hidden="true">
                            <span data-search-prompt-text>${escapeHtml(SEARCH_PROMPTS[0])}</span><span class="xana-search-caret"></span>
                        </span>
                        <button
                            type="button"
                            class="xana-search-clear-btn"
                            data-search-clear
                            aria-label="Clear search"
                            ${state.searchQuery ? "" : "hidden"}
                        >&#x2715;</button>
                    </form>
                    <div class="xana-search-meta" aria-live="polite"></div>
                    <div class="xana-search-results" hidden></div>
                </div>

            </div>

            ${buildSharedViewerControlsMarkup({
                depth: state.depth,
                tourActive: state.tourActive,
                settingsOpen: false,
                toolsOpen: false,
                filtersOpen: false
            })}

            <div class="xana-trail-player" hidden aria-live="polite"></div>

            <div class="xana-tools-popover" hidden>
                <div class="xana-tools-popover-header">
                    <span>Tools</span>
                    <button type="button" data-tools-close aria-label="Close substrate tools">&#x2715;</button>
                </div>
                <div class="xana-tools-list">
                    <a class="xana-tools-link" href="/review/">Review suggestions</a>
                    <button type="button" class="xana-tools-button" data-audit-run>Check published data</button>
                    <button type="button" class="xana-tools-button" data-audit-clear hidden>Clear results</button>
                    <button type="button" class="xana-tools-button" data-interface-tour>Interface tour</button>
                    ${substrateDownload}
                    ${projectLinks}
                </div>
            </div>

            <div class="xana-settings" hidden>
                <div class="xana-settings-panel">
                    <div class="xana-settings-header">
                        <span>Display</span>
                        <button type="button" data-settings-close aria-label="Close display settings">&#x2715;</button>
                    </div>
                                    <div class="xana-view-options" aria-label="Viewer options">
                  <label>Lines <select data-view-option="edgeScope"><option value="paths">Paths through all depths</option><option value="all">All connections</option><option value="focus">Selected node only</option></select></label>
                  <label>Link labels <select data-view-option="edgeLabels"><option value="nearby">Nearby connections</option><option value="all">All connections</option><option value="none">Hidden</option></select></label>
                </div>
                    <div class="xana-settings-group" role="group" aria-label="Color theme">
                        <span class="xana-settings-label">Theme</span>
                        <button type="button" data-display-setting="colorTheme" data-value="dark">Dark</button>
                        <button type="button" data-display-setting="colorTheme" data-value="light">Light</button>
                        <button type="button" data-display-setting="colorTheme" data-value="accessible">Contrast</button>
                        <button type="button" data-display-setting="colorTheme" data-value="classic">Classic</button>
                    </div>
                    <div class="xana-settings-group" role="group" aria-label="Interface density">
                        <span class="xana-settings-label">Density</span>
                        <button type="button" data-display-setting="uiDensity" data-value="roomy">Roomy</button>
                        <button type="button" data-display-setting="uiDensity" data-value="comfortable">Balanced</button>
                        <button type="button" data-display-setting="uiDensity" data-value="compact">Compact</button>
                    </div>
                    <label class="xana-settings-range xana-settings-range--inline">
                        <span>Text size <output data-reader-font-output>${Number(state.displaySettings.readerFontScale || 100)}%</output></span>
                        <input type="range" min="85" max="150" step="5" data-reader-font-scale value="${Number(state.displaySettings.readerFontScale || 100)}">
                    </label>
                    <div class="xana-settings-group" role="group" aria-label="Graph atmosphere">
                        <span class="xana-settings-label">Graph</span>
                        <button type="button" data-display-setting="graphAtmosphere" data-value="alive">Alive</button>
                        <button type="button" data-display-setting="graphAtmosphere" data-value="still">Quiet</button>
                        <button type="button" data-display-setting="graphAtmosphere" data-value="plain">Minimal</button>
                    </div>
                    <div class="xana-settings-group xana-settings-group--two" role="group" aria-label="Tour advance mode">
                        <span class="xana-settings-label">Tour</span>
                        <button type="button" data-display-setting="tourMode" data-value="narration">Narration</button>
                        <button type="button" data-display-setting="tourMode" data-value="timed">Timed</button>
                    </div>
                    <label class="xana-settings-range" data-tour-timed-control>
                        <span>Seconds per node</span>
                        <input type="range" min="3" max="120" step="1" data-tour-speed value="${loadSetting(STORAGE_KEYS.tourSpeed, 9)}">
                    </label>
                    <div class="xana-settings-field" data-narration-control>
                        <label for="xana-tts-voice">Voice</label>
                        <select id="xana-tts-voice" data-tts-voice></select>
                    </div>
                    <div class="xana-settings-field" data-narration-control>
                        <label for="xana-tts-detail">Read</label>
                        <select id="xana-tts-detail" data-tts-detail>
                            <option value="summary" ${state.displaySettings.ttsDetail === "summary" ? "selected" : ""}>Title and summary</option>
                            <option value="full" ${state.displaySettings.ttsDetail === "full" ? "selected" : ""}>Title, summary, and content</option>
                        </select>
                    </div>
                    <label class="xana-settings-range" data-narration-control>
                        <span>Speed</span>
                        <input type="range" min="0.65" max="1.35" step="0.05" data-tts-rate value="${Number(state.displaySettings.ttsRate || 0.95)}">
                    </label>
                    <label class="xana-settings-range" data-narration-control>
                        <span>Pitch</span>
                        <input type="range" min="0.75" max="1.35" step="0.05" data-tts-pitch value="${Number(state.displaySettings.ttsPitch || 1)}">
                    </label>
                </div>
            </div>

            <!-- Filter popover: types + media, opens above controls strip -->
            <div class="xana-filter-popover" hidden aria-label="Filter controls">
                <div class="xana-filter-popover-header">
                    <span class="xana-filter-popover-title">Filters</span>
                    <button type="button" data-filter-preset="essentials">Essentials (default)</button>
                    <button type="button" data-filter-preset="all">Show all</button>
                    <button type="button" data-filter-preset="reset">Reset filters</button>
                    <button class="xana-filter-popover-close" data-filter-close aria-label="Close filters">&#x2715;</button>
                </div>
                <div class="xana-filter-popover-body">
                    <h4 class="xana-filter-section-title">Node Types</h4>
                    <p>Essentials hides schema, media records, revisions, and relationship records. Images on other nodes remain visible.</p>
                    <div class="xana-filter-grid">${nodeTypesFromNodes(state.allNodes).map(type=>`<label><input type="checkbox" data-type="${escapeHtml(type)}" ${chk(type)}> ${escapeHtml(humanLabel(type))}</label>`).join("")}</div>
                    <h4 class="xana-filter-section-title second">Media Types</h4>
                    <div class="xana-filter-grid">
                        <label><input type="checkbox" data-media-type="image" ${mchk("image")}> Images</label>
                        <label><input type="checkbox" data-media-type="video" ${mchk("video")}> Video</label>
                        <label><input type="checkbox" data-media-type="audio" ${mchk("audio")}> Audio</label>
                        <label><input type="checkbox" data-media-type="document" ${mchk("document")}> Docs</label>
                        <label><input type="checkbox" data-media-type="diagram" ${mchk("diagram")}> Diagrams</label>
                        <label><input type="checkbox" data-media-type="screenshot" ${mchk("screenshot")}> Screenshots</label>
                    </div>
                    ${subtypeFilterItems ? `
                    <h4 class="xana-filter-section-title second">Subtypes and Facets</h4>
                    <div class="xana-filter-grid">
                        ${subtypeFilterItems}
                    </div>
                    ` : ""}
                    ${relationshipFilterItems ? `
                    <h4 class="xana-filter-section-title second">Relationship Types</h4>
                    <div class="xana-filter-grid">
                        ${relationshipFilterItems}
                    </div>
                    ` : ""}
                </div>
            </div>

            <!-- Audit meta: shown when audit is active -->
            <div class="xana-audit-meta" aria-live="polite" hidden></div>

            <div class="xana-graph-atmosphere" aria-hidden="true"></div>
            <div id="xana-stage"></div>
            <div id="xana-tree-stage" hidden></div>
            <div class="xana-view-count" aria-live="polite"></div>
            <div id="xana-audit-stage" hidden></div>
            <div id="xana-path-stage" hidden></div>
        `;
    }

    function renderThemeLinks(state) {
        if (!THEME_CONFIG.links.length) return "";

        const nodeById = new Map((state.allNodes || []).map((node) => [node.id, node]));
        const nodeByProtocolId = new Map((state.allNodes || [])
            .filter((node) => node.protocol_id)
            .map((node) => [node.protocol_id, node]));
        const nodeBySourceUrl = new Map((state.allNodes || [])
            .filter((node) => node.source_url)
            .map((node) => [normalizeUrlKey(node.source_url), node]));

        const links = THEME_CONFIG.links.map((link) => {
            const linkedNode = link.node
                ? nodeById.get(link.node) || nodeByProtocolId.get(link.node)
                : nodeBySourceUrl.get(normalizeUrlKey(link.url));
            const href = linkedNode ? nodeHref(linkedNode, state) : link.url;
            if (!href) return "";
            const nodeJump = linkedNode ? ` data-node-jump="${escapeHtml(linkedNode.id)}"` : "";
            const external = !linkedNode && isExternalUrl(href) ? ` target="_blank" rel="noopener noreferrer"` : "";

            return `<a class="xana-tools-link" href="${escapeHtml(href)}"${nodeJump}${external}>${escapeHtml(link.label)}</a>`;
        }).filter(Boolean).join("");

        if (!links) return "";

        return `
                    <div class="xana-tools-section" aria-label="Project links">
                        <span class="xana-tools-section-label">Links</span>
                        ${links}
                    </div>
        `;
    }

    function renderThemeDownload() {
        const download = THEME_CONFIG.downloadSubstrate || {};
        if (!download.enabled || !download.url) return "";
        return `
                    <div class="xana-tools-section" aria-label="Portable substrate export">
                        <span class="xana-tools-section-label">Export</span>
                        <a class="xana-tools-link xana-tools-download" href="${escapeHtml(download.url)}" download="${escapeHtml(download.filename || "")}">${escapeHtml(download.label || "Download current substrate")}</a>
                    </div>
        `;
    }

    function normalizeUrlKey(url) {
        try {
            const parsed = new URL(String(url || ""));
            parsed.hash = "";
            return parsed.toString().replace(/\/$/, "").toLowerCase();
        } catch {
            return String(url || "").trim().replace(/\/$/, "").toLowerCase();
        }
    }

    function bindControls(state) {
        const graph = state.graph;
        const searchForm = graphEl.querySelector(".xana-search-form");
        const searchInput = graphEl.querySelector("#xana-search-input");
        const searchWrap = graphEl.querySelector(".xana-search-wrap");
        const clearSearchButton = graphEl.querySelector("[data-search-clear]");

        resizeSearchInput();
        updateSearchPromptState();

        searchForm?.addEventListener("submit", (event) => {
            event.preventDefault();

            const query = searchInput.value.trim();
            state.searchQuery = query;
            saveSetting(STORAGE_KEYS.searchQuery, query);
            runSearch(query, state);
            renderVisibleGraph(state, {
                updateUrl: false,
                preserveViewport: false
            });
        });

        searchInput?.addEventListener("input", debounce(() => {
            const query = searchInput.value.trim();
            state.searchQuery = query;
            saveSetting(STORAGE_KEYS.searchQuery, query);
            runSearch(query, state);
            resizeSearchInput();
            renderVisibleGraph(state, {
                updateUrl: false,
                preserveViewport: true
            });

            if (clearSearchButton) clearSearchButton.hidden = !query;
            updateSearchPromptState();
        }, 180));

        searchInput?.addEventListener("focus", () => {
            if (searchInput.value.trim() || state.searchQuery.trim()) {
                searchInput.value = "";
                state.searchQuery = "";
                state.searchResults = [];
                saveSetting(STORAGE_KEYS.searchQuery, "");
                if (clearSearchButton) clearSearchButton.hidden = true;
                resizeSearchInput();
                renderSearchResults(state);
                renderVisibleGraph(state, {
                    updateUrl: false,
                    preserveViewport: false
                });
            }
            updateSearchPromptState();
        });

        searchInput?.addEventListener("blur", updateSearchPromptState);
        searchInput?.addEventListener("keydown", (event) => {
            if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                searchForm?.requestSubmit();
            }
        });

        clearSearchButton?.addEventListener("click", () => {
            searchInput.value = "";
            state.searchQuery = "";
            state.searchResults = [];
            saveSetting(STORAGE_KEYS.searchQuery, "");
            clearSearchButton.hidden = true;
            resizeSearchInput();
            renderSearchResults(state);
            renderVisibleGraph(state, {
                updateUrl: false,
                preserveViewport: false
            });
            searchInput.focus();
            updateSearchPromptState();
        });

        function updateSearchPromptState() {
            if (!searchWrap || !searchInput) return;
            searchWrap.classList.toggle("is-focused", document.activeElement === searchInput);
            searchWrap.classList.toggle("has-value", Boolean(searchInput.value.trim()));
        }

        function resizeSearchInput() {
            if (!searchInput) return;
            searchInput.style.height = "auto";
            const nextHeight = Math.min(Math.max(searchInput.scrollHeight, 24), 128);
            searchInput.style.height = `${nextHeight}px`;
            searchWrap?.classList.toggle("has-multiline", nextHeight > 40);
            const searcher = graphEl.querySelector('.xana-searcher');
            if (searcher) graphEl.style.setProperty('--xana-content-top', `${searcher.offsetTop + searcher.offsetHeight + 12}px`);
        }

        graphEl.querySelector("[data-depth-select]")?.addEventListener("change", event => {
            state.depth = Number(event.target.value);
            saveSetting(STORAGE_KEYS.depth, state.depth);
            renderVisibleGraph(state);
        });
        graphEl.querySelectorAll("[data-filter-preset]").forEach(button=>button.addEventListener("click",()=>{
            const all = button.dataset.filterPreset === "all";
            state.enabledTypes = new Set(nodeTypesFromNodes(state.allNodes).filter(type=>all || !["schema","media","revision","relationship"].includes(type)));
            state.enabledMediaTypes = new Set(DEFAULT_MEDIA_TYPES);
            state.enabledRelationshipTypes = new Set(relationshipTypesFromEdges(state.allEdges));
            state.enabledSubtypes = new Set(subtypesFromNodes(state.allNodes));
            for (const [attribute, key] of [["data-type","enabledTypes"],["data-media-type","enabledMediaTypes"],["data-relationship-type","enabledRelationshipTypes"],["data-subtype-filter","enabledSubtypes"]]) {
                saveSetting(STORAGE_KEYS[key], [...state[key]]);
                graphEl.querySelectorAll(`input[${attribute}]`).forEach(input=>input.checked=state[key].has(input.getAttribute(attribute)));
            }
            saveSetting("xananode.enabledTypesVersion", FILTER_SCHEMA_VERSION);
            if (button.dataset.filterPreset === "reset") {
                state.depth = 1; saveSetting(STORAGE_KEYS.depth,1);
                graphEl.querySelector('[data-depth-select]').value='1';
            }
            renderVisibleGraph(state);
        }));
        graphEl.querySelectorAll("[data-depth]").forEach((button) => {
            button.addEventListener("click", () => {
                graphEl.querySelectorAll("[data-depth]").forEach((b) => {
                    b.classList.remove("active");
                });

                button.classList.add("active");
                state.depth = Number(button.getAttribute("data-depth"));
                saveSetting(STORAGE_KEYS.depth, state.depth);
                renderVisibleGraph(state, {
                    updateUrl: false,
                    preserveViewport: false,
                    stagedReveal: true
                });
            });
        });

        graphEl.querySelectorAll("[data-zoom]").forEach((button) => {
            button.addEventListener("click", () => {
                const action = button.getAttribute("data-zoom");

                if (action === "in") {
                    graph?.zoomBy?.(1.18);
                }

                if (action === "out") {
                    graph?.zoomBy?.(1 / 1.18);
                }

                if (action === "fit") {
                    fitReadableNeighborhood(graph);
                }

                saveSetting(STORAGE_KEYS.graphZoom, graph?.viewport?.scale || 1);
                saveSetting(STORAGE_KEYS.graphPan, graph?.viewport ? { x: graph.viewport.x, y: graph.viewport.y } : { x: 0, y: 0 });
            });
        });

        graphEl.querySelectorAll("[data-type]").forEach((input) => {
            input.addEventListener("change", () => {
                const type = input.getAttribute("data-type");

                if (input.checked) {
                    state.enabledTypes.add(type);
                } else {
                    state.enabledTypes.delete(type);
                }

                saveSetting(STORAGE_KEYS.enabledTypes, [...state.enabledTypes]);
                renderVisibleGraph(state, {
                    updateUrl: false,
                    preserveViewport: false
                });
            });
        });

        graphEl.querySelectorAll("[data-media-type]").forEach((input) => {
            input.addEventListener("change", () => {
                const mediaType = input.getAttribute("data-media-type");

                if (input.checked) {
                    state.enabledMediaTypes.add(mediaType);
                } else {
                    state.enabledMediaTypes.delete(mediaType);
                }

                saveSetting(STORAGE_KEYS.enabledMediaTypes, [...state.enabledMediaTypes]);
                renderVisibleGraph(state, {
                    updateUrl: false,
                    preserveViewport: false
                });
            });
        });

        graphEl.querySelectorAll("[data-relationship-type]").forEach((input) => {
            input.addEventListener("change", () => {
                const relationshipType = input.getAttribute("data-relationship-type");

                if (input.checked) {
                    state.enabledRelationshipTypes.add(relationshipType);
                } else {
                    state.enabledRelationshipTypes.delete(relationshipType);
                }

                saveSetting(STORAGE_KEYS.enabledRelationshipTypes, [...state.enabledRelationshipTypes]);
                renderVisibleGraph(state, {
                    updateUrl: false,
                    preserveViewport: false
                });
            });
        });

        graphEl.querySelectorAll("[data-subtype-filter]").forEach((input) => {
            input.addEventListener("change", () => {
                const subtype = input.getAttribute("data-subtype-filter");

                if (input.checked) {
                    state.enabledSubtypes.add(subtype);
                } else {
                    state.enabledSubtypes.delete(subtype);
                }

                saveSetting(STORAGE_KEYS.enabledSubtypes, [...state.enabledSubtypes]);
                renderVisibleGraph(state, {
                    updateUrl: false,
                    preserveViewport: false
                });
            });
        });

        // Filter popover
        const filterToggleBtn = graphEl.querySelector("[data-filter-toggle]");
        const filterCloseBtn = graphEl.querySelector("[data-filter-close]");
        const filterPopover = graphEl.querySelector(".xana-filter-popover");
        const pathOpenButton = graphEl.querySelector("[data-path-open]");
        const settingsToggle = graphEl.querySelector("[data-settings-toggle]");
        const settingsOverlay = graphEl.querySelector(".xana-settings");
        const settingsPanel = graphEl.querySelector(".xana-settings-panel");
        const settingsClose = graphEl.querySelector("[data-settings-close]");
        const toolsToggleBtn = graphEl.querySelector("[data-tools-toggle]");
        const toolsCloseBtn = graphEl.querySelector("[data-tools-close]");
        const toolsPopover = graphEl.querySelector(".xana-tools-popover");
        const voiceSelect = graphEl.querySelector("[data-tts-voice]");
        const detailSelect = graphEl.querySelector("[data-tts-detail]");
        const rateInput = graphEl.querySelector("[data-tts-rate]");
        const pitchInput = graphEl.querySelector("[data-tts-pitch]");
        const readerFontInput = graphEl.querySelector("[data-reader-font-scale]");
        const readerFontOutput = graphEl.querySelector("[data-reader-font-output]");
        const interfaceTourButton = graphEl.querySelector("[data-interface-tour]");

        updateDisplaySettingButtons(state);
        populateVoiceOptions(state);
        if ("speechSynthesis" in window) {
            window.speechSynthesis.onvoiceschanged = () => populateVoiceOptions(state);
        }

        const setOverlayOpen = (overlay, toggle, open) => {
            if (!overlay) return;
            overlay.hidden = !open;
            toggle?.classList.toggle("active", open);
            toggle?.setAttribute("aria-expanded", open ? "true" : "false");
        };
        const closeReaderOverlays = () => {
            setOverlayOpen(settingsOverlay, settingsToggle, false);
            setOverlayOpen(toolsPopover, toolsToggleBtn, false);
            setOverlayOpen(filterPopover, filterToggleBtn, false);
        };

        [settingsToggle, toolsToggleBtn, filterToggleBtn].forEach((button) => {
            button?.setAttribute("aria-expanded", "false");
        });

        settingsToggle?.addEventListener("click", (event) => {
            event.stopPropagation();
            const opening = Boolean(settingsOverlay?.hidden);
            closeReaderOverlays();
            setOverlayOpen(settingsOverlay, settingsToggle, opening);
        });

        settingsOverlay?.addEventListener("click", (event) => {
            if (event.target === settingsOverlay) setOverlayOpen(settingsOverlay, settingsToggle, false);
        });

        settingsClose?.addEventListener("click", () => {
            setOverlayOpen(settingsOverlay, settingsToggle, false);
        });

        toolsToggleBtn?.addEventListener("click", (event) => {
            event.stopPropagation();
            const opening = Boolean(toolsPopover?.hidden);
            closeReaderOverlays();
            setOverlayOpen(toolsPopover, toolsToggleBtn, opening);
        });

        toolsCloseBtn?.addEventListener("click", () => {
            setOverlayOpen(toolsPopover, toolsToggleBtn, false);
        });

        interfaceTourButton?.addEventListener("click", () => {
            startInterfaceTour(state);
            setOverlayOpen(toolsPopover, toolsToggleBtn, false);
        });

        graphEl.querySelectorAll("[data-node-jump]").forEach((link) => {
            link.addEventListener("click", (event) => {
                event.preventDefault();

                const id = link.getAttribute("data-node-jump");
                if (!id) return;
                closeTransientUi(state, { clearSearch: true });
                setOverlayOpen(toolsPopover, toolsToggleBtn, false);
                travelToNode(id, state, true);
            });
        });

        graphEl.querySelectorAll("[data-view-option]").forEach(select => {
            const key = select.dataset.viewOption;
            select.value = state.displaySettings[key];
            select.addEventListener("change", () => {
                state.displaySettings[key] = select.value;
                saveSetting(STORAGE_KEYS[key], select.value);
                renderVisibleGraph(state);
            });
        });
        graphEl.querySelector("#xana-tree-stage").addEventListener("click", event => {
            const button = event.target.closest("[data-tree-node]");
            if (button) travelToNode(button.dataset.treeNode, state, true);
        });
        graphEl.querySelectorAll("[data-display-setting]").forEach((button) => {
            button.addEventListener("click", () => {
                const key = button.getAttribute("data-display-setting");
                const value = button.getAttribute("data-value");
                if (!key || !value || !state.displaySettings) return;

                state.displaySettings[key] = value;
                saveSetting(STORAGE_KEYS[key], value);
                if (key === "tourMode") {
                    state.displaySettings.ttsNarrator = value === "narration";
                    saveSetting(STORAGE_KEYS.ttsNarrator, state.displaySettings.ttsNarrator);
                    const narratorToggle = graphEl.querySelector("[data-display-toggle='ttsNarrator']");
                    if (narratorToggle) narratorToggle.checked = state.displaySettings.ttsNarrator;
                    if (state.tourActive) {
                        clearTourTimers();
                        stopNarration();
                        const narrated = value === "narration"
                            ? narrateNode(state.allNodes.find((node) => node.id === state.focusId), state)
                            : false;
                        restartTourRing();
                        if (!narrated) scheduleTourAdvance(state, true);
                    }
                }
                applyDisplaySettings(state.displaySettings);
                updateDisplaySettingButtons(state);
                if (key === "colorTheme" && state.graph) {
                    state.graph.render?.(state.graphModel, { preserveViewport: true });
                }
                if (key === "graphAtmosphere") {
                    refreshAliveMotion(state);
                }
            });
        });

        graphEl.querySelectorAll("[data-display-toggle]").forEach((input) => {
            input.addEventListener("change", () => {
                const key = input.getAttribute("data-display-toggle");
                if (!key || !state.displaySettings) return;

                state.displaySettings[key] = Boolean(input.checked);
                saveSetting(STORAGE_KEYS[key], state.displaySettings[key]);
                if (key === "ttsNarrator") {
                    state.displaySettings.tourMode = state.displaySettings[key] ? "narration" : "timed";
                    saveSetting(STORAGE_KEYS.tourMode, state.displaySettings.tourMode);
                }
                applyDisplaySettings(state.displaySettings);
                updateDisplaySettingButtons(state);

                if (key === "ttsNarrator" && !state.displaySettings[key]) {
                    stopNarration();
                    if (state.tourActive) scheduleTourAdvance(state, true);
                } else if (key === "ttsNarrator" && state.tourActive) {
                    narrateNode(state.allNodes.find((node) => node.id === state.focusId), state);
                }
            });
        });

        voiceSelect?.addEventListener("change", () => {
            state.displaySettings.ttsVoice = voiceSelect.value;
            saveSetting(STORAGE_KEYS.ttsVoice, state.displaySettings.ttsVoice);
            if (state.tourActive && state.displaySettings.ttsNarrator) {
                narrateNode(state.allNodes.find((node) => node.id === state.focusId), state);
            }
        });

        detailSelect?.addEventListener("change", () => {
            state.displaySettings.ttsDetail = detailSelect.value;
            saveSetting(STORAGE_KEYS.ttsDetail, state.displaySettings.ttsDetail);
            if (state.tourActive && state.displaySettings.ttsNarrator) {
                narrateNode(state.allNodes.find((node) => node.id === state.focusId), state);
            }
        });

        rateInput?.addEventListener("input", () => {
            state.displaySettings.ttsRate = Number(rateInput.value) || DISPLAY_DEFAULTS.ttsRate;
            saveSetting(STORAGE_KEYS.ttsRate, state.displaySettings.ttsRate);
        });

        pitchInput?.addEventListener("input", () => {
            state.displaySettings.ttsPitch = Number(pitchInput.value) || DISPLAY_DEFAULTS.ttsPitch;
            saveSetting(STORAGE_KEYS.ttsPitch, state.displaySettings.ttsPitch);
        });

        readerFontInput?.addEventListener("input", () => {
            const scale = clampNumber(readerFontInput.value, 85, 150, DISPLAY_DEFAULTS.readerFontScale);
            state.displaySettings.readerFontScale = scale;
            saveSetting(STORAGE_KEYS.readerFontScale, scale);
            if (readerFontOutput) readerFontOutput.textContent = `${scale}%`;
            applyDisplaySettings(state.displaySettings);
        });

        filterToggleBtn?.addEventListener("click", (event) => {
            event.stopPropagation();

            const opening = Boolean(filterPopover?.hidden);
            closeReaderOverlays();
            setOverlayOpen(filterPopover, filterToggleBtn, opening);
        });

        filterCloseBtn?.addEventListener("click", () => {
            setOverlayOpen(filterPopover, filterToggleBtn, false);
        });

        document.addEventListener("click", (event) => {
            if (settingsOverlay && !settingsOverlay.hidden && !event.target.closest(".xana-settings")) {
                setOverlayOpen(settingsOverlay, settingsToggle, false);
            }

            if (toolsPopover && !toolsPopover.hidden && !event.target.closest(".xana-tools-popover") && !event.target.closest("[data-tools-toggle]")) {
                setOverlayOpen(toolsPopover, toolsToggleBtn, false);
            }

            if (!filterPopover || filterPopover.hidden) return;
            if (event.target.closest(".xana-filter-popover") || event.target.closest("[data-filter-toggle]")) return;

            setOverlayOpen(filterPopover, filterToggleBtn, false);
        });

        const auditRunButton = graphEl.querySelector("[data-audit-run]");
        const auditClearButton = graphEl.querySelector("[data-audit-clear]");

        auditRunButton?.addEventListener("click", () => {
            runSchemaAudit(state);
            setOverlayOpen(toolsPopover, toolsToggleBtn, false);
        });

        auditClearButton?.addEventListener("click", () => {
            state.auditResults = [];
            state.auditPassed = undefined;
            state.auditMode = false;
            if (auditRunButton) {
                auditRunButton.classList.remove("audit-active", "audit-pass", "audit-fail");
                auditRunButton.textContent = "Check published data";
                auditRunButton.title = "Check published data";
            }
            renderAuditResults(state);
            if (toolsPopover) toolsPopover.hidden = true;
            toolsToggleBtn?.classList.remove("active");
        });

        pathOpenButton?.addEventListener("click", () => {
            if (state.pathExplorer?.active) {
                closePathExplorer(state);
            } else {
                closeReaderOverlays();
                openPathExplorer(state);
            }
        });

        const homeBtn = (graphEl.closest(".xana-app") || document).querySelector("[data-home-btn]");
        homeBtn?.addEventListener("click", () => {
            const homeId = resolveHomeNodeId(state.allNodes, state.nodeIds);
            if (homeId) travelToNode(homeId, state, true);
        });

        // Attribution "XanaNode" text → navigate to the xananode node
        graphEl.querySelector("[data-home-jump]")?.addEventListener("click", () => {
            const id = state.allNodes.some((n) => n.id === "xananode") ? "xananode" : "knowledge-substrate";
            travelToNode(id, state, true);
        });

        // Guided tour toggle
        graphEl.querySelector("[data-tour-toggle]")?.addEventListener("click", () => {
            if (state.tourActive) {
                stopTour(state);
            } else {
                startTour(state);
            }
        });

        // Tour speed input — update dwell time immediately and persist
        graphEl.querySelector("[data-tour-speed]")?.addEventListener("input", (e) => {
            const secs = Math.max(3, Math.min(120, Number(e.target.value) || 9));
            TOUR_DWELL_MS = secs * 1000;
            saveSetting(STORAGE_KEYS.tourSpeed, secs);
            if (state.tourActive && state.displaySettings?.tourMode === "timed") {
                restartTourRing();
                if (_tourTimer) {
                    window.clearTimeout(_tourTimer);
                    _tourTimer = null;
                }
                scheduleTourAdvance(state, true);
            }
        });
    }

    function hydrateMedia(allNodes) {
        const nodesById = new Map(allNodes.map((node) => [node.id, node]));
        const aliases = new Map();
        for (const node of allNodes) if (node.local_id) {
            aliases.set(node.local_id, aliases.has(node.local_id) ? null : node);
        }
        for (const [id, node] of aliases) if (node && !nodesById.has(id)) nodesById.set(id, node);
        const nodesByProtocolId = new Map(allNodes
            .filter((node) => node.protocol_id)
            .map((node) => [node.protocol_id, node]));

        function isVisualAsset(file, mediaType) {
            return ["image", "diagram", "screenshot", "clip", "scan", "svg"].includes(String(mediaType || "").toLowerCase()) ||
                /\.(svg|png|jpe?g|webp|gif|avif)$/i.test(String(file || ""));
        }

        allNodes.forEach((node) => {
            node.media_warning = "";
            const platform = node.source_url ? sourcePlatformFor(node.source_url) : null;
            if (platform) {
                node.source_platform = platform.key;
                node.source_platform_label = platform.label;
                node.source_icon_svg = sourcePlatformBadgeSvg(platform);
            }
            if (!node.file && node.asset_path) {
                node.file = normalizeSiteAssetUrl(node.asset_path);
            } else if (node.file) {
                node.file = normalizeSiteAssetUrl(node.file);
            }

            if (node.file && isVisualAsset(node.file, node.media_type)) {
                node.image = normalizeSiteAssetUrl(node.file);
                node.image_alt = node.alt || node.image_alt || node.title;
            }

            if (node.primary_media) {
                const mediaNode = nodesById.get(node.primary_media) || nodesByProtocolId.get(node.primary_media);

                if (mediaNode) {
                    const mediaFile = normalizeSiteAssetUrl(mediaNode.file || mediaNode.asset_path || mediaNode.asset || "");
                    node.image = mediaFile || node.image || "";
                    node.image_alt = mediaNode.alt || node.image_alt || node.title;

                    node.primary_media_node = {
                        id: mediaNode.id,
                        title: mediaNode.title,
                        media_type: mediaNode.media_type || "",
                        file: mediaFile,
                        alt: mediaNode.alt || "",
                        caption: mediaNode.caption || "",
                        creator: mediaNode.creator || "",
                        created_date: mediaNode.created_date || "",
                        source_name: mediaNode.source_name || "",
                        source_url: mediaNode.source_url || "",
                        license: mediaNode.license || "",
                        license_url: mediaNode.license_url || "",
                        rights_status: mediaNode.rights_status || "",
                        youtube_url: mediaNode.youtube_url || ""
                    };
                } else {
                    node.media_warning = `Missing media node: ${node.primary_media}`;

                    if (node.image) {
                        node.image_alt = node.image_alt || node.title;
                    }
                }

                return;
            }

            if (node.image) {
                node.image_alt = node.image_alt || node.title;

                if (!node.media_type && node.type !== "media") {
                    node.media_warning = "Image asset is present, but media_type is missing. Add media_type when this node directly carries visual media.";
                }
            }
        });
    }

    function runSearch(query, state) {
        const next = buildSharedViewerSearchState(state.allNodes, query, { limit: 30 });
        state.searchState = next;
        state.searchResults = next.results || [];
        state.searchPlan = next.plan || { display: "" };
        renderSearchResults(state);
        trackSearch(query, state.searchResults.length);
    }

    function nodeTypesFromNodes(nodes = []) {
        const values = new Set();
        for (const node of nodes || []) {
            const type = String(node?.type || "").trim();
            if (type) values.add(type);
        }
        return [...values];
    }

    function loadSavedTypeFilters(allNodes = []) {
        const availableTypes = nodeTypesFromNodes(allNodes);
        const savedTypes = loadSetting(STORAGE_KEYS.enabledTypes, null);
        const savedVersion = Number(loadSetting("xananode.enabledTypesVersion", 0) || 0);
        if (!savedTypes || !Array.isArray(savedTypes) || savedVersion < FILTER_SCHEMA_VERSION) {
            saveSetting("xananode.enabledTypesVersion", FILTER_SCHEMA_VERSION);
            const essentials = availableTypes.filter(type=>!["schema","media","revision","relationship"].includes(type));
            saveSetting(STORAGE_KEYS.enabledTypes, essentials);
            return essentials;
        }
        const allowed = new Set(availableTypes);
        const filtered = savedTypes.filter((type) => allowed.has(type));
        const next = filtered;
        saveSetting("xananode.enabledTypesVersion", FILTER_SCHEMA_VERSION);
        saveSetting(STORAGE_KEYS.enabledTypes, next);
        return next;
    }

    function renderSearchResults(state) {
        const metaEl = graphEl.querySelector(".xana-search-meta");
        const resultsEl = graphEl.querySelector(".xana-search-results");

        if (!metaEl || !resultsEl) return;

        const query = state.searchQuery.trim();

        if (!query) {
            metaEl.textContent = "";
            resultsEl.hidden = true;
            resultsEl.innerHTML = "";
            return;
        }

        const searchState = state.searchState || { plan: state.searchPlan || { display: "" }, results: state.searchResults || [], meta: "" };
        const interpretedQuery = searchState.plan?.display || "";

        if (searchState.meta) {
            metaEl.textContent = searchState.meta;
        } else if (!searchState.results?.length) {
            metaEl.textContent = interpretedQuery && interpretedQuery !== query
                ? `No matches for ${interpretedQuery}.`
                : "No matches.";
        } else {
            metaEl.textContent = `${searchState.results.length} match${searchState.results.length === 1 ? "" : "es"}`;
        }

        if (!searchState.results?.length) {
            resultsEl.hidden = true;
            resultsEl.innerHTML = "";
            return;
        }
        resultsEl.hidden = false;

        resultsEl.innerHTML = `
            <ol>
                ${searchState.results.slice(0, 10).map((result) => {
            const node = result.node;

            return `
                        <li>
                            <button type="button" data-search-jump="${escapeHtml(node.id)}">
                                <span class="xana-search-result-title">${escapeHtml(node.title || node.id)}</span>
                                <span class="xana-search-result-meta">${escapeHtml(node.type || "node")} · score ${Math.round(result.score)}${(node.youtube_url || node.primary_media_node?.youtube_url) ? " · YouTube video" : ""}</span>
                                ${result.snippet ? `<span class="xana-search-result-snippet">${escapeHtml(result.snippet)}</span>` : ""}
                            </button>
                        </li>
                    `;
        }).join("")}
            </ol>
        `;

        resultsEl.querySelectorAll("[data-search-jump]").forEach((button) => {
            button.addEventListener("click", () => {
                const id = button.getAttribute("data-search-jump");
                clearSearchUi(state);
                travelToNode(id, state, true);
            });
        });
    }

    function resolveProtocolAddress(value, state) {
        const raw = decodeURIComponent(String(value || "").trim()).replace(/^xana:\/\//, "");
        if (!raw) return null;

        const nodes = state.allNodes || [];
        const fragmentMatch = raw.match(/^(.*?)(?:@[^#]+)?#fragment\/([A-Za-z0-9._-]+)(?:@.+)?$/);
        const nodeAddress = fragmentMatch ? fragmentMatch[1] : raw.replace(/@[^/#]+$/, "");
        const fragmentId = fragmentMatch?.[2] || "";

        const node = nodes.find((candidate) => {
            return candidate.id === nodeAddress ||
                candidate.protocol_id === nodeAddress ||
                candidate.tumbler === nodeAddress;
        });

        if (!node) return null;
        if (!fragmentId) return { nodeId: node.id, fragmentId: "", fragment: null };

        const fragment = findFragmentRecord(node.id, fragmentId, raw, state);
        return { nodeId: node.id, fragmentId, fragment };
    }

    function findFragmentRecord(nodeId, fragmentId, rawAddress, state) {
        const sourceNode = state.allNodes.find(node => node.id === nodeId);
        const versions = (state.fragmentsData?.nodes?.[nodeId] || state.fragmentsData?.nodes?.[sourceNode?.local_id])?.versions || {};
        for (const version of Object.values(versions)) {
            const metadata = version?.metadata || {};
            for (const fragment of Object.values(metadata)) {
                if (!fragment) continue;
                const tumblerNoVersion = String(fragment.tumbler || "").replace(/@[^#]+(?=#fragment\/)/, "").replace(/@[^@#]+$/, "");
                const rawNoVersion = rawAddress.replace(/@[^#]+(?=#fragment\/)/, "").replace(/@[^@#]+$/, "");
                if (
                    fragment.id === fragmentId ||
                    fragment.fragment_id === fragmentId ||
                    fragment.protocol_id === rawAddress ||
                    fragment.tumbler === rawAddress ||
                    (tumblerNoVersion && tumblerNoVersion === rawNoVersion)
                ) {
                    return {
                        ...fragment,
                        text: version.fragments?.[fragment.id || fragmentId] || ""
                    };
                }
            }
        }
        return null;
    }

    function fragmentHighlightFromHash(nodeId, state) {
        return fragmentHighlightFromHref(nodeId, window.location.href, state);
    }

    function fragmentHighlightFromHref(nodeId, href, state) {
        const fragmentId = extractFragmentId(href);
        if (!nodeId || !fragmentId) return null;
        const node = state.allNodes.find((candidate) => candidate.id === nodeId);
        const rawAddress = `${node?.protocol_id || nodeId}#fragment/${fragmentId}`;
        return {
            nodeId,
            fragmentId,
            fragment: findFragmentRecord(nodeId, fragmentId, rawAddress, state)
        };
    }

    function extractFragmentId(value) {
        try {
            return decodeURIComponent(new URL(value, window.location.origin).hash || "").match(/^#fragment\/([A-Za-z0-9._-]+)/)?.[1] || "";
        } catch {
            return decodeURIComponent(String(value || "")).match(/#fragment\/([A-Za-z0-9._-]+)/)?.[1] || "";
        }
    }


    function renderVisibleGraph(state, options = {}) {
        if (!state) return;
        syncGraphCanvasSize(state);

        _navGen++;
        _revealTimers.forEach((id) => window.clearTimeout(id));
        _revealTimers = [];

        const runtime = buildSharedViewerProjectionState({
            nodes: state.allNodes,
            relationships: state.allEdges,
            normalizeId: (value) => String(value || "").trim().toLowerCase(),
            focusId: state.focusId,
            depth: state.depth,
            exhaustive: true,
            clampToViewport: false,
            edgeScope: state.displaySettings.edgeScope,
            edgeLabels: state.displaySettings.edgeLabels,
            iconSrcForNode: node => node.source_icon_svg || "",
            enabledTypes: state.enabledTypes,
            enabledMediaTypes: state.enabledMediaTypes,
            enabledRelationshipTypes: state.enabledRelationshipTypes,
            enabledSubtypes: state.enabledSubtypes,
            registry: state.projectionRegistry,
            preparedNodes: true,
            materializeRelationships: false,
            edgeScore: (edge) => scoreViewerEdge(edge, state.allNodes, state.focusId),
            ariaLabel: "XanaNode graph projection",
            findTitleById: (id) => state.allNodes.find((node) => node.id === id)?.title || id,
            surfaceClass: "graph-surface",
            captionClass: "xana-graph-caption",
            searchInput: state.searchQuery || "",
            searchLimit: 30,
            controls: {
                tourActive: state.tourActive,
                settingsOpen: false,
                toolsOpen: false,
                filtersOpen: false
            },
            assetResolverOptions: {
                normalizeSiteAssetUrl
            }
        });
        const presentation = runtime.presentation;
        const { visible, graph: graphModel } = presentation;
        graphEl.querySelector(".xana-view-count").textContent = `${visible.nodes.length} visible nodes · ${visible.edges.length} connections`;
        const searcher = graphEl.querySelector('.xana-searcher');
        const top = searcher.offsetTop + searcher.offsetHeight + 12;
        graphEl.style.setProperty('--xana-content-top', `${top}px`);
        const treeMode = state.displaySettings.viewerMode === "tree";
        document.documentElement.dataset.xanaView = treeMode ? "tree" : "map";
        graphEl.querySelector("#xana-stage").hidden = treeMode;
        const treeStage = graphEl.querySelector("#xana-tree-stage");
        treeStage.hidden = !treeMode;
        if (treeMode) treeStage.innerHTML = buildSharedViewerTreeMarkup(visible.nodes, visible.edges, {
            focusId: state.focusId, assetResolverOptions: { normalizeSiteAssetUrl },
            iconSrcForNode: node => node.source_icon_svg || ""
        });
        graphEl.querySelectorAll('[data-view-option="edgeScope"], [data-view-option="edgeLabels"]').forEach(select => select.disabled = treeMode);

        const focusNode = visible.nodes.find((node) => node.id === state.focusId) || state.allNodes.find((node) => node.id === state.focusId) || null;
        state.graphModel = graphModel;
        state.graph?.render?.(graphModel, {
            viewport: runtime.viewport,
            frame: runtime.frame,
            preserveViewport: Boolean(options.preserveViewport),
            animate: !treeMode && state.hasRenderedGraph,
            stagedReveal: Boolean(options.stagedReveal)
        });

        const relatedEdges = state.allEdges
            .filter((edge) => edge.source === state.focusId || edge.target === state.focusId)
            .sort((a, b) => {
                return scoreViewerEdge(b, state.allNodes, state.focusId) - scoreViewerEdge(a, state.allNodes, state.focusId);
            });

        renderPanel(focusNode, relatedEdges, state);
        renderActiveTrailPlayer(state);

        if (state.previousFocusId && state.previousFocusId !== state.focusId) {
            panelEl.scrollTop = 0;
        }

        if (state.tourActive && state.displaySettings?.tourMode === "timed") {
            panelEl.scrollTop = 0;
            startTourPanelScroll(TOUR_DWELL_MS);
        }

        if (options.updateUrl) {
            updateUrl(state.focusId, false, state);
        }

        trackNodeView(focusNode);

        state.hasRenderedGraph = true;

        refreshAliveMotion(state);
    }

    function createGraphView(stageEl, state) {
        const view = {
            viewport: { ...DEFAULT_VIEWER_GRAPH_VIEWPORT },
            graphModel: { nodes: [], edges: [], distances: {}, focusId: state.focusId },
            frame: null,
            travelFrame: null,
            isPanning: false,
            panStart: null,
            render(graphModel, options = {}) {
                this.finishTransition?.();
                const previous = new Map(this.graphModel.nodes.map(node => [node.id, {x:node.x, y:node.y}]));
                const oldEdges = new Set(this.graphModel.edges.map(edge => edge.key));
                const oldViewport = {...this.viewport};
                const oldLayer = stageEl.querySelector(".graph-layer");
                const oldElements = oldLayer ? [...oldLayer.querySelectorAll(".graph-node, .graph-edge")].map(el => el.cloneNode(true)) : [];
                this.graphModel = graphModel || {nodes:[], edges:[], distances:{}, focusId:state.focusId};
                this.frame = options.frame || null;
                const nextViewport = options.preserveViewport ? oldViewport : {...(options.viewport || this.graphModel.fitViewport || fitSharedViewerGraphViewport(this.graphModel.nodes, state.graphCanvasSize))};
                this.viewport = nextViewport;
                stageEl.innerHTML = this.frame?.markup || "";
                bindGraphInteractions(stageEl, state, this);
                this.applyViewport();
                const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
                if (!options.animate || !previous.size || reduced) {saveGraphViewport(this.viewport); return;}
                const layer = stageEl.querySelector(".graph-layer");
                if (!layer) return;
                const ids = new Set(this.graphModel.nodes.map(n => n.id));
                const anchor = previous.get(this.graphModel.focusId) || previous.values().next().value;
                const departing = document.createElementNS("http://www.w3.org/2000/svg", "g");
                departing.classList.add("graph-departing");
                departing.style.pointerEvents = "none";
                departing.setAttribute("aria-hidden", "true");
                for (const el of oldElements) {
                    const id = el.getAttribute("data-node-id");
                    if (id ? !ids.has(id) : !ids.has(el.getAttribute("data-edge-source")) || !ids.has(el.getAttribute("data-edge-target"))) {
                        el.removeAttribute("data-node-id");
                        el.removeAttribute("data-edge-key");
                        el.querySelectorAll("[id]").forEach(item => item.removeAttribute("id"));
                        departing.appendChild(el);
                    }
                }
                layer.prepend(departing);
                const motions = this.graphModel.nodes.map(node => {
                    const el = layer.querySelector(`[data-node-id="${cssEscape(node.id)}"]`);
                    const start = previous.get(node.id) || anchor;
                    return {node, el, start, end:{x:node.x,y:node.y}, entering:!previous.has(node.id)};
                });
                const newEdges = [...layer.querySelectorAll("[data-edge-key]")].filter(el => !oldEdges.has(el.getAttribute("data-edge-key")));
                let raf = 0;
                const finish = () => {
                    cancelAnimationFrame(raf);
                    for (const motion of motions) {
                        Object.assign(motion.node, motion.end);
                        motion.el?.setAttribute("transform", `translate(${motion.end.x} ${motion.end.y})`);
                        if(motion.el) motion.el.style.opacity = "";
                    }
                    newEdges.forEach(el => el.style.opacity = "");
                    departing.remove();
                    this.viewport = nextViewport;
                    this.updateConnectedEdges(null);
                    this.applyViewport();
                    saveGraphViewport(this.viewport);
                    stageEl.removeAttribute("data-transitioning");
                    this.finishTransition = null;
                };
                this.finishTransition = finish;
                stageEl.setAttribute("data-transitioning", "true");
                const started = performance.now();
                const tick = now => {
                    const raw = Math.min(1, (now - started) / 650);
                    const t = raw * raw * (3 - 2 * raw);
                    for (const motion of motions) {
                        motion.node.x = motion.start.x + (motion.end.x - motion.start.x) * t;
                        motion.node.y = motion.start.y + (motion.end.y - motion.start.y) * t;
                        motion.el?.setAttribute("transform", `translate(${motion.node.x} ${motion.node.y})`);
                        if(motion.entering && motion.el) motion.el.style.opacity = String(Math.max(0, (raw - .15) / .85));
                    }
                    departing.style.opacity = String(Math.max(0, 1 - raw * 2));
                    newEdges.forEach(el => el.style.opacity = String(Math.max(0, (raw - .2) / .8)));
                    this.viewport = {x:oldViewport.x+(nextViewport.x-oldViewport.x)*t, y:oldViewport.y+(nextViewport.y-oldViewport.y)*t, scale:oldViewport.scale+(nextViewport.scale-oldViewport.scale)*t};
                    this.updateConnectedEdges(null);
                    this.applyViewport();
                    if(raw < 1) raf = requestAnimationFrame(tick); else finish();
                };
                tick(started);
            },
            animateTravel(fromNode, toNode, done, options = {}) {
                if (!fromNode || !toNode) {
                    done?.();
                    return;
                }
                if (this.travelFrame?.cancel) {
                    this.travelFrame.cancel();
                }

                const start = { ...this.viewport };
                const targetScale = clampNumber(Math.max(start.scale || 1, 1.08), 0.65, 2.15, 1.1);
                const end = {
                    scale: targetScale,
                    x: 450 - (Number(toNode.x || 450) * targetScale),
                    y: 310 - (Number(toNode.y || 310) * targetScale)
                };

                const overlay = buildGraphTravelOverlayMarkup(fromNode, toNode, start, options);
                const overlayHost = stageEl.querySelector(".graph-travel-layer");
                if (overlayHost) {
                    overlayHost.innerHTML = overlay;
                }

                const duration = Math.max(560, Number(options.routeNodes?.length || 2) * 240);
                const startedAt = performance.now();
                const ease = (t) => 1 - Math.pow(1 - t, 3);
                let cancelled = false;

                const tick = (now) => {
                    if (cancelled) return;
                    const raw = Math.min(1, (now - startedAt) / duration);
                    const t = ease(raw);
                    this.viewport = {
                        x: start.x + (end.x - start.x) * t,
                        y: start.y + (end.y - start.y) * t,
                        scale: start.scale + (end.scale - start.scale) * t
                    };
                    this.applyViewport();
                    if (raw < 1) {
                        this.travelFrame.raf = window.requestAnimationFrame(tick);
                    } else {
                        saveGraphViewport(this.viewport);
                        overlayHost && (overlayHost.innerHTML = "");
                        this.travelFrame = null;
                        done?.();
                    }
                };

                this.travelFrame = {
                    cancel: () => {
                        cancelled = true;
                        if (this.travelFrame?.raf) {
                            window.cancelAnimationFrame(this.travelFrame.raf);
                        }
                        overlayHost && (overlayHost.innerHTML = "");
                        this.travelFrame = null;
                    }
                };

                this.travelFrame.raf = window.requestAnimationFrame(tick);
            },
            resize() {
                if (!this.graphModel) return;
                syncGraphCanvasSize(state);
                this.applyViewport();
            },
            fit() {
                this.finishTransition?.();
                const svg = stageEl.querySelector(".xana-graph-svg");
                const layer = svg?.querySelector(".graph-layer");
                if (!svg || !layer || !layer.children.length) return;
                const bounds = layer.getBBox();
                const screen = svg.getBoundingClientRect();
                const matrix = svg.getScreenCTM();
                if (!matrix || !screen.width || !screen.height) return;
                const inverse = matrix.inverse();
                const search = graphEl.querySelector(".xana-searcher");
                const toolbar = graphEl.querySelector("[data-zoom='fit']")?.closest(".xana-controls-strip");
                const searchBottom = search?.getBoundingClientRect().bottom || screen.top;
                const toolbarTop = toolbar?.getBoundingClientRect().top || screen.bottom - 80;
                const topLeft = new DOMPoint(screen.left + 24, Math.max(screen.top + 24, searchBottom + 16)).matrixTransform(inverse);
                const bottomRight = new DOMPoint(screen.right - 24, Math.min(screen.bottom - 24, toolbarTop - 16)).matrixTransform(inverse);
                const width = Math.max(1, bottomRight.x - topLeft.x);
                const height = Math.max(1, bottomRight.y - topLeft.y);
                const scale = Math.min(1.45, width / Math.max(1, bounds.width), height / Math.max(1, bounds.height));
                this.viewport = {
                    scale,
                    x: topLeft.x + (width - bounds.width * scale) / 2 - bounds.x * scale,
                    y: topLeft.y + (height - bounds.height * scale) / 2 - bounds.y * scale
                };
                saveGraphViewport(this.viewport);
                this.applyViewport();
            },
            reset() {
                this.viewport = { x: 0, y: 0, scale: 1 };
                saveGraphViewport(this.viewport);
                this.applyViewport();
            },
            zoomBy(factor) {
                this.finishTransition?.();
                this.viewport = scaleGraphViewport(this.viewport, factor);
                saveGraphViewport(this.viewport);
                this.applyViewport();
            },
            panBy(dx, dy) {
                this.finishTransition?.();
                this.viewport = {
                    ...this.viewport,
                    x: this.viewport.x + dx,
                    y: this.viewport.y + dy
                };
                saveGraphViewport(this.viewport);
                this.applyViewport();
            },
            graphPointFromClient(clientX, clientY) {
                const svg = stageEl.querySelector(".xana-graph-svg");
                const rect = svg?.getBoundingClientRect();
                return viewerGraphPointFromClient(clientX, clientY, rect, this.viewport, state.graphCanvasSize);
            },
            moveNode(nodeId, x, y) {
                this.finishTransition?.();
                const node = this.graphModel?.nodes?.find((candidate) => candidate.id === nodeId);
                if (!node) return;
                node.x = clampNumber(x, -400, 1300, node.x);
                node.y = clampNumber(y, -400, 1020, node.y);
                const nodeEl = stageEl.querySelector(`[data-node-id="${cssEscape(nodeId)}"]`);
                if (nodeEl) {
                    nodeEl.setAttribute("transform", `translate(${node.x} ${node.y})`);
                }
                this.updateConnectedEdges(nodeId);
            },
            updateConnectedEdges(nodeId) {
                for (const edge of this.graphModel?.edges || []) {
                    if (nodeId != null && edge.source?.id !== nodeId && edge.target?.id !== nodeId) continue;
                    const edgeEl = stageEl.querySelector(`[data-edge-key="${cssEscape(edge.key)}"]`);
                    if (!edgeEl) continue;
                    const targetInset = Math.max(22, Number(edge.target?.r || 24) + 8);
                    const sourceInset = Math.max(12, Number(edge.source?.r || 24) + 3);
                    const path = projectionEdgePath(edge, { sourceInset, targetInset });
                    const arrow = projectionEdgeArrowPoints(edge, 11, targetInset).map(([x, y]) => `${x},${y}`).join(" ");
                    edgeEl.querySelector("path")?.setAttribute("d", path);
                    edgeEl.querySelector("polygon")?.setAttribute("points", arrow);
                    const labelEl = edgeEl.querySelector(".graph-edge-label");
                    if (labelEl) {
                        const lm = path.match(/M\s*([\d.-]+)\s+([\d.-]+)\s+Q\s*([\d.-]+)\s+([\d.-]+)\s+([\d.-]+)\s+([\d.-]+)/);
                        if (lm) {
                            const [lsx, lsy, lcx, lcy, ltx, lty] = lm.slice(1).map(Number);
                            const goesLeft = ltx < lsx;
                            const textD = goesLeft ? `M ${ltx} ${lty} Q ${lcx} ${lcy} ${lsx} ${lsy}` : path;
                            const startOffset = goesLeft ? "25%" : "75%";
                            const safeKey = edge.key.replace(/[^a-zA-Z0-9]/g, "_");
                            const defsPath = edgeEl.querySelector(`#ep-${safeKey}`);
                            if (defsPath) defsPath.setAttribute("d", textD);
                            const textPathEl = labelEl.querySelector("textPath");
                            if (textPathEl) textPathEl.setAttribute("startOffset", startOffset);
                        }
                    }
                }
            },
            redraw() {
                stageEl.innerHTML = this.frame?.markup || "";
                bindGraphInteractions(stageEl, state, this);
                this.applyViewport();
            },
            applyViewport() {
                const layer = stageEl.querySelector(".graph-layer");
                if (layer) {
                    layer.setAttribute("transform", `translate(${this.viewport.x} ${this.viewport.y}) scale(${this.viewport.scale})`);
                }
            }
        };

        return view;
    }

    function buildGraphTravelOverlayMarkup(fromNode, toNode, viewport, options = {}) {
        return buildReadableTravelOverlayMarkup(fromNode, toNode, viewport, options);
    }

    function bindGraphInteractions(stageEl, state, view) {
        const svg = stageEl.querySelector(".xana-graph-svg");
        if (!svg || svg.dataset.bound === "1") return;
        svg.dataset.bound = "1";

        svg.addEventListener("click", (event) => {
            if (view.suppressNextClick) {
                view.suppressNextClick = false;
                return;
            }
            const node = event.target.closest?.("[data-node-id]");
            if (!node) return;
            const nodeId = node.getAttribute("data-node-id");
            if (!nodeId || nodeId === state.focusId) {
                if (nodeId) notifyStudioNodeSelection(nodeId);
                return;
            }
            travelToNode(nodeId, state, true);
        });

        let panStart = null;
        let dragStart = null;
        const activateNode = (nodeId) => {
            if (!nodeId || nodeId === state.focusId) {
                if (nodeId) notifyStudioNodeSelection(nodeId);
                return;
            }
            travelToNode(nodeId, state, true);
        };
        svg.addEventListener("pointerdown", (event) => {
            const node = event.target.closest?.("[data-node-id]");
            if (node) {
                event.preventDefault();
                const nodeId = node.getAttribute("data-node-id");
                const modelNode = view.graphModel?.nodes?.find((candidate) => candidate.id === nodeId);
                const point = view.graphPointFromClient(event.clientX, event.clientY);
                dragStart = {
                    nodeId,
                    pointerId: event.pointerId,
                    clientX: event.clientX,
                    clientY: event.clientY,
                    moved: false,
                    offsetX: point.x - Number(modelNode?.x || 0),
                    offsetY: point.y - Number(modelNode?.y || 0)
                };
                node.classList.add("dragging");
                svg.setPointerCapture?.(event.pointerId);
                return;
            }
            event.preventDefault();
            panStart = { x: event.clientX, y: event.clientY };
            svg.setPointerCapture?.(event.pointerId);
        });
        svg.addEventListener("pointermove", (event) => {
            if (dragStart) {
                event.preventDefault();
                const point = view.graphPointFromClient(event.clientX, event.clientY);
                const movedPx = Math.hypot(event.clientX - dragStart.clientX, event.clientY - dragStart.clientY);
                if (movedPx < 6 && !dragStart.moved) return;
                dragStart.moved = true;
                view.moveNode(dragStart.nodeId, point.x - dragStart.offsetX, point.y - dragStart.offsetY);
                return;
            }
            if (!panStart) return;
            event.preventDefault();
            const dx = event.clientX - panStart.x;
            const dy = event.clientY - panStart.y;
            panStart = { x: event.clientX, y: event.clientY };
            view.panBy(dx, dy);
        });
        const endPan = (event) => {
            if (dragStart) {
                const nodeId = dragStart.nodeId;
                const moved = dragStart.moved;
                const draggedNode = stageEl.querySelector(`[data-node-id="${cssEscape(dragStart.nodeId)}"]`);
                draggedNode?.classList.remove("dragging");
                if (moved) {
                    view.suppressNextClick = true;
                    view.redraw();
                }
                dragStart = null;
                svg.releasePointerCapture?.(event.pointerId);
                if (!moved) {
                    view.suppressNextClick = true;
                    activateNode(nodeId);
                }
                return;
            }
            if (!panStart) return;
            panStart = null;
            svg.releasePointerCapture?.(event.pointerId);
        };
        svg.addEventListener("pointerup", endPan);
        svg.addEventListener("pointercancel", endPan);
        svg.addEventListener("wheel", (event) => {
            event.preventDefault();
            view.zoomBy(event.deltaY < 0 ? 1.08 : 0.92);
        }, { passive: false });
    }

    function resolveGraphNodeRadius(node) {
        return node.selected ? 46 : node.distance === 1 ? 34 : node.distance === 2 ? 29 : node.distance === 3 ? 24 : 20;
    }

    function syncGraphCanvasSize(state) {
        const stageEl = document.getElementById("xana-stage");
        const bounds = stageEl?.getBoundingClientRect?.();
        const nextSize = measureViewerCanvasSize(stageEl);
        const current = state.graphCanvasSize || normalizeViewerCanvasSize();
        if (current.width === nextSize.width && current.height === nextSize.height) {
            return false;
        }
        state.graphCanvasSize = nextSize;
        return true;
    }

    function bindGraphCanvasSizing(stageEl, state) {
        syncGraphCanvasSize(state);
        if (!stageEl || typeof ResizeObserver === "undefined") return;
        const observer = new ResizeObserver(() => {
            const changed = syncGraphCanvasSize(state);
            if (!changed || !state.graph) return;
            renderVisibleGraph(state, {
                updateUrl: false,
                preserveViewport: true
            });
        });
        observer.observe(stageEl);
    }

    function scaleGraphViewport(viewport, factor = 1) {
        const nextScale = clampNumber((viewport?.scale || 1) * factor, 0.42, 2.9, 1);
        return { x: viewport?.x || 0, y: viewport?.y || 0, scale: nextScale };
    }

    function graphNodeGradientId(node) {
        return `xana-node-gradient-${String(node.id || node.key || "node").replace(/[^a-z0-9_-]/gi, "-")}`;
    }

    function graphEdgeMarkerId(edge) {
        return `xana-edge-marker-${String(edge.key || edge.type || "edge").replace(/[^a-z0-9_-]/gi, "-")}`;
    }

    function trimLabel(value, max) {
        const text = String(value || "");
        if (text.length <= max) return text;
        return `${text.slice(0, Math.max(0, max - 1))}…`;
    }

    function saveGraphViewport(viewport) {
        // Graph camera persistence belongs in a shared viewer controller, not
        // in Hugo alone. Keeping this a no-op prevents stale browser state from
        // making Hugo and Studio render the same graph differently.
    }

    function loadGraphViewport() {
        return null;
    }

    function trimLabelText(value, max) {
        const text = String(value || "");
        if (text.length <= max) return text;
        return `${text.slice(0, Math.max(0, max - 1))}...`;
    }

    function cssEscape(value) {
        if (window.CSS?.escape) return window.CSS.escape(String(value || ""));
        return String(value || "").replace(/["\\]/g, "\\$&");
    }

    function resolveNodeCollisionsPlain(nodes, width, height) {
        resolveProjectionNodeCollisions(nodes, width, height, {
            padding: isMobileLayout() ? 40 : 56,
            passes: 14
        });
    }

    function edgeIdentityKey(edge) {
        return [edge.source, edge.target, edge.type || "related_to"].join("::");
    }

    function dedupeEdges(edges) {
        const seen = new Set();

        return edges.filter((edge) => {
            const pair = [edge.source, edge.target].sort().join("::");
            const key = `${pair}::${edge.type || "related"}`;

            if (seen.has(key)) return false;

            seen.add(key);
            return true;
        });
    }

    function positionAsFocusCloud(cy, focusId, distances) {
        const width = cy.container().clientWidth || 1000;
        const height = cy.container().clientHeight || 700;
        const centerX = width / 2;
        const centerY = height / 2;

        const focus = cy.getElementById(focusId);

        if (focus.length) {
            focus.position({ x: centerX, y: centerY });
        }

        [1, 2, 3, 4].forEach((distance) => {
            const nodes = cy.nodes()
                .filter((node) => distances[node.id()] === distance)
                .sort((a, b) => {
                    const ai = Number(a.data("importance") || 3);
                    const bi = Number(b.data("importance") || 3);

                    return bi - ai;
                });

            const count = nodes.length;
            if (count === 0) return;

            const largestNodeSize = Math.max(...nodes.map((node) => Number(node.width() || 92)));
            const focusSize = focus.length ? Number(focus.width() || 160) : 160;
            const isGlobalLayer = distance === 4 && count > 18;

            const baseRadius = focusSize / 2 + largestNodeSize + 90 + distance * 150;
            const radius = Math.max(baseRadius, Math.min(width, height) * (0.2 + distance * 0.18));
            const fullCircle = Math.PI * 2;
            const nodesPerRing = isGlobalLayer ? 22 : count;
            const ringCount = isGlobalLayer ? Math.ceil(count / nodesPerRing) : 1;

            nodes.forEach((node, index) => {
                const stagger = distance * 0.37;
                const ringIndex = isGlobalLayer ? Math.floor(index / nodesPerRing) : 0;
                const indexInRing = isGlobalLayer ? index % nodesPerRing : index;
                const ringSize = isGlobalLayer && ringIndex === ringCount - 1
                    ? count - ringIndex * nodesPerRing
                    : nodesPerRing;
                const angleStep = fullCircle / Math.max(1, ringSize);
                const ringRadius = isGlobalLayer
                    ? radius + ringIndex * Math.max(150, largestNodeSize + 80)
                    : radius;
                const angle = -Math.PI / 2 + indexInRing * angleStep + stagger + ringIndex * 0.29;

                node.position({
                    x: centerX + Math.cos(angle) * ringRadius,
                    y: centerY + Math.sin(angle) * ringRadius
                });
            });
        });
    }

    function resolveNodeCollisions(cy, iterations) {
        const padding = isMobileLayout() ? 32 : 46;
        const nodes = cy.nodes();

        for (let pass = 0; pass < iterations; pass++) {
            nodes.forEach((a) => {
                nodes.forEach((b) => {
                    if (a.id() === b.id()) return;

                    const ax = a.position("x");
                    const ay = a.position("y");
                    const bx = b.position("x");
                    const by = b.position("y");
                    const dx = bx - ax;
                    const dy = by - ay;
                    const distance = Math.sqrt(dx * dx + dy * dy) || 1;
                    const minDistance = Number(a.width() || 92) / 2 + Number(b.width() || 92) / 2 + padding;

                    if (distance >= minDistance) return;

                    const overlap = (minDistance - distance) / 2;
                    const nx = dx / distance;
                    const ny = dy / distance;
                    const aIsFocus = a.hasClass("focused-node");
                    const bIsFocus = b.hasClass("focused-node");

                    if (!aIsFocus) {
                        a.position({
                            x: ax - nx * overlap,
                            y: ay - ny * overlap
                        });
                    }

                    if (!bIsFocus) {
                        b.position({
                            x: bx + nx * overlap,
                            y: by + ny * overlap
                        });
                    }
                });
            });
        }
    }

    function refreshAliveMotion(state) {
        stopAliveMotion();
    }

    function stopAliveMotion() {
        if (_aliveTimer) {
            window.clearInterval(_aliveTimer);
            _aliveTimer = null;
        }
    }

    function startAliveMotion(state) {
        stopAliveMotion();
        if (state.displaySettings?.graphAtmosphere !== "alive") return;
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

        _aliveTimer = window.setInterval(() => {
            const cy = state.cy;
            if (!cy || state.isTraveling || state.tourActive) return;

            const nodes = cy.nodes().filter((node) => !node.grabbed() && !node.hasClass("focused-node"));
            if (!nodes.length) return;

            nodes.slice(0, Math.min(5, nodes.length)).forEach((node, index) => {
                const phase = Date.now() / 900 + index * 1.7;
                slideNode(node, {
                    x: Math.cos(phase) * 6,
                    y: Math.sin(phase * 0.8) * 5
                }, cy, 900);
            });
        }, 1600);
    }

    function enlivenDraggedNode(node, state, strength) {
        const cy = state.cy;
        if (!cy || !node?.length) return;

        const origin = node.position();
        const draggedLayer = getNodeLayer(node);
        const radius = 220;

        cy.nodes().not(node).forEach((other) => {
            if (other.hasClass("focused-node")) return;
            if (getNodeLayer(other) !== draggedLayer) return;
            const pos = other.position();
            const dx = pos.x - origin.x;
            const dy = pos.y - origin.y;
            const distance = Math.sqrt(dx * dx + dy * dy) || 1;
            const minDistance = Number(node.width() || 92) / 2 + Number(other.width() || 92) / 2 + 18;
            if (distance > Math.max(radius, minDistance)) return;

            const overlapPush = Math.max(0, minDistance - distance) * 0.9;
            const fieldPush = Math.max(0, 1 - distance / radius) * 16;
            const push = (overlapPush + fieldPush) * strength;
            if (push <= 0) return;
            slideNode(other, {
                x: (dx / distance) * push,
                y: (dy / distance) * push
            }, cy, 180);
        });

        node.connectedEdges().forEach((edge) => {
            const other = edge.source().id() === node.id() ? edge.target() : edge.source();
            if (!other.length || other.hasClass("focused-node")) return;
            if (getNodeLayer(other) !== draggedLayer) return;

            const pos = other.position();
            const dx = pos.x - origin.x;
            const dy = pos.y - origin.y;
            const distance = Math.sqrt(dx * dx + dy * dy) || 1;
            if (distance > radius * 0.75) return;

            const ripple = (1 - distance / (radius * 0.75)) * 10 * strength;
            slideNode(other, {
                x: (dx / distance) * ripple,
                y: (dy / distance) * ripple
            }, cy, 180);
        });
    }

    function getNodeLayer(node) {
        if (node.hasClass("focused-node")) return 0;
        if (node.hasClass("distance-1")) return 1;
        if (node.hasClass("distance-2")) return 2;
        if (node.hasClass("distance-3")) return 3;
        return 4;
    }

    function slideNode(node, delta, cy, duration) {
        const container = cy.container();
        const width = container.clientWidth || 1000;
        const height = container.clientHeight || 700;
        const pos = node.position();
        const padding = 42;
        const next = {
            x: clampNumber(pos.x + delta.x, padding, width - padding, pos.x),
            y: clampNumber(pos.y + delta.y, padding, height - padding, pos.y)
        };

        node.stop(true, false);
        node.animate({ position: next }, { duration, easing: "ease-out" });
    }

    function stagedReveal(cy, previousFocusId) {
        // Cancel any timers from a previous in-flight reveal (e.g. navigating
        // via search while the last animation is still running).
        _revealTimers.forEach((id) => window.clearTimeout(id));
        _revealTimers = [];

        const after = (fn, delay) => {
            const id = window.setTimeout(fn, delay);
            _revealTimers.push(id);
        };

        const focus = cy.nodes(".focused-node").first();
        const focusId = focus.id();

        // Hide everything at its computed position, then reveal by graph layer.
        // Keeping nodes in place avoids the "black hole" effect when depth changes.
        cy.elements().style("opacity", 0);
        focus.style("opacity", 1);
        focus.style("width", "");
        focus.style("height", "");

        const revealNode = (node, opacity, delay, duration) => {
            after(() => {
                const originalWidth = parseFloat(node.style("width")) || Number(node.data("size")) || 54;
                const originalHeight = parseFloat(node.style("height")) || originalWidth;
                node.style({
                    opacity: 0,
                    width: Math.max(18, originalWidth * 0.72),
                    height: Math.max(18, originalHeight * 0.72)
                });
                node.animate(
                    { style: { opacity, width: originalWidth, height: originalHeight } },
                    { duration, easing: "spring(360, 30)" }
                );
            }, delay);
        };

        // Fade in edges connected to a given node
        const revealEdges = (nodeId, opacity, delay, duration) => {
            after(() => {
                cy.edges().filter((e) =>
                    e.source().id() === nodeId || e.target().id() === nodeId
                ).animate({ style: { opacity } }, { duration, easing: "ease-out" });
            }, delay);
        };

        let cursor = 60;

        // Wave 0 — the node we just came from (appears before the rest, anchors context)
        const prevNode = previousFocusId ? cy.getElementById(previousFocusId) : null;
        const hasPrev = prevNode && prevNode.length && prevNode.id() !== focusId;

        if (hasPrev) {
            const prevOpacity = prevNode.hasClass("distance-1") ? 0.95 : 0.32;
            revealNode(prevNode, prevOpacity, cursor, 360);
            revealEdges(prevNode.id(), 0.6, cursor + 80, 260);
            cursor += 160;
        }

        // Wave 1 — distance-1 nodes, heaviest first
        const d1 = cy.nodes(".distance-1")
            .filter((n) => !hasPrev || n.id() !== prevNode.id())
            .sort((a, b) => Number(b.data("importance") || 3) - Number(a.data("importance") || 3));

        d1.forEach((node, i) => {
            revealNode(node, 0.95, cursor + i * 60, 420);
            revealEdges(node.id(), 0.6, cursor + i * 60 + 110, 280);
        });

        cursor += Math.max(d1.length, 1) * 60 + 200;

        // Wave 2 — distance-2 nodes, heaviest first
        const d2 = cy.nodes(".distance-2")
            .sort((a, b) => Number(b.data("importance") || 3) - Number(a.data("importance") || 3));

        d2.forEach((node, i) => {
            revealNode(node, 0.32, cursor + i * 40, 500);
        });

        cursor += Math.max(d2.length, 1) * 40 + 220;

        // Wave 3 — distance-3 nodes, subtle drift in
        cy.nodes(".distance-3").forEach((node, i) => {
            revealNode(node, 0.16, cursor + i * 25, 580);
        });

        cursor += Math.max(cy.nodes(".distance-3").length, 1) * 25 + 180;

        cy.nodes(".distance-4").forEach((node, i) => {
            revealNode(node, 0.08, cursor + i * 18, 620);
        });

        after(() => {
            cy.edges(".mist-edge").animate({ style: { opacity: 0.08 } }, { duration: 500, easing: "ease-out" });
        }, cursor);
    }

    // ── Guided Tour ──────────────────────────────────────────────────────────

    function updateTourButton() {
        const tourBtn = graphEl.querySelector("[data-tour-toggle]");
        if (!tourBtn) return;

        const isActive = graphEl.dataset.tourActive === "1";
        tourBtn.innerHTML = isActive ? "&#x23F8;" : "&#x25B6;";
        tourBtn.classList.toggle("tour-active", isActive);
        tourBtn.title = isActive ? "Stop tour" : "Guided tour";
    }

    // Restart the conic-gradient countdown ring on the tour button.
    // Must cancel the old animation by removing/re-adding the class (forces reflow).
    function restartTourRing() {
        const tourBtn = graphEl.querySelector("[data-tour-toggle]");
        if (!tourBtn) return;
        tourBtn.classList.remove("tour-ring-anim");
        tourBtn.style.setProperty("--tour-dur", `${TOUR_DWELL_MS}ms`);
        void tourBtn.offsetWidth; // force reflow so browser sees class removal
        tourBtn.classList.add("tour-ring-anim");
    }

    function startTour(state) {
        TOUR_DWELL_MS = getViewerTimedDwellMs({ timedSeconds: loadSetting(STORAGE_KEYS.tourSpeed, 9) || 9 });
        invalidatePlaybackCycle();
        Object.assign(state, startViewerPlaybackSessionForNode(
            state.allNodes.find((node) => node.id === state.focusId) || { id: state.focusId },
            state.allNodes,
            {
                focusId: state.focusId,
                tourActive: true,
                playback: true,
                normalizeId: (value) => String(value || "").trim(),
                trailOptions: {
                    nodeIds: state.nodeIds,
                    allEdges: state.allEdgesRaw,
                    playback: true,
                    normalizeId: (value) => String(value || "").trim()
                }
            }
        ));
        graphEl.dataset.tourActive = "1";
        updateTourButton();
        panelEl.scrollTop = 0;
        const narrated = state.displaySettings?.tourMode === "narration"
            ? narrateNode(state.allNodes.find((node) => node.id === state.focusId), state)
            : false;
        restartTourRing();
        if (!narrated) {
            startTourPanelScroll(TOUR_DWELL_MS);
            scheduleTourAdvance(state);
        }
    }

    function stopTour(state) {
        invalidatePlaybackCycle();
        state.tourActive = false;
        state.activeTrail = null;
        state.trailChoicePending = false;
        graphEl.dataset.tourActive = "0";
        clearTourTimers();
        closeTrailChoice();
        stopNarration();
        updateTourButton();
        const tourBtn = graphEl.querySelector("[data-tour-toggle]");
        if (tourBtn) tourBtn.classList.remove("tour-ring-anim");
    }

    function clearTourTimers() {
        if (_tourTimer) { window.clearTimeout(_tourTimer); _tourTimer = null; }
        if (_tourScrollInterval) { window.cancelAnimationFrame(_tourScrollInterval); _tourScrollInterval = null; }
    }

    function clearNarrationAdvanceTimer() {
        if (_narrationAdvanceTimer) {
            window.clearTimeout(_narrationAdvanceTimer);
            _narrationAdvanceTimer = null;
        }
    }

    function invalidatePlaybackCycle() {
        _playbackCycle += 1;
        clearNarrationAdvanceTimer();
    }

    function startTourPanelScroll(durationMs = TOUR_DWELL_MS, options = {}) {
        if (_tourScrollInterval) window.cancelAnimationFrame(_tourScrollInterval);

        // Measure total scrollable distance once the panel has rendered.
        // Scroll position is time-based so short content scrolls slowly and
        // long content scrolls faster. The caller decides which clock owns it.
        const delayMs = Math.max(0, Number(options.delayMs) || 0);
        const startTime = performance.now() + delayMs;
        const duration = Math.max(1200, Number(durationMs) || TOUR_DWELL_MS);
        const totalDistance = Math.max(0, panelEl.scrollHeight - panelEl.clientHeight);

        if (totalDistance < 24) return; // nothing meaningful to scroll

        const scroll = (now) => {
            if (!_tourScrollInterval) return;
            if (now < startTime) {
                _tourScrollInterval = window.requestAnimationFrame(scroll);
                return;
            }
            const elapsed = now - startTime;
            const progress = Math.min(elapsed / duration, 1);
            panelEl.scrollTop = totalDistance * progress;
            if (progress < 1) {
                _tourScrollInterval = window.requestAnimationFrame(scroll);
            } else {
                _tourScrollInterval = null;
            }
        };

        _tourScrollInterval = window.requestAnimationFrame(scroll);
    }

    function pickNextTourNode(state) {
        const cy = state.cy;
        if (!cy) return null;

        const visibleNodes = cy.nodes().filter((node) => node.id() !== state.focusId);
        const localNodes = visibleNodes.filter((node) => node.hasClass("distance-1") || node.hasClass("distance-2"));
        const basePool = localNodes.length ? localNodes : visibleNodes;
        const choice = pickNextViewerTourNode({
            nodes: basePool.map((node) => ({
                id: node.id(),
                distance: node.distance,
                importance: node.importance
            })),
            focusId: state.focusId,
            previousFocusId: state.previousFocusId,
            tourRecent: state.tourRecent || [],
            tourVisited: state.tourVisited || [],
            tourIndex: state.tourIndex || 0
        });
        state.tourIndex = choice.nextIndex;
        return choice.nextId;
    }

    function buildActiveTrail(state) {
        const focusNode = state.allNodes.find((node) => node.id === state.focusId);
        return createViewerPlaybackSessionForNode(focusNode, state.allNodes, {
            focusId: state.focusId,
            nodeIds: state.nodeIds,
            normalizeId: (value) => String(value || "").trim(),
            trailOptions: {
                nodeIds: state.nodeIds,
                allEdges: state.allEdgesRaw,
                playback: false,
                normalizeId: (value) => String(value || "").trim()
            }
        })?.activeTrail || null;
    }

    function isTrailPlaybackActive(state) {
        return Boolean(state?.activeTrail?.playback);
    }

    function isAutoPlaybackActive(state) {
        return Boolean(state?.tourActive || isTrailPlaybackActive(state));
    }

    function stopTrailPlayback(state, options = {}) {
        if (!state?.activeTrail) return;
        invalidatePlaybackCycle();
        Object.assign(state, closeViewerTrailPlaybackSession({
            tourActive: state.tourActive,
            activeTrail: state.activeTrail,
            trailBranchPrompt: state.trailChoicePending ? { pending: true } : null,
            tourIndex: state.tourIndex,
            tourVisited: state.tourVisited,
            tourRecent: state.tourRecent,
            previousFocusId: state.previousFocusId
        }, {
            stopTour: false
        }));
        if (options.keepTrail && state.activeTrail == null) {
            state.activeTrail = buildActiveTrail(state);
        }
        state.trailChoicePending = false;
        if (!state.tourActive) {
            clearTourTimers();
            closeTrailChoice();
            stopNarration();
            const tourBtn = graphEl.querySelector("[data-tour-toggle]");
            if (tourBtn) tourBtn.classList.remove("tour-ring-anim");
        }
    }

    function pickNextTrailNode(state) {
        const choice = pickNextViewerTrailNode(state.activeTrail, state.focusId);
        state.activeTrail = choice.trail;
        const branch = choice.branch;
        if (branch) {
            showTrailChoice(branch, state);
            return null;
        }
        if (!choice.nextId) {
            stopTrailPlayback(state);
            return null;
        }
        return choice.nextId;
    }

    function advanceAutoPlayback(state) {
        const cy = state.cy;
        const visibleNodes = cy
            ? cy.nodes().filter((node) => node.id() !== state.focusId).map((node) => ({
                id: node.id(),
                distance: node.distance,
                importance: node.importance
            }))
            : [];
        const playbackStep = advanceViewerPlaybackSession({
            tourActive: state.tourActive,
            activeTrail: state.activeTrail,
            previousFocusId: state.previousFocusId,
            tourRecent: state.tourRecent || [],
            tourVisited: state.tourVisited || [],
            tourIndex: state.tourIndex || 0
        }, {
            nodes: visibleNodes,
            focusId: state.focusId,
            normalizeId: (value) => String(value || "").trim()
        });

        state.tourIndex = playbackStep.session.tourIndex;
        state.activeTrail = playbackStep.session.activeTrail;
        state.trailChoicePending = false;

        if (playbackStep.kind === "branch") {
            showTrailChoice(playbackStep.branch, state);
            return;
        }
        if (playbackStep.kind === "stop-tour") {
            Object.assign(state, stopViewerPlaybackSession(playbackStep.session, {
                stopTour: true,
                stopTrail: true
            }));
            stopTour(state);
            return;
        }
        if (playbackStep.kind === "stop-trail") {
            Object.assign(state, stopViewerPlaybackSession(playbackStep.session, {
                stopTrail: true
            }));
            stopTrailPlayback(state);
            return;
        }
        if (playbackStep.nextId) {
            Object.assign(state, applyViewerPlaybackSelection(playbackStep.session, state.focusId, {
                nextId: playbackStep.nextId,
                visibleCount: state.graphModel?.nodes?.length || 0,
                normalizeId: (value) => String(value || "").trim()
            }));
            travelToNode(playbackStep.nextId, state, false);
            return;
        }
    }

    function showTrailChoice(branch, state) {
        if (state.trailChoicePending) return;
        state.trailChoicePending = true;
        closeTrailChoice();

        const overlay = document.createElement("div");
        overlay.className = "xana-trail-choice";
        overlay.setAttribute("data-tts-skip", "");
        overlay.innerHTML = `
            <div class="xana-trail-choice-card" role="dialog" aria-modal="true" aria-label="Choose trail branch">
                <div class="xana-trail-choice-kicker">Trail branch</div>
                <h2>${escapeHtml(branch.prompt)}</h2>
                <div class="xana-trail-choice-options">
                    ${branch.choices.map((choice, index) => `
                        <button type="button" data-trail-choice="${index}">
                            <span>${index + 1}</span>
                            <strong>${escapeHtml(choice.label)}</strong>
                            ${choice.summary ? `<em>${escapeHtml(choice.summary)}</em>` : ""}
                        </button>
                    `).join("")}
                </div>
            </div>
        `;
        document.body.appendChild(overlay);

        overlay.querySelectorAll("[data-trail-choice]").forEach((button) => {
            button.addEventListener("click", () => {
                const choice = branch.choices[Number(button.getAttribute("data-trail-choice"))];
                if (!choice?.nodes?.length) return;
                state.activeTrail = applyViewerPlaybackBranchChoice({
                    activeTrail: state.activeTrail,
                    trailBranchPrompt: branch
                }, choice, {
                    normalizeId: (value) => String(value || "").trim()
                }).activeTrail;
                state.trailChoicePending = false;
                closeTrailChoice();
                travelToNode(choice.nodes[0], state, !state.tourActive);
            });
        });
    }

    function closeTrailChoice() {
        document.querySelectorAll(".xana-trail-choice").forEach((el) => el.remove());
    }

    function rememberTourVisit(nodeId, state) {
        state.tourVisited = state.tourVisited || new Set();
        state.tourRecent = state.tourRecent || [];
        state.tourVisited.add(nodeId);
        state.tourRecent.push(nodeId);
        state.tourRecent = state.tourRecent.slice(-7);

        const visibleCount = state.graphModel?.nodes?.length || 0;
        if (visibleCount > 0 && state.tourVisited.size > Math.max(8, Math.floor(visibleCount * 0.7))) {
            state.tourVisited = new Set(state.tourRecent);
        }
    }

    function scheduleTourAdvance(state, forceTimer = false) {
        if (_tourTimer) window.clearTimeout(_tourTimer);
        if (!forceTimer && state.displaySettings?.tourMode === "narration" && state.displaySettings?.ttsNarrator && canNarrate()) return;
        const cycleId = _playbackCycle;

        _tourTimer = window.setTimeout(() => {
            if (cycleId !== _playbackCycle) return;
            if (!isAutoPlaybackActive(state)) return;
            advanceAutoPlayback(state);
            if (isAutoPlaybackActive(state) && !state.trailChoicePending) scheduleTourAdvance(state);
        }, TOUR_DWELL_MS);
    }

    // ── End Guided Tour ──────────────────────────────────────────────────────

    function travelToNode(nextId, state, pushUrl) {
        if (!nextId || nextId === state.focusId) return;
        if (state.displaySettings.viewerMode === "tree" && state.nodeIds?.has(nextId)) {
            state.focusId = nextId;
            renderVisibleGraph(state, { updateUrl: pushUrl });
            return;
        }
        if (state.nodeIds && !state.nodeIds.has(nextId)) return;
        if (state.isTraveling) return;
        invalidatePlaybackCycle();
        clearTourTimers();
        stopNarration();
        closeTransientUi(state, { clearSearch: true });

        if (state.graph) {
            state.previousFocusId = state.focusId;
            state.focusId = nextId;
            renderVisibleGraph(state, {updateUrl:pushUrl});
        }
    }

    function renderPanel(node, relatedEdges, state) {
        if (!node) {
            panelEl.innerHTML = `<p class="xana-empty">No node selected.</p>`;
            return;
        }

        const comparableText = value => stripHtml(String(value || "")).replace(/\s+/g, " ").trim();
        const repeatsSummary = comparableText(node.summary) && comparableText(node.summary) === comparableText(node.html || node.content);
        const outgoing = relatedEdges.filter((edge) => edge.source === node.id);
        const incoming = relatedEdges.filter((edge) => edge.target === node.id);
        const totalConns = outgoing.length + incoming.length;

        const panelMediaType = node.primary_media_node?.media_type || node.media_type || "";
        const panelIsVisual = ["image", "diagram", "screenshot"].includes(panelMediaType) ||
            /\.(svg|png|jpe?g|webp|gif|avif)$/i.test(node.image || "");

        panelEl.innerHTML = `
            <div class="xana-node-header ${(node.image && panelIsVisual) ? "has-media" : node.image ? "has-media has-doc-media" : "no-media"}">
                ${renderPanelImage(node, state)}
                <div class="xana-node-heading-text">
                    <div class="xana-node-badges">
                        ${renderTypeBadge(node.type)}
                        ${renderSubtypeBadges(node)}
                    </div>
                    <h1>${escapeHtml(node.title || node.id)}</h1>
                    ${node.summary && !repeatsSummary ? `<p class="xana-summary">${escapeHtml(node.summary)}</p>` : ""}
                    ${renderMediaProvenance(node)}
                    ${renderMediaWarning(node)}
                </div>
            </div>

            ${(node.youtube_url || node.primary_media_node?.youtube_url) ? renderYouTubeEmbed(node.youtube_url || node.primary_media_node?.youtube_url, node.primary_media_node?.title || "Watch on YouTube") : ""}

            ${node.type === "trail" ? renderTrailPlaylist(node, state) : ""}

            ${node.html || node.content ? `<div class="xana-node-content">${node.html || escapeHtml(node.content)}</div>` : ""}

            ${renderSourceInfo(node, relatedEdges, state.allNodes)}

            ${renderProtocolFooter(node)}

            <details class="xana-connections" ${loadSetting(STORAGE_KEYS.connectionsOpen, false) ? "open" : ""}>
                <summary class="xana-connections-summary">
                    <span>Connections</span>
                    ${totalConns > 0 ? `<span class="xana-conn-count">${totalConns}</span>` : ""}
                </summary>
                ${outgoing.length > 0 ? `
                    <div class="xana-connections-group">
                        <div class="xana-connections-dir-label">From this node</div>
                        ${relationshipList(outgoing, "target", state.allNodes)}
                    </div>
                ` : ""}
                ${incoming.length > 0 ? `
                    <div class="xana-connections-group">
                        <div class="xana-connections-dir-label">To this node</div>
                        ${relationshipList(incoming, "source", state.allNodes)}
                    </div>
                ` : ""}
                ${totalConns === 0 ? `<p class="xana-empty">No connections.</p>` : ""}
            </details>

            ${renderNodeViolations(node, state.allEdgesRaw, state.allNodes)}
        `;

        if (state.previousFocusId && state.previousFocusId !== state.focusId) {
            panelEl.scrollTop = 0;
        }

        normalizePanelLinks(state);
        bindTrailPlaylist(state);
        highlightPendingFragment(state);

        // Tour: reset scroll and restart both the panel-scroll loop and the
        // countdown ring animation so both are in sync with the new node's dwell.
        if (state.tourActive || isTrailPlaybackActive(state)) {
            panelEl.scrollTop = 0;
            const narrated = narrateNode(node, state);
            restartTourRing();
            if (!narrated) {
                startTourPanelScroll(TOUR_DWELL_MS);
                scheduleTourAdvance(state);
            }
        }
    }

    function trailContextForNode(node, state) {
        return findViewerTrailContext(node, state.allNodes, {
            nodeIds: state.nodeIds,
            allEdges: state.allEdgesRaw
        });
    }

    function renderTrailPlaylist(node, state) {
        const trailNode = node?.type === "trail" ? node : null;
        if (!trailNode) return "";
        if (state.activeTrail?.trailId === trailNode.id) return "";
        const trailNodes = getViewerTrailPlaylistNodeIds(trailNode, {
            nodeIds: state.nodeIds,
            allEdges: state.allEdgesRaw
        });
        if (!trailNodes.length) return "";
        const branchCount = getViewerTrailBranches(trailNode, {
            nodeIds: state.nodeIds,
            allEdges: state.allEdgesRaw
        }).length;
        return `
            <section class="xana-trail-playlist" data-tts-skip>
                <div class="xana-trail-playlist-head">
                    <span>Trail playlist</span>
                    <button type="button" data-trail-start="${escapeHtml(trailNode.id)}">Play trail</button>
                </div>
                <div class="xana-trail-playlist-items">
                    <div class="xana-trail-playlist-summary">
                        <strong>${trailNodes.length} step${trailNodes.length === 1 ? "" : "s"}</strong>
                        <em>${branchCount ? `${branchCount} branch${branchCount === 1 ? "" : "es"} available while playing` : "The active player handles navigation and branching."}</em>
                    </div>
                </div>
            </section>
        `;
    }

    function bindTrailPlaylist(state) {
        panelEl.querySelector("[data-trail-start]")?.addEventListener("click", () => {
            const trailId = panelEl.querySelector("[data-trail-start]")?.getAttribute("data-trail-start");
            const trailNode = state.allNodes.find((node) => node.id === trailId);
            if (trailNode) {
                state.activeTrail = startViewerPlaybackSessionForNode(trailNode, state.allNodes, {
                    focusId: state.focusId,
                    nodeIds: state.nodeIds,
                    normalizeId: (value) => String(value || "").trim(),
                    playback: true,
                    trailOptions: {
                        nodeIds: state.nodeIds,
                        allEdges: state.allEdgesRaw,
                        playback: true,
                        normalizeId: (value) => String(value || "").trim()
                    }
                })?.activeTrail || null;
            } else {
                state.activeTrail = buildActiveTrail(state);
                if (state.activeTrail) {
                    state.activeTrail = setViewerTrailPlayback({ activeTrail: state.activeTrail }, true).activeTrail;
                }
            }
            const nextId = pickNextTrailNode(state);
            if (nextId) travelToNode(nextId, state, true);
        });
    }

    function renderActiveTrailPlayer(state) {
        const playerEl = graphEl.querySelector(".xana-trail-player");
        if (!playerEl) return;
        const activeTrail = state.activeTrail;
        if (!activeTrail?.nodes?.length) {
            playerEl.hidden = true;
            playerEl.innerHTML = "";
            return;
        }

        const trailNode = state.allNodes.find((node) => node.id === activeTrail.trailId);
        const currentIndex = Math.max(0, activeTrail.nodes.indexOf(state.focusId));
        const branchCount = Array.isArray(activeTrail.branches) ? activeTrail.branches.length : 0;
        const items = activeTrail.nodes.map((id, index) => {
            const target = state.allNodes.find((candidate) => candidate.id === id);
            if (!target) return "";
            const isCurrent = id === state.focusId;
            return `
                <button type="button" class="xana-trail-player-item${isCurrent ? " is-current" : ""}" data-trail-player-jump="${escapeHtml(id)}">
                    <span>${index + 1}</span>
                    <strong>${escapeHtml(target.title || target.id)}</strong>
                    <em>${escapeHtml(target.type || "node")}</em>
                </button>
            `;
        }).filter(Boolean).join("");

        const prevDisabled = currentIndex <= 0 ? "disabled" : "";
        const pendingBranch = activeTrail.branches?.some(branch => branch.after === state.focusId && !activeTrail.branchChoices?.[branch.after]);
        const nextDisabled = currentIndex >= activeTrail.nodes.length - 1 && !pendingBranch ? "disabled" : "";
        const playbackLabel = isTrailPlaybackActive(state) ? "Pause" : "Resume";

        playerEl.hidden = false;
        playerEl.innerHTML = `
            <div class="xana-trail-player-head">
                <div class="xana-trail-player-title">
                    <span>Trail player</span>
                    <strong>${escapeHtml(trailNode?.title || "Active trail")}</strong>
                    <em>${currentIndex + 1} of ${activeTrail.nodes.length}${branchCount ? ` · ${branchCount} branch${branchCount === 1 ? "" : "es"}` : ""}</em>
                </div>
                <div class="xana-trail-player-actions">
                    <button type="button" data-trail-player-prev ${prevDisabled}>&larr;</button>
                    <button type="button" data-trail-player-toggle>${playbackLabel}</button>
                    <button type="button" data-trail-player-next ${nextDisabled}>&rarr;</button>
                    <button type="button" data-trail-player-close aria-label="Close trail player">&#x2715;</button>
                </div>
            </div>
            <div class="xana-trail-player-items">${items}</div>
        `;

        bindActiveTrailPlayer(state, playerEl, activeTrail, currentIndex);
    }

    function bindActiveTrailPlayer(state, playerEl, activeTrail, currentIndex) {
        playerEl.querySelectorAll("[data-trail-player-jump]").forEach((button) => {
            button.addEventListener("click", () => {
                const id = button.getAttribute("data-trail-player-jump");
                if (!id) return;
                state.activeTrail = jumpViewerPlaybackSession({
                    activeTrail,
                    trailBranchPrompt: null
                }, id, {
                    playback: isTrailPlaybackActive(state),
                    normalizeId: (value) => String(value || "").trim()
                }).activeTrail;
                travelToNode(id, state, true);
            });
        });

        playerEl.querySelector("[data-trail-player-prev]")?.addEventListener("click", () => {
            if (currentIndex <= 0) return;
            const id = activeTrail.nodes[currentIndex - 1];
            if (!id) return;
            state.activeTrail = jumpViewerPlaybackSession({
                activeTrail,
                trailBranchPrompt: null
            }, id, {
                playback: isTrailPlaybackActive(state),
                normalizeId: (value) => String(value || "").trim()
            }).activeTrail;
            travelToNode(id, state, true);
        });

        playerEl.querySelector("[data-trail-player-next]")?.addEventListener("click", () => {
            const id = pickNextTrailNode(state);
            if (id) travelToNode(id, state, true);
        });

        playerEl.querySelector("[data-trail-player-toggle]")?.addEventListener("click", () => {
            if (!state.activeTrail) return;
            state.activeTrail = toggleViewerTrailPlaybackSession({
                activeTrail: state.activeTrail
            }).activeTrail;
            if (state.activeTrail.playback) {
                const narrated = narrateNode(state.allNodes.find((node) => node.id === state.focusId), state);
                restartTourRing();
                if (!narrated) {
                    startTourPanelScroll(TOUR_DWELL_MS);
                    scheduleTourAdvance(state, true);
                }
            } else {
                clearTourTimers();
                stopNarration();
                const tourBtn = graphEl.querySelector("[data-tour-toggle]");
                if (tourBtn) tourBtn.classList.remove("tour-ring-anim");
            }
            renderActiveTrailPlayer(state);
        });

        playerEl.querySelector("[data-trail-player-close]")?.addEventListener("click", () => {
            stopTrailPlayback(state);
            updateUrl(state.focusId, true, state);
            renderActiveTrailPlayer(state);
        });
    }

    function renderProtocolFooter(node) {
        const rows = [
            node.protocol_id ? ["Protocol", node.protocol_id] : null,
            node.tumbler ? ["Tumbler", node.tumbler] : null
        ].filter(Boolean);

        if (!rows.length) return "";

        return `
            <footer class="xana-protocol-footer" data-tts-skip aria-hidden="true">
                ${rows.map(([label, value]) => `
                    <div>
                        <span>${escapeHtml(label)}</span>
                        <code>${escapeHtml(value)}</code>
                    </div>
                `).join("")}
            </footer>
        `;
    }

    function highlightPendingFragment(state) {
        const pending = state.pendingFragmentHighlight;
        if (!pending || pending.nodeId !== state.focusId) return;

        panelEl.querySelectorAll(".xana-fragment-highlight").forEach((el) => {
            el.classList.remove("xana-fragment-highlight");
        });
        panelEl.querySelectorAll(".xana-fragment-note").forEach((el) => el.remove());

        const text = normalizeFragmentText(pending.fragment?.text || "");
        const candidates = [...panelEl.querySelectorAll(".xana-node-content p, .xana-node-content li, .xana-node-content blockquote, .xana-node-content pre")];
        const target = candidates.find((el) => {
            const candidate = normalizeFragmentText(el.textContent || "");
            if (!candidate || !text) return false;
            return candidate.includes(text) || text.includes(candidate) || candidate.includes(text.slice(0, 80));
        });

        if (target) {
            target.classList.add("xana-fragment-highlight");
            target.setAttribute("data-fragment-label", `Fragment ${pending.fragmentId}`);
            target.scrollIntoView({ block: "center", behavior: "smooth" });
            const note = buildFragmentNote(pending, state, "Highlighted fragment");
            target.insertAdjacentElement("beforebegin", note);
            state.pendingFragmentHighlight = null;
            return;
        }

        const note = buildFragmentNote(pending, state, "Fragment address");
        const content = panelEl.querySelector(".xana-node-content");
        if (content) content.prepend(note);
        note.scrollIntoView({ block: "center", behavior: "smooth" });
        state.pendingFragmentHighlight = null;
    }

    function buildFragmentNote(pending, state, label) {
        const note = document.createElement("aside");
        note.className = "xana-fragment-note";
        note.setAttribute("data-tts-skip", "");
        note.setAttribute("aria-hidden", "true");
        note.innerHTML = `
            <span>${escapeHtml(label)}</span>
            <code>${escapeHtml(pending.fragment?.tumbler || `${state.allNodes.find((node) => node.id === pending.nodeId)?.protocol_id || pending.nodeId}#fragment/${pending.fragmentId}`)}</code>
        `;
        return note;
    }

    function normalizeFragmentText(value) {
        return stripHtml(value)
            .replace(/\s+/g, " ")
            .trim()
            .toLowerCase();
    }

    function narrateNode(node, state) {
        if (!node || state?.displaySettings?.tourMode !== "narration" || !state?.displaySettings?.ttsNarrator) return false;
        if (!canNarrate()) return false;

        const title = node.title || node.id || "Untitled node";
        const summary = stripHtml(node.summary || "").replace(/\s+/g, " ").trim();
        const renderedContent = panelNarrationText();
        const content = (renderedContent || stripHtml(node.html || node.content || "")).replace(/\s+/g, " ").trim();
        const wantsFull = state.displaySettings.ttsDetail !== "summary";
        const readableContent = wantsFull && content && content !== summary
            ? content
            : "";
        const text = [title, summary, readableContent].filter(Boolean).join(". ");

        if (!text) return false;
        invalidatePlaybackCycle();
        stopNarration();
        const cycleId = _playbackCycle;

        const rate = clampNumber(state.displaySettings.ttsRate, 0.65, 1.35, DISPLAY_DEFAULTS.ttsRate);
        startTourPanelScroll(estimateNarrationDurationMs(text, rate) + 1800, { delayMs: 900 });

        const utterance = new SpeechSynthesisUtterance(text);
        const voices = getAvailableVoices();
        const selectedVoice = voices.find((voice) => voice.voiceURI === state.displaySettings.ttsVoice)
            || findPreferredNarratorVoice(voices)
            || voices.find((voice) => voice.default)
            || voices[0];

        if (selectedVoice) utterance.voice = selectedVoice;
        utterance.rate = rate;
        utterance.pitch = clampNumber(state.displaySettings.ttsPitch, 0.75, 1.35, DISPLAY_DEFAULTS.ttsPitch);
        utterance.volume = 0.88;
        utterance.onend = () => {
            if (cycleId !== _playbackCycle) return;
            if (!isAutoPlaybackActive(state)) return;
            clearNarrationAdvanceTimer();
            _narrationAdvanceTimer = window.setTimeout(() => {
                _narrationAdvanceTimer = null;
                if (cycleId !== _playbackCycle) return;
                if (!isAutoPlaybackActive(state)) return;
                advanceAutoPlayback(state);
            }, NARRATION_AFTER_END_PAUSE_MS);
        };
        utterance.onerror = () => {
            if (cycleId !== _playbackCycle) return;
            if (isAutoPlaybackActive(state)) scheduleTourAdvance(state, true);
        };
        window.speechSynthesis.speak(utterance);
        return true;
    }

    function panelNarrationText() {
        const content = panelEl.querySelector(".xana-node-content");
        if (!content) return "";
        const clone = content.cloneNode(true);
        clone.querySelectorAll("[data-tts-skip], script, style, noscript").forEach((el) => el.remove());
        return clone.textContent || "";
    }

    function estimateNarrationDurationMs(text, rate) {
        const words = String(text || "").trim().split(/\s+/).filter(Boolean).length;
        const punctuationPauses = (String(text || "").match(/[.!?;:]/g) || []).length * 180;
        const baseWordsPerMinute = 155;
        const effectiveWordsPerMinute = baseWordsPerMinute * clampNumber(rate, 0.65, 1.35, DISPLAY_DEFAULTS.ttsRate);
        const spokenMs = (words / effectiveWordsPerMinute) * 60000;
        return Math.max(2600, spokenMs + punctuationPauses);
    }

    function stopNarration() {
        clearNarrationAdvanceTimer();
        if ("speechSynthesis" in window) {
            window.speechSynthesis.cancel();
        }
    }

    function canNarrate() {
        return "speechSynthesis" in window && Boolean(window.SpeechSynthesisUtterance);
    }

    function getAvailableVoices() {
        return canNarrate() ? window.speechSynthesis.getVoices() : [];
    }

    function findPreferredNarratorVoice(voices) {
        return voices.find((voice) => /google/i.test(voice.name) && /uk|united kingdom|gb|en-gb/i.test(`${voice.name} ${voice.lang}`) && /male/i.test(voice.name))
            || voices.find((voice) => /google/i.test(voice.name) && /en-gb/i.test(voice.lang || ""))
            || voices.find((voice) => /en-gb/i.test(voice.lang || ""));
    }

    function populateVoiceOptions(state) {
        const select = graphEl.querySelector("[data-tts-voice]");
        if (!select) return;

        const voices = getAvailableVoices();
        let current = state.displaySettings.ttsVoice || "";
        if (!current && voices.length) {
            const preferred = findPreferredNarratorVoice(voices);
            if (preferred) current = preferred.voiceURI;
            if (preferred && !loadSetting(STORAGE_KEYS.ttsVoice, "")) {
                state.displaySettings.ttsVoice = preferred.voiceURI;
            }
        }
        select.innerHTML = [
            `<option value="">Browser default</option>`,
            ...voices.map((voice) => {
                const label = `${voice.name}${voice.lang ? ` (${voice.lang})` : ""}${voice.localService ? "" : " - network"}`;
                return `<option value="${escapeHtml(voice.voiceURI)}" ${voice.voiceURI === current ? "selected" : ""}>${escapeHtml(label)}</option>`;
            })
        ].join("");

        if (current && !voices.some((voice) => voice.voiceURI === current)) {
            select.value = "";
        } else if (current) {
            select.value = current;
        }
    }

    function ensureInterfaceTourSeen(state) {
        if (hasCompletedInterfaceTour()) return;
        if (document.querySelector(".xana-interface-tour")) return;
        startInterfaceTour(state, { forced: true });
    }

    function startInterfaceTour(state, options = {}) {
        document.querySelectorAll(".xana-interface-tour").forEach((el) => el.remove());
        document.querySelectorAll(".xana-tour-target").forEach((el) => el.classList.remove("xana-tour-target"));

        const forced = Boolean(options.forced);
        const steps = [
            {
                selector: ".xana-searcher",
                title: "Search",
                body: "Search by name, topic, or node address."
            },
            {
                selector: "[data-depth-select]",
                title: "Graph Range",
                body: "Choose how many connections out from the selected node to show."
            },
            {
                selector: "#xana-stage",
                title: "Graph",
                body: "Click a node to open it. Drag nodes to rearrange them."
            },
            {
                selector: ".xana-controls-strip",
                title: "Controls",
                body: "- zooms out, □ fits the graph, and + zooms in. The rest of this bar opens filters, path tracing, tours, settings, and tools."
            },
            {
                selector: "[data-filter-toggle]",
                title: "Filters",
                body: "Choose which kinds of nodes and connections to show."
            },
            {
                selector: "[data-path-open]",
                title: "Paths",
                body: "Find how two nodes are connected."
            },
            {
                selector: "[data-tour-toggle]",
                title: "Node Tour",
                body: "Follow a tour with narration or timed playback."
            },
            {
                selector: "#xana-panel",
                title: "Reader",
                body: "Read the selected page here."
            },
            {
                selector: ".xana-connections",
                title: "Follow relationships",
                body: "Open Connections to browse related pages."
            },
            {
                selector: "[data-settings-toggle]",
                title: "Settings",
                body: "Adjust the appearance, text size, and narration."
            },
            {
                selector: "[data-tools-toggle]",
                title: "Tools",
                body: "Review suggestions, check data, or reopen this tour."
            }
        ];

        let index = 0;
        renderInterfaceTourStep();

        function renderInterfaceTourStep() {
            document.querySelectorAll(".xana-interface-tour, .xana-tour-spotlight").forEach((el) => el.remove());
            document.querySelectorAll(".xana-tour-target").forEach((el) => el.classList.remove("xana-tour-target"));

            const step = steps[index];
            const target = document.querySelector(step.selector);
            if (target) target.classList.add("xana-tour-target");

            const overlay = document.createElement("div");
            overlay.className = "xana-interface-tour";
            overlay.setAttribute("data-tts-skip", "");
            overlay.innerHTML = `
                <div class="xana-interface-tour-card">
                    <div class="xana-interface-tour-count">${index + 1} / ${steps.length}</div>
                    <h2>${escapeHtml(step.title)}</h2>
                    <p>${escapeHtml(step.body)}</p>
                    <div class="xana-interface-tour-actions">
                        <button type="button" data-tour-close>${forced ? "Skip" : "Close"}</button>
                        <button type="button" data-tour-prev ${index === 0 ? "disabled" : ""}>Back</button>
                        <button type="button" data-tour-next>${index === steps.length - 1 ? "Done" : "Next"}</button>
                    </div>
                </div>
            `;
            document.body.appendChild(overlay);

            overlay.querySelector("[data-tour-close]")?.addEventListener("click", closeInterfaceTour);
            overlay.querySelector("[data-tour-prev]")?.addEventListener("click", () => {
                index = Math.max(0, index - 1);
                renderInterfaceTourStep();
            });
            overlay.querySelector("[data-tour-next]")?.addEventListener("click", () => {
                if (index >= steps.length - 1) {
                    closeInterfaceTour();
                    return;
                }
                index += 1;
                renderInterfaceTourStep();
            });
        }

        function closeInterfaceTour() {
            markInterfaceTourCompleted();
            document.querySelectorAll(".xana-interface-tour").forEach((el) => el.remove());
            document.querySelectorAll(".xana-tour-target").forEach((el) => el.classList.remove("xana-tour-target"));
        }
    }

    function renderPanelImage(node, state) {
        if (!node.image) return "";

        const mediaType = node.primary_media_node?.media_type || node.media_type || "";
        const src = node.image || "";

        // Non-visual media: render a square icon placeholder instead of a broken <img>
        if (["document", "audio", "video"].includes(mediaType) ||
            (!mediaType && (src.endsWith(".pdf") || src.endsWith(".mp3") || src.endsWith(".mp4")))) {
            const isAudio = mediaType === "audio" || src.endsWith(".mp3");
            const isVideo = mediaType === "video" || src.endsWith(".mp4");
            const iconSvg = isAudio
                ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path stroke-linecap="round" stroke-linejoin="round" d="M19.114 5.636a9 9 0 0 1 0 12.728M16.463 8.288a5.25 5.25 0 0 1 0 7.424M6.75 8.25l4.72-4.72a.75.75 0 0 1 1.28.53v15.88a.75.75 0 0 1-1.28.53l-4.72-4.72H4.51c-.88 0-1.704-.507-1.938-1.354A9.009 9.009 0 0 1 2.25 12c0-.83.112-1.633.322-2.396C2.806 8.756 3.63 8.25 4.51 8.25H6.75Z"/></svg>`
                : isVideo
                    ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path stroke-linecap="round" stroke-linejoin="round" d="m15.75 10.5 4.72-4.72a.75.75 0 0 1 1.28.53v11.38a.75.75 0 0 1-1.28.53l-4.72-4.72M4.5 18.75h9a2.25 2.25 0 0 0 2.25-2.25v-9a2.25 2.25 0 0 0-2.25-2.25h-9A2.25 2.25 0 0 0 2.25 7.5v9a2.25 2.25 0 0 0 2.25 2.25Z"/></svg>`
                    : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path stroke-linecap="round" stroke-linejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 0 0-3.375-3.375h-1.5A1.125 1.125 0 0 1 13.5 7.125v-1.5a3.375 3.375 0 0 0-3.375-3.375H8.25m2.25 0H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 0 0-9-9Z"/></svg>`;
            const ext = src.split(".").pop().toUpperCase();
            const nodeId = node.primary_media_node?.id;
            const linkHref = src;
            return `
                <a
                    class="xana-node-image xana-node-image--doc-placeholder"
                    href="${escapeHtml(linkHref)}"
                    target="_blank"
                    rel="noopener"
                    title="${escapeHtml(node.primary_media_node?.title || node.title || ext + " file")}"
                    ${nodeId ? `data-node-jump="${escapeHtml(nodeId)}"` : ""}
                >
                    ${iconSvg}
                    <span class="xana-doc-placeholder-ext">${escapeHtml(ext)}</span>
                </a>
            `;
        }

        const isContain = ["diagram", "screenshot"].includes(mediaType) || src.toLowerCase().endsWith(".svg");
        const imageClass = `xana-node-image${isContain ? " xana-node-image--contain" : ""}`;

        if (node.primary_media_node) {
            return `
                <a
                    class="xana-node-image-link"
                    href="${escapeHtml(nodeHref(node.primary_media_node, state))}"
                    data-node-jump="${escapeHtml(node.primary_media_node.id)}"
                >
                    <img
                        class="${imageClass} xana-node-image--panel"
                        src="${escapeHtml(src)}"
                        alt="${escapeHtml(node.image_alt || node.title || "")}"
                    >
                </a>
            `;
        }

        return `
            <button
                type="button"
                class="xana-node-image-link xana-node-image-lightbox-trigger"
                data-lightbox-src="${escapeHtml(src)}"
                data-lightbox-alt="${escapeHtml(node.image_alt || node.title || "")}"
                title="Click to enlarge"
                aria-label="Enlarge image"
            >
                <img
                    class="${imageClass} xana-node-image--panel"
                    src="${escapeHtml(src)}"
                    alt="${escapeHtml(node.image_alt || node.title || "")}"
                >
            </button>
        `;
    }

    let activeLightboxKeyHandler = null;

    function closeImageLightbox() {
        document.querySelectorAll(".xana-image-lightbox").forEach((el) => el.remove());
        if (activeLightboxKeyHandler) {
            document.removeEventListener("keydown", activeLightboxKeyHandler);
            activeLightboxKeyHandler = null;
        }
    }

    function openImageLightbox(src, alt) {
        if (!src) return;
        closeImageLightbox();

        const overlay = document.createElement("div");
        overlay.className = "xana-image-lightbox";
        overlay.setAttribute("role", "dialog");
        overlay.setAttribute("aria-modal", "true");
        overlay.setAttribute("aria-label", alt || "Enlarged image");
        overlay.innerHTML = `
            <button type="button" class="xana-image-lightbox-close" aria-label="Close">&times;</button>
            <img class="xana-image-lightbox-img" src="${escapeHtml(src)}" alt="${escapeHtml(alt || "")}">
        `;

        overlay.addEventListener("click", (event) => {
            if (event.target === overlay || event.target.closest(".xana-image-lightbox-close")) {
                closeImageLightbox();
            }
        });

        activeLightboxKeyHandler = (event) => {
            if (event.key === "Escape") {
                closeImageLightbox();
            }
        };
        document.addEventListener("keydown", activeLightboxKeyHandler);

        document.body.appendChild(overlay);
    }

    function renderMediaProvenance(node) {
        const media = node.primary_media_node || ((node.image && (node.source_url || node.creator || node.rights_status || node.license_url || node.media_type)) ? node : null);
        if (!media) return "";

        return `
            <div class="xana-media-credit">
                <a
                    href="${escapeHtml(media.id ? nodeHref(media, { allNodes: [media] }) : (media.source_url || media.file || media.asset_path || "#"))}"
                    ${media.id ? `data-node-jump="${escapeHtml(media.id)}"` : ""}
                >
                    ${escapeHtml(media.title || "Media node")}
                </a>
                ${media.creator ? `<span>Creator: ${escapeHtml(media.creator)}</span>` : ""}
                ${media.created_date ? `<span>Date: ${escapeHtml(media.created_date)}</span>` : ""}
                ${media.rights_status ? `<span>Rights: ${escapeHtml(media.rights_status)}</span>` : ""}
            </div>
        `;
    }

    function renderMediaWarning(node) {
        if (!node.media_warning) return "";

        return `
            <div class="xana-media-warning">
                ${escapeHtml(node.media_warning)}
            </div>
        `;
    }

    function renderSourceInfo(node, relatedEdges = [], allNodes = []) {
        const type = node.type;
        const isSource = type === "source" || type === "publication";
        const isMedia = type === "media";
        const isEventLike = type === "event" || Array.isArray(node.facets) && node.facets.includes("event");
        const isCommunicationLike = type === "communication" || Array.isArray(node.facets) && node.facets.includes("communication");
        if (!isSource && !isMedia && !isEventLike && !isCommunicationLike) return "";

        const rows = [];
        const pushRow = (label, value) => {
            if (!value && value !== 0) return;
            rows.push(`<tr><th>${escapeHtml(label)}</th><td>${value}</td></tr>`);
        };
        const pushTextRow = (label, value) => {
            if (value === undefined || value === null || value === "") return;
            pushRow(label, escapeHtml(String(value)));
        };
        const pushUrlRow = (label, value) => {
            if (!value) return;
            pushRow(label, `<a href="${escapeHtml(value)}" target="_blank" rel="noopener noreferrer">${escapeHtml(value)}</a>`);
        };
        const pushListRow = (label, values) => {
            const items = Array.isArray(values)
                ? values.map((value) => String(value || "").trim()).filter(Boolean)
                : [];
            if (!items.length) return;
            pushTextRow(label, items.join(", "));
        };
        const occurredAtEdge = relatedEdges.find((edge) => edge.source === node.id && edge.type === "occurred_at");
        const occurredAtPlace = occurredAtEdge
            ? allNodes.find((candidate) => candidate.id === occurredAtEdge.target)
            : null;

        if (isSource) {
            pushTextRow("Author", node.author);
            pushTextRow("Publisher", node.publisher);
            pushTextRow("Year", node.year);
        }
        if (isMedia) {
            pushTextRow("Creator", node.creator);
            pushTextRow("Date", node.created_date);
            pushTextRow("Source", node.source_name);
            pushTextRow("MIME type", node.mime_type);
        }
        if (isEventLike || isSource || isCommunicationLike) {
            pushTextRow("Date", node.date);
            pushTextRow("Start", node.start_date);
            pushTextRow("End", node.end_date);
            pushTextRow("Place", node.place || occurredAtPlace?.title || "");
        }
        if (isCommunicationLike) {
            pushTextRow("Model", node.communication_model);
            pushTextRow("Pattern", node.communication_pattern);
            pushTextRow("Medium", node.medium);
            pushListRow("Participants", node.participants);
            pushListRow("Audience", node.audience);
        }
        if (isSource || isEventLike || isCommunicationLike) {
            pushListRow("People", node.people);
            pushListRow("Organizations", node.organizations);
            pushListRow("Sources", node.sources);
        }
        if (node.source_url) {
            pushUrlRow("URL", node.source_url);
        }
        pushUrlRow("Archive", node.archive_url);
        pushTextRow("Rights", node.rights_status);
        if (node.license) {
            const cell = node.license_url
                ? `<a href="${escapeHtml(node.license_url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(node.license)}</a>`
                : escapeHtml(node.license);
            pushRow("License", cell);
        }

        if (!rows.length) return "";

        return `<div class="xana-source-info">${renderSourceActions(node)}<table class="xana-source-table">${rows.join("")}</table></div>`;
    }

    function renderSourceActions(node) {
        if (!node.source_url) return "";
        const label = node.source_platform_label || "Open source";
        const platform = node.source_platform || "web";
        const glyph = sourcePlatformFor(node.source_url)?.glyph || "↗";

        return `
            <div class="xana-source-actions">
                <a class="xana-source-chip" data-platform="${escapeHtml(platform)}" href="${escapeHtml(node.source_url)}" target="_blank" rel="noopener noreferrer">
                    <span class="xana-source-chip-icon" aria-hidden="true">${escapeHtml(glyph)}</span>
                    <span>${escapeHtml(label)}</span>
                </a>
            </div>
        `;
    }

    function relationshipList(edges, otherKey, allNodes) {
        const items = edges.map((edge) => {
            const other = allNodes.find((node) => node.id === edge[otherKey]);
            if (!other) return "";

            const relDisplay = (edge.type || "related").replace(/_/g, " ");
            const weight = Math.min(5, Math.max(1, Number(edge.weight || 1)));
            const weightDots = "\u25CF".repeat(weight) + "\u25CB".repeat(5 - weight);

            return `
                <li class="xana-rel-item">
                    <a class="xana-rel-link" href="${escapeHtml(nodeHref(other, { allNodes }))}" data-node-jump="${escapeHtml(other.id)}">
                        <span class="xana-rel-title">${escapeHtml(other.title || other.id)}</span>
                        <span class="xana-rel-meta">
                            ${renderTypeBadge(other.type, "xana-type-badge--sm")}
                            <span class="xana-rel-edge-type">${escapeHtml(relDisplay)}</span>
                            <span class="xana-rel-weight" title="weight ${weight}">${weightDots}</span>
                        </span>
                    </a>
                </li>
            `;
        }).filter(Boolean);

        if (!items.length) return `<p class="xana-empty">None.</p>`;

        return `<ul class="xana-relations">${items.join("")}</ul>`;
    }

    function getNodeViolations(node, allEdges, allNodes) {
        const violations = [];
        const nodeIds = allNodes ? new Set(allNodes.map((n) => n.id)) : null;

        if (!node.type) {
            violations.push({ code: "missing_type", message: "Missing type field." });
        } else if (!VALID_NODE_TYPES.has(node.type)) {
            violations.push({ code: "invalid_type", message: `Invalid type "${node.type}". Not in the loaded node-type registry.` });
        }

        if (!node.title) {
            violations.push({ code: "missing_title", message: "Missing title." });
        }

        if (node.importance === undefined || node.importance === null || node.importance === "") {
            violations.push({ code: "missing_importance", message: "Missing importance value." });
        }

        if (!node.summary) {
            violations.push({ code: "missing_summary", message: "Missing summary." });
        }

        if (node.type !== "media" && node.image && !node.primary_media && !node.media_type) {
            violations.push({ code: "naked_image", message: "Image field is present without primary_media or media_type. Add media_type when the node directly carries the asset, or set primary_media when it should point to a separate media node." });
        }

        if (node.type === "media") {
            if (!node.file) violations.push({ code: "media_missing_file", message: "Media node missing file field." });
            if (!node.alt) violations.push({ code: "media_missing_alt", message: "Media node missing alt field." });
            if (!node.rights_status) violations.push({ code: "media_missing_rights", message: "Media node missing rights_status field." });
        }

        const seenInvalidRelTypes = new Set();
        const seenDanglingTargets = new Set();
        allEdges.forEach((edge) => {
            if (edge.source !== node.id && edge.target !== node.id) return;
            const normalizedType = normalizeRelationshipType(edge.type);
            if (!normalizedType) return;
            if (!VALID_RELATIONSHIP_TYPES.has(normalizedType) && !seenInvalidRelTypes.has(normalizedType)) {
                seenInvalidRelTypes.add(normalizedType);
                violations.push({ code: "invalid_rel_type", message: `Invalid relationship type "${normalizedType}".` });
            }
            // Dangling reference: edge points to a node that doesn't exist
            if (nodeIds && edge.source === node.id && !nodeIds.has(edge.target) && !seenDanglingTargets.has(edge.target)) {
                seenDanglingTargets.add(edge.target);
                violations.push({ code: "dangling_ref", message: `Target "${edge.target}" not found.` });
            }
        });

        return violations;
    }

    function renderNodeViolations(node, allEdges, allNodes) {
        const violations = getNodeViolations(node, allEdges, allNodes);
        if (!violations.length) return "";

        return `
            <section class="xana-violations-section">
                <h2>&#9888; Schema violations (${violations.length})</h2>
                <ul class="xana-violations-list">
                    ${violations.map((v) => `<li class="xana-violation xana-violation-${escapeHtml(v.code)}">${escapeHtml(v.message)}</li>`).join("")}
                </ul>
            </section>
        `;
    }

    function formatViolationCode(code) {
        const labels = {
            missing_type: "Missing type",
            invalid_type: "Invalid type",
            missing_title: "Missing title",
            missing_importance: "Missing importance",
            missing_summary: "Missing summary",
            naked_image: "Naked image (no media node)",
            media_missing_file: "Media — missing file",
            media_missing_alt: "Media — missing alt text",
            media_missing_rights: "Media — missing rights_status",
            invalid_rel_type: "Invalid relationship type",
            dangling_ref: "Dangling reference (target not found)"
        };
        return labels[code] || code.replace(/_/g, " ");
    }

    function runSchemaAudit(state) {
        const results = [];

        state.allNodes.forEach((node) => {
            const violations = getNodeViolations(node, state.allEdgesRaw, state.allNodes);
            if (violations.length > 0) {
                results.push({ node, violations });
            }
        });

        results.sort((a, b) => b.violations.length - a.violations.length);
        state.auditResults = results;
        state.auditPassed = results.length === 0;
        renderAuditResults(state);
    }

    function openPathExplorer(state) {
        state.pathExplorer = openViewerPathExplorer(state.pathExplorer, state.focusId || "", { preferSource: true });
        if (!state.pathExplorer.targetQuery && state.previousFocusId) {
            state.pathExplorer = updateViewerPathField(state.pathExplorer, "targetQuery", state.previousFocusId);
        }
        state.auditMode = false;
        state.auditResults = [];
        graphEl.querySelector("[data-path-open]")?.classList.add("active");
        graphEl.querySelector("[data-path-open]")?.setAttribute("aria-expanded", "true");
        renderPathExplorer(state);
    }

    function closePathExplorer(state) {
        state.pathExplorer = closeViewerPathExplorer(state.pathExplorer);

        const stageEl = document.getElementById("xana-stage");
        const pathStageEl = document.getElementById("xana-path-stage");
        if (pathStageEl) {
            pathStageEl.hidden = true;
            pathStageEl.innerHTML = "";
        }
        if (stageEl) stageEl.hidden = state.displaySettings.viewerMode === "tree";
        const treeStage = graphEl.querySelector('#xana-tree-stage');
        if (treeStage) treeStage.hidden = state.displaySettings.viewerMode !== "tree";
        graphEl.querySelector("[data-path-open]")?.classList.remove("active");
        graphEl.querySelector("[data-path-open]")?.setAttribute("aria-expanded", "false");

        if (state.graph) {
            state.graph.resize?.();
            fitReadableNeighborhood(state.graph);
        }
    }

    function resolveNodeSelection(query, allNodes) {
        return resolveViewerNodeSelection(query, allNodes);
    }

    function buildPathOptions(allNodes) {
        return allNodes.map((node) => {
            const title = escapeHtml(node.title || node.id || "");
            const id = escapeHtml(node.id || "");
            return `<option value="${id}" label="${title}"></option>`;
        }).join("");
    }

    function findConnectivePaths(allEdges, sourceId, targetId, options = {}) {
        return findViewerConnectivePaths(allEdges, sourceId, targetId, options);
    }

    function renderPathNodeChip(node, direction = "") {
        const label = escapeHtml(node?.title || node?.id || "unknown");
        const type = escapeHtml(node?.type || "node");
        const suffix = direction ? ` <span class="xana-path-node-dir">${escapeHtml(direction)}</span>` : "";

        return `<span class="xana-path-node-chip" title="${label} (${type})">${label}${suffix}</span>`;
    }

    function renderPathExplorer(state) {
        const pathStageEl = document.getElementById("xana-path-stage");
        const auditStageEl = document.getElementById("xana-audit-stage");
        const stageEl = document.getElementById("xana-stage");

        if (!pathStageEl) return;

        if (auditStageEl) {
            auditStageEl.hidden = true;
            auditStageEl.innerHTML = "";
        }

        if (stageEl) stageEl.hidden = true;
        const treeStage = graphEl.querySelector('#xana-tree-stage');
        if (treeStage) treeStage.hidden = true;
        pathStageEl.hidden = false;

        const optionsHtml = buildPathOptions(state.allNodes);
        const pathState = state.pathExplorer;
        const sourceNode = resolveNodeSelection(pathState.sourceQuery, state.allNodes);
        const targetNode = resolveNodeSelection(pathState.targetQuery, state.allNodes);
        pathStageEl.innerHTML = `
            <div class="xana-path-page">
                <div class="xana-path-page-header">
                    <div class="xana-path-header-row">
                        <div>
                            <h2 class="xana-path-title">Connective Path Explorer</h2>
                            <p class="xana-path-summary">Trace relationship paths between two nodes and read the route as a short semantic story.</p>
                        </div>
                        <button type="button" class="xana-path-dismiss" data-path-dismiss>&larr; Back to graph</button>
                    </div>
                </div>

                <div class="xana-path-page-body">
                    <form class="xana-path-form" data-path-form>
                        <datalist id="xana-path-node-list">
                            ${optionsHtml}
                        </datalist>

                        <div class="xana-path-grid">
                            <label class="xana-path-field">
                                <span>From</span>
                                <input type="text" list="xana-path-node-list" data-path-source value="${escapeHtml(pathState.sourceQuery)}" placeholder="Node id or title">
                                <button type="button" class="xana-path-field-btn" data-path-use-focus="source">Use focus</button>
                            </label>

                            <label class="xana-path-field">
                                <span>To</span>
                                <input type="text" list="xana-path-node-list" data-path-target value="${escapeHtml(pathState.targetQuery)}" placeholder="Node id or title">
                                <button type="button" class="xana-path-field-btn" data-path-use-focus="target">Use focus</button>
                            </label>
                        </div>

                        <div class="xana-path-actions">
                            <label class="xana-path-hop-limit">
                                <span>Hop limit</span>
                                <input type="number" min="1" max="${PATH_MAX_HOPS}" step="1" data-path-max-depth value="${clampNumber(pathState.maxDepth, 1, PATH_MAX_HOPS, 6)}">
                            </label>
                            <label class="xana-path-toggle">
                                <input type="checkbox" data-path-allow-reverse ${pathState.allowReverse ? "checked" : ""}>
                                <span>Trace both directions</span>
                            </label>
                            <button type="button" class="xana-path-swap" data-path-swap>Swap</button>
                            <button type="submit" class="xana-path-trace">Trace paths</button>
                        </div>
                    </form>

                    <div class="xana-path-meta" aria-live="polite">
                        ${sourceNode ? `From <strong>${escapeHtml(sourceNode.title || sourceNode.id)}</strong>` : `<span>Choose a source node.</span>`}
                        ${targetNode ? `To <strong>${escapeHtml(targetNode.title || targetNode.id)}</strong>` : `<span>Choose a target node.</span>`}
                    </div>

                    ${renderPathResults(state, sourceNode, targetNode)}
                </div>
            </div>
        `;

        const sourceInput = pathStageEl.querySelector("[data-path-source]");
        const targetInput = pathStageEl.querySelector("[data-path-target]");

        sourceInput?.addEventListener("input", () => {
            state.pathExplorer = updateViewerPathField(state.pathExplorer, "sourceQuery", sourceInput.value);
        });

        targetInput?.addEventListener("input", () => {
            state.pathExplorer = updateViewerPathField(state.pathExplorer, "targetQuery", targetInput.value);
        });

        pathStageEl.querySelector("[data-path-form]")?.addEventListener("submit", (event) => {
            event.preventDefault();

            const sourceValue = sourceInput?.value || "";
            const targetValue = targetInput?.value || "";
            const reverseToggle = pathStageEl.querySelector("[data-path-allow-reverse]");
            const maxDepthInput = pathStageEl.querySelector("[data-path-max-depth]");

            state.pathExplorer = updateViewerPathField(state.pathExplorer, "sourceQuery", sourceValue);
            state.pathExplorer = updateViewerPathField(state.pathExplorer, "targetQuery", targetValue);
            state.pathExplorer = setViewerPathAllowReverse(state.pathExplorer, Boolean(reverseToggle?.checked));
            state.pathExplorer = setViewerPathMaxDepth(state.pathExplorer, maxDepthInput?.value, {
                maxDepth: PATH_MAX_HOPS,
                fallbackDepth: 6
            });

            runPathExplorer(state);
        });

        pathStageEl.querySelector("[data-path-dismiss]")?.addEventListener("click", () => {
            closePathExplorer(state);
        });

        pathStageEl.querySelectorAll("[data-path-use-focus]").forEach((button) => {
            button.addEventListener("click", () => {
                const slot = button.getAttribute("data-path-use-focus");
                if (slot === "source") {
                    state.pathExplorer = setViewerPathEndpointFromFocus(state.pathExplorer, "source", state.focusId || "");
                    if (sourceInput) sourceInput.value = state.pathExplorer.sourceQuery;
                }
                if (slot === "target") {
                    state.pathExplorer = setViewerPathEndpointFromFocus(state.pathExplorer, "target", state.focusId || "");
                    if (targetInput) targetInput.value = state.pathExplorer.targetQuery;
                }
            });
        });

        pathStageEl.querySelector("[data-path-swap]")?.addEventListener("click", () => {
            state.pathExplorer = swapViewerPathEndpoints(state.pathExplorer);
            if (sourceInput) sourceInput.value = state.pathExplorer.sourceQuery;
            if (targetInput) targetInput.value = state.pathExplorer.targetQuery;
        });

        pathStageEl.querySelector("[data-path-allow-reverse]")?.addEventListener("change", (event) => {
            state.pathExplorer = setViewerPathAllowReverse(state.pathExplorer, Boolean(event.target.checked));
        });

        pathStageEl.querySelector("[data-path-max-depth]")?.addEventListener("input", (event) => {
            state.pathExplorer = setViewerPathMaxDepth(state.pathExplorer, event.target.value, {
                maxDepth: PATH_MAX_HOPS,
                fallbackDepth: 6
            });
        });
    }

    function runPathExplorer(state) {
        const queryResult = executeViewerPathQuery(state.pathExplorer, state.allNodes, state.allEdges);
        state.pathExplorer = queryResult.pathState;
        renderPathExplorer(state);
    }

    function renderPathResults(state, sourceNode, targetNode) {
        const pathState = state.pathExplorer;

        if (!sourceNode || !targetNode) {
            return `<p class="xana-path-empty">Pick a source and target node, then trace the connective path.</p>`;
        }

        if (sourceNode.id === targetNode.id) {
            return `<p class="xana-path-empty">Choose two different nodes.</p>`;
        }

        if (!pathState.results.length) {
            return `<p class="xana-path-empty">${escapeHtml(pathState.summary || "No connective path found yet.")}</p>`;
        }

        return `
            <div class="xana-path-results">
                <p class="xana-path-summary-line">${escapeHtml(pathState.summary || "")}</p>
                <ol class="xana-path-list">
                    ${pathState.results.map((path, index) => renderPathCard(path, index, state.allNodes)).join("")}
                </ol>
            </div>
        `;
    }

    function renderPathCard(path, index, allNodes) {
        const nodeById = new Map(allNodes.map((node) => [node.id, node]));
        const firstNode = nodeById.get(path.nodes[0]);
        const lastNode = nodeById.get(path.nodes[path.nodes.length - 1]);
        const story = renderPathStory(path, nodeById);

        const hopsHtml = path.hops.map((hop, hopIndex) => {
            const fromNode = nodeById.get(hop.fromId);
            const toNode = nodeById.get(hop.toId);
            const relationLabel = escapeHtml((hop.edge.type || "related").replace(/_/g, " "));
            const arrow = hop.reversed ? "&larr;" : "&rarr;";
            const weight = Number(hop.edge.weight || 1);

            return `
                <li class="xana-path-hop">
                    <span class="xana-path-hop-index">${hopIndex + 1}</span>
                    <span class="xana-path-hop-from">${renderPathNodeChip(fromNode, "from")}</span>
                    <span class="xana-path-hop-arrow">${arrow}</span>
                    <span class="xana-path-hop-rel" title="weight ${weight}">${relationLabel}</span>
                    <span class="xana-path-hop-arrow">${arrow}</span>
                    <span class="xana-path-hop-to">${renderPathNodeChip(toNode, hop.reversed ? "reverse" : "to")}</span>
                </li>
            `;
        }).join("");

        return `
            <li class="xana-path-card">
                <div class="xana-path-card-header">
                    <div>
                        <h3>Path ${index + 1}</h3>
                        <p>${path.hops.length} hop${path.hops.length === 1 ? "" : "s"}</p>
                    </div>
                    <div class="xana-path-card-endpoints">
                        ${renderPathNodeChip(firstNode)}
                        <span>&rarr;</span>
                        ${renderPathNodeChip(lastNode)}
                    </div>
                </div>
                <p class="xana-path-story">${story}</p>
                <ol class="xana-path-hop-list">
                    ${hopsHtml}
                </ol>
            </li>
        `;
    }

    function renderPathStory(path, nodeById) {
        return buildViewerPathStory(path, nodeById);
    }

    function relationshipPhrase(type, reversed = false) {
        return viewerRelationshipPhrase(type, reversed);
    }

    function renderAuditResults(state) {
        const stageEl = document.getElementById("xana-stage");
        const auditStageEl = document.getElementById("xana-audit-stage");
        const pathStageEl = document.getElementById("xana-path-stage");
        const auditRunBtn = graphEl.querySelector("[data-audit-run]");
        const auditClearBtn = graphEl.querySelector("[data-audit-clear]");
        const metaEl = graphEl.querySelector(".xana-audit-meta");

        if (!auditStageEl) return;

        if (!state.auditResults.length) {
            state.auditMode = false;

            if (stageEl) stageEl.hidden = state.displaySettings.viewerMode === "tree";
        const treeStage = graphEl.querySelector('#xana-tree-stage');
        if (treeStage) treeStage.hidden = state.displaySettings.viewerMode !== "tree";
            auditStageEl.hidden = true;
            auditStageEl.innerHTML = "";
            if (pathStageEl) {
                pathStageEl.hidden = true;
                pathStageEl.innerHTML = "";
            }

            if (auditRunBtn) {
                auditRunBtn.classList.remove("audit-active", "audit-pass", "audit-fail");
                // Show pass/fail icon if we just ran the audit (auditPassed is set),
                // otherwise restore the default warning icon.
                if (state.auditPassed === true) {
                    auditRunBtn.textContent = "Published data check passed";
                    auditRunBtn.classList.add("audit-pass");
                    auditRunBtn.title = "Audit passed \u2014 no violations";
                } else {
                    auditRunBtn.textContent = "Check published data";
                    auditRunBtn.title = "Check published data";
                }
            }
            if (auditClearBtn) auditClearBtn.hidden = true;
            if (metaEl) { metaEl.textContent = ""; metaEl.hidden = true; }

            if (state.graph) {
                state.graph.resize?.();
                fitReadableNeighborhood(state.graph);
            }

            return;
        }

        state.auditMode = true;

        if (stageEl) stageEl.hidden = true;
        const treeStage = graphEl.querySelector('#xana-tree-stage');
        if (treeStage) treeStage.hidden = true;
        auditStageEl.hidden = false;
        if (pathStageEl) {
            pathStageEl.hidden = true;
            pathStageEl.innerHTML = "";
        }

        const total = state.auditResults.length;
        const violationCount = state.auditResults.reduce((sum, r) => sum + r.violations.length, 0);

        if (auditRunBtn) {
            auditRunBtn.classList.remove("audit-pass");
            auditRunBtn.classList.add("audit-active", "audit-fail");
            auditRunBtn.textContent = "Published data issues";
            auditRunBtn.title = `Audit: ${total} node${total === 1 ? "" : "s"} \u00B7 ${violationCount} issue${violationCount === 1 ? "" : "s"}`;
        }

        if (auditClearBtn) auditClearBtn.hidden = false;

        if (metaEl) {
            metaEl.textContent = `${total} node${total === 1 ? "" : "s"} · ${violationCount} issue${violationCount === 1 ? "" : "s"}`;
            metaEl.hidden = false;
        }

        // Group violations by code
        const byCode = {};
        state.auditResults.forEach(({ node, violations }) => {
            violations.forEach((v) => {
                if (!byCode[v.code]) byCode[v.code] = [];
                byCode[v.code].push({ node, message: v.message });
            });
        });

        const sortedGroups = Object.entries(byCode).sort((a, b) => b[1].length - a[1].length);

        auditStageEl.innerHTML = `
            <div class="xana-audit-page">
                <div class="xana-audit-page-header">
                    <div class="xana-audit-header-row">
                        <div>
                            <h2 class="xana-audit-title">Published Data Check</h2><p>Checks the published viewer records and their media metadata. This is not full substrate schema validation.</p>
                            <p class="xana-audit-summary">${total} node${total === 1 ? "" : "s"} with violations &middot; ${violationCount} total issue${violationCount === 1 ? "" : "s"}</p>
                        </div>
                        <button type="button" class="xana-audit-dismiss" data-audit-dismiss>&#8592; Back to graph</button>
                    </div>
                </div>
                <div class="xana-audit-page-body">
                    ${sortedGroups.map(([code, items]) => `
                        <section class="xana-audit-group">
                            <h3 class="xana-audit-group-title">
                                ${escapeHtml(formatViolationCode(code))}
                                <span class="xana-audit-count">${items.length}</span>
                            </h3>
                            <ul class="xana-audit-node-list">
                                ${items.map(({ node, message }) => `
                                    <li>
                                        <button type="button" class="xana-audit-node-btn" data-audit-jump="${escapeHtml(node.id)}">
                                            <span class="xana-audit-node-title">${escapeHtml(node.title || node.id)}</span>
                                            <span class="xana-audit-node-type">${escapeHtml(node.type || "unknown")}</span>
                                            <span class="xana-audit-node-msg">${escapeHtml(message)}</span>
                                        </button>
                                    </li>
                                `).join("")}
                            </ul>
                        </section>
                    `).join("")}
                </div>
            </div>
        `;

        auditStageEl.querySelectorAll("[data-audit-jump]").forEach((btn) => {
            btn.addEventListener("click", () => {
                const id = btn.getAttribute("data-audit-jump");
                state.auditMode = false;
                state.auditResults = [];

                if (stageEl) stageEl.hidden = state.displaySettings.viewerMode === "tree";
        const treeStage = graphEl.querySelector('#xana-tree-stage');
        if (treeStage) treeStage.hidden = state.displaySettings.viewerMode !== "tree";
                if (auditStageEl) {
                    auditStageEl.hidden = true;
                    auditStageEl.innerHTML = "";
                }

                if (auditRunBtn) {
                    auditRunBtn.classList.remove("audit-active", "audit-pass", "audit-fail");
                    auditRunBtn.textContent = "Check published data";
                    auditRunBtn.title = "Check published data";
                }
                if (auditClearBtn) auditClearBtn.hidden = true;
                if (metaEl) { metaEl.textContent = ""; metaEl.hidden = true; }

                travelToNode(id, state, true);
            });
        });

        auditStageEl.querySelector("[data-audit-dismiss]")?.addEventListener("click", () => {
            state.auditMode = false;
            state.auditResults = [];

            if (stageEl) stageEl.hidden = state.displaySettings.viewerMode === "tree";
        const treeStage = graphEl.querySelector('#xana-tree-stage');
        if (treeStage) treeStage.hidden = state.displaySettings.viewerMode !== "tree";
            if (auditStageEl) {
                auditStageEl.hidden = true;
                auditStageEl.innerHTML = "";
            }

            if (auditRunBtn) {
                auditRunBtn.classList.remove("audit-active", "audit-pass", "audit-fail");
                auditRunBtn.textContent = "Check published data";
                auditRunBtn.title = "Check published data";
            }
            if (auditClearBtn) auditClearBtn.hidden = true;
            if (metaEl) { metaEl.textContent = ""; metaEl.hidden = true; }

            if (state.graph) {
                state.graph.resize?.();
                fitReadableNeighborhood(state.graph);
            }
        });
    }

    function normalizePanelLinks(state) {
        const nodeById = new Map(state.allNodes.map((n) => [n.id, n]));

        panelEl.querySelectorAll("a").forEach((link) => {
            const href = link.getAttribute("href");

            if (!href || href.startsWith("#")) return;
            if (link.hasAttribute("data-node-jump")) return;

            const protocolTarget = resolveProtocolAddress(href, state);
            if (protocolTarget) {
                link.setAttribute("href", nodeHref(protocolTarget.nodeId, state));
                link.dataset.nodeJump = protocolTarget.nodeId;
                if (protocolTarget.fragmentId) {
                    link.dataset.fragmentJump = protocolTarget.fragmentId;
                }

                link.addEventListener("click", (event) => {
                    event.preventDefault();
                    closeTransientUi(state, { clearSearch: true });
                    state.pendingFragmentHighlight = protocolTarget.fragmentId
                        ? {
                            nodeId: protocolTarget.nodeId,
                            fragmentId: protocolTarget.fragmentId,
                            fragment: protocolTarget.fragment
                        }
                        : null;
                    travelToNode(protocolTarget.nodeId, state, true);
                    if (protocolTarget.nodeId === state.focusId) {
                        highlightPendingFragment(state);
                    }
                });
                return;
            }

            // Primary match: compare normalized URL paths (works for absolute hrefs).
            let matchingNode = state.allNodes.find((node) => {
                return normalizePath(node.url) === normalizePath(href);
            });

            // Fallback: treat type-aware routes and old "node/<id>" routes as
            // local node links.
            if (!matchingNode) {
                const stripped = href.replace(/^\//, "").replace(/\/$/, "");
                const routeParts = stripped.split("/");
                const candidateId = routeParts.length >= 2 ? routeParts.at(-1) : stripped;
                matchingNode = nodeById.get(candidateId);
            }

            if (matchingNode) {
                link.setAttribute("href", nodeHref(matchingNode, state));

                link.addEventListener("click", (event) => {
                    event.preventDefault();
                    closeTransientUi(state, { clearSearch: true });
                    state.pendingFragmentHighlight = fragmentHighlightFromHref(matchingNode.id, href, state);
                    travelToNode(matchingNode.id, state, true);
                    if (matchingNode.id === state.focusId) {
                        highlightPendingFragment(state);
                    }
                });

                return;
            }

            if (isExternalUrl(href)) {
                link.setAttribute("target", "_blank");
                link.setAttribute("rel", "noopener noreferrer");
            }
        });

        panelEl.querySelectorAll("[data-node-jump]").forEach((link) => {
            link.addEventListener("click", (event) => {
                event.preventDefault();

                const ref = link.getAttribute("data-node-jump");
                const matches = state.allNodes.filter(node => node.id === ref || node.local_id === ref);
                const id = state.nodeIds.has(ref) ? ref : matches.length === 1 ? matches[0].id : null;
                if (!id) return;
                state.pendingFragmentHighlight = fragmentHighlightFromHref(id, link.href || "", state);
                const url = new URL(window.location.href);
                url.hash = state.pendingFragmentHighlight ? `fragment/${state.pendingFragmentHighlight.fragmentId}` : "";
                window.history.replaceState({}, "", url);
                closeTransientUi(state, { clearSearch: true });
                if (id === state.focusId) highlightPendingFragment(state);
                else travelToNode(id, state, true);
            });
        });

        panelEl.querySelectorAll("[data-lightbox-src]").forEach((trigger) => {
            trigger.addEventListener("click", (event) => {
                event.preventDefault();
                openImageLightbox(
                    trigger.getAttribute("data-lightbox-src"),
                    trigger.getAttribute("data-lightbox-alt")
                );
            });
        });

        // Persist connections open/closed state across panel re-renders
        const connectionsEl = panelEl.querySelector(".xana-connections");
        if (connectionsEl) {
            connectionsEl.addEventListener("toggle", () => {
                saveSetting(STORAGE_KEYS.connectionsOpen, connectionsEl.open);
            });
        }
    }

    let lastTrackedNodeId = null;
    let activeNode = null;
    let activeNodeStartedAt = 0;

    function flushNodeTiming() {
        if (!activeNode || typeof window.gtag !== "function") return;

        const durationMs = Date.now() - activeNodeStartedAt;
        if (durationMs < 3000) return;

        window.gtag("event", "node_timing", {
            node_id: activeNode.id,
            node_title: activeNode.title || activeNode.id,
            node_type: activeNode.type || "node",
            engagement_time_msec: durationMs,
            value: Math.round(durationMs / 1000)
        });
    }

    function trackNodeView(node) {
        if (!node) return;

        const title = `${node.title || node.id} · XanaNode`;
        document.title = title;

        if (node.id === lastTrackedNodeId) return;
        if (typeof window.gtag !== "function") return;

        flushNodeTiming();

        lastTrackedNodeId = node.id;
        activeNode = node;
        activeNodeStartedAt = Date.now();
        const pagePath = `${window.location.pathname}${window.location.search}` || "/";

        window.gtag("event", "page_view", {
            page_title: title,
            page_location: window.location.href,
            page_path: pagePath,
            node_id: node.id,
            node_title: node.title || node.id,
            node_type: node.type || "node"
        });
    }

    window.addEventListener("beforeunload", flushNodeTiming);
    document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "hidden") {
            flushNodeTiming();
        }
    });

    function trackSearch(query, resultsCount) {
        if (!query || typeof window.gtag !== "function") return;

        window.gtag("event", "search", {
            search_term: query,
            results_count: resultsCount
        });
    }

    function makeResizable(state) {
        const app = document.querySelector(".xana-app");

        if (!app || document.querySelector(".xana-resizer")) return;

        const resizer = document.createElement("div");
        resizer.className = "xana-resizer";
        app.insertBefore(resizer, panelEl);

        let isDragging = false;
        let raf = null;

        resizer.addEventListener("mousedown", () => {
            if (isMobileLayout()) return;

            isDragging = true;
            document.body.classList.add("is-resizing");
        });

        window.addEventListener("mouseup", () => {
            if (!isDragging) return;

            isDragging = false;
            document.body.classList.remove("is-resizing");

            const width = panelEl.getBoundingClientRect().width;
            saveSetting(STORAGE_KEYS.panelWidth, width);

                if (state.graph) {
                    state.graph.resize?.();
                    fitReadableNeighborhood(state.graph);
                }
        });

        window.addEventListener("mousemove", (event) => {
            if (!isDragging) return;

            if (raf) cancelAnimationFrame(raf);

            raf = requestAnimationFrame(() => {
                if (isMobileLayout()) return;

                const panelWidth = Math.max(320, Math.min(1000, window.innerWidth - event.clientX));
                app.style.gridTemplateColumns = `minmax(360px, 1fr) 8px ${panelWidth}px`;

                if (state.graph) {
                    state.graph.resize?.();
                }
            });
        });
    }

    function restorePanelWidth(state) {
        const app = document.querySelector(".xana-app");
        const savedWidth = loadSetting(STORAGE_KEYS.panelWidth, null);

        if (!app || !savedWidth || isMobileLayout()) return;

        const width = Math.max(320, Math.min(1000, Number(savedWidth)));
        app.style.gridTemplateColumns = `minmax(360px, 1fr) 8px ${width}px`;

        window.setTimeout(() => {
            if (state.graph) {
                state.graph.resize?.();
                fitReadableNeighborhood(state.graph);
            }
        }, 50);
    }

    function fitReadableNeighborhood(cy) {
        if (!cy) return;
        if (typeof cy.fit === "function" && typeof cy.nodes === "function") {
            const readableNodes = cy.nodes(".focused-node, .distance-1");
            const target = readableNodes.length ? readableNodes : cy.nodes();
            if (target.length) {
                cy.fit(target, getFitPadding());
            }
            return;
        }
        if (typeof cy.fit === "function") {
            cy.fit();
        }
    }

    function restoreTrailFromUrl(state) {
        const params = new URL(window.location.href).searchParams;
        const trailNode = state.allNodes.find(node => node.id === params.get("trail") || node.local_id === params.get("trail"));
        state.activeTrail = null;
        if (!trailNode) return;
        const session = startViewerPlaybackSessionForNode(trailNode, state.allNodes, {
            focusId: state.focusId, nodeIds: state.nodeIds, playback: false,
            normalizeId: value => String(value || "").trim(),
            trailOptions: { nodeIds: state.nodeIds, allEdges: state.allEdgesRaw, playback: false,
                normalizeId: value => String(value || "").trim() }
        });
        state.activeTrail = session?.activeTrail || null;
        // Reload never starts audio or timers without a user gesture.
        if (state.activeTrail) {
            try {
                const choices = JSON.parse(params.get("branches") || "{}");
                if (choices && typeof choices === "object" && !Array.isArray(choices)) {
                    for (const [after, label] of Object.entries(choices)) {
                        const branch = state.activeTrail.branches?.find(item => item.after === after);
                        const choice = branch?.choices?.find(item => item.label === label);
                        if (choice) state.activeTrail = applyViewerPlaybackBranchChoice({ activeTrail: state.activeTrail, trailBranchPrompt: branch }, choice).activeTrail;
                    }
                }
            } catch { /* Invalid optional URL state is ignored. */ }
        }
    }

    function updateUrl(nodeId, replace, state) {
        if (!nodeId) return;

        const node = window.__xanaAllNodes?.find((candidate) => candidate.id === nodeId);
        const url = new URL(window.location.href);
        url.pathname = nodeHref(node || { id: nodeId, type: "node" }, { allNodes: window.__xanaAllNodes || [] });
        url.searchParams.delete("node");
        url.searchParams.delete("ref");
        if (state?.activeTrail?.trailId) {
            url.searchParams.set("trail", state.activeTrail.trailId);
            url.searchParams.set("branches", JSON.stringify(state.activeTrail.branchChoices || {}));
        } else {
            url.searchParams.delete("trail");
            url.searchParams.delete("branches");
        }

        if (replace) {
            window.history.replaceState({ node: nodeId }, "", url);
        } else {
            window.history.pushState({ node: nodeId }, "", url);
        }

        notifyStudioNodeSelection(nodeId);
    }

    function notifyStudioNodeSelection(nodeId) {
        if (!nodeId || window.parent === window) return;

        window.parent.postMessage({
            source: "xananode-preview",
            type: "node-selected",
            nodeId,
            path: nodeHref(window.__xanaAllNodes?.find((node) => node.id === nodeId) || { id: nodeId, type: "node" }, { allNodes: window.__xanaAllNodes || [] }),
            url: window.location.href
        }, "*");
    }

    function nodeIdFromUrl(allNodes = []) {
        const pathname = window.location.pathname.replace(/\/$/, "");
        const protocolPath = pathname.replace(/^\//, "");
        if (!pathname) {
            const params = new URLSearchParams(window.location.search);
            return params.get("node") || params.get("ref");
        }
        if (/^[a-z][a-z0-9_-]*(\.[a-z][a-z0-9_-]*)*:[a-z][a-z0-9_-]*\/.+/i.test(protocolPath)) {
            return `${protocolPath}${window.location.hash || ""}`;
        }
        const match = pathname.match(/^\/node\/(.+)$/);
        if (match) return decodeURIComponent(match[1]);
        const matchingNode = allNodes.find((node) => node.url && normalizePath(node.url) === normalizePath(pathname));
        if (matchingNode) return matchingNode.id;

        const parts = pathname.replace(/^\//, "").split("/");
        if (parts.length >= 2) {
            try {
                const candidateId = decodeURIComponent(parts.at(-1));
                if (allNodes.some((node) => node.id === candidateId)) return candidateId;
            } catch {
                const candidateId = parts.at(-1);
                if (allNodes.some((node) => node.id === candidateId)) return candidateId;
            }
        }

        const params = new URLSearchParams(window.location.search);
        return params.get("node") || params.get("ref");
    }

    function getFitPadding() {
        return isMobileLayout() ? 30 : 72;
    }

    function isMobileLayout() {
        return window.matchMedia("(max-width: 900px)").matches;
    }

    function isExternalUrl(href) {
        try {
            const url = new URL(href, window.location.origin);
            return url.origin !== window.location.origin;
        } catch {
            return false;
        }
    }

    function normalizePath(path) {
        try {
            return new URL(path, window.location.origin).pathname.replace(/\/$/, "");
        } catch {
            return String(path || "").replace(/\/$/, "");
        }
    }

    function nodeHref(nodeOrId, state = {}) {
        const id = typeof nodeOrId === "string" ? nodeOrId : nodeOrId?.id;
        if (!id) return "/";

        const lookedUpNode = state.allNodes?.find((candidate) => candidate.id === id || candidate.protocol_id === id || candidate.protocolId === id);
        const node = typeof nodeOrId === "string"
            ? lookedUpNode
            : (nodeOrId?.url || nodeOrId?.type ? nodeOrId : (lookedUpNode || nodeOrId));

        if (node?.url) return node.url;
        const typeSegment = slugSegment(node?.type || "node");
        return `/${typeSegment}/${encodeURIComponent(id)}/`;
    }

    function normalizeSiteAssetUrl(value) {
        const raw = String(value || "").trim();
        if (!raw) return "";
        if (/^(https?:|data:|blob:|file:)/i.test(raw)) return raw;
        if (raw.startsWith("/")) return raw;
        try {
            return new URL(raw.replace(/^\.\/+/, ""), siteRootHref()).pathname;
        } catch {
            return `/${raw.replace(/^\/+/, "")}`;
        }
    }

    function siteRootHref() {
        const viewerLink = document.querySelector('link[rel="xananode-viewer"]')?.href;
        if (viewerLink) return new URL(".", viewerLink).href;
        return new URL("/", window.location.origin).href;
    }

    function slugSegment(value) {
        return String(value || "node")
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9._-]+/g, "-")
            .replace(/^-+|-+$/g, "") || "node";
    }

    function stripHtml(value) {
        const div = document.createElement("div");
        div.innerHTML = String(value || "");
        return div.textContent || div.innerText || "";
    }

    function edgeId(edge, index) {
        return `edge-${index}-${edge.source}-${edge.target}-${edge.type || "related"}-${edge.weight || 1}`;
    }

    function normalizeRelationshipType(type) {
        const rawType = String(type || "").trim();
        const canonicalType = RELATIONSHIP_TYPE_ALIASES[rawType] || rawType;

        return canonicalType || "related_to";
    }

    function normalizeRelationshipEdge(edge) {
        const normalizedType = normalizeRelationshipType(edge?.type);
        const normalizedEdge = { ...edge, type: normalizedType };

        return normalizedEdge;
    }

    function debounce(fn, delay) {
        let timer = null;

        return function (...args) {
            window.clearTimeout(timer);
            timer = window.setTimeout(() => fn.apply(this, args), delay);
        };
    }

    function saveSetting(key, value) {
        try {
            localStorage.setItem(key, JSON.stringify(value));
        } catch {
            // Ignore storage failures.
        }
    }

    function loadSetting(key, fallback) {
        try {
            const raw = localStorage.getItem(key);
            return raw ? JSON.parse(raw) : fallback;
        } catch {
            return fallback;
        }
    }

    function markInterfaceTourCompleted() {
        saveSetting(STORAGE_KEYS.interfaceTourCompleted, true);
        setCookie(COOKIE_KEYS.interfaceTourCompleted, "1", 365);
    }

    function hasCompletedInterfaceTour() {
        return getCookie(COOKIE_KEYS.interfaceTourCompleted) === "1"
            || loadSetting(STORAGE_KEYS.interfaceTourCompleted, false) === true;
    }

    function setCookie(name, value, days) {
        try {
            const maxAge = Math.max(1, Number(days) || 365) * 24 * 60 * 60;
            document.cookie = `${encodeURIComponent(name)}=${encodeURIComponent(value)}; Max-Age=${maxAge}; Path=/; SameSite=Lax`;
        } catch {
            // Ignore cookie failures.
        }
    }

    function getCookie(name) {
        try {
            const encodedName = `${encodeURIComponent(name)}=`;
            const parts = document.cookie ? document.cookie.split(";") : [];
            for (const part of parts) {
                const value = part.trim();
                if (value.startsWith(encodedName)) {
                    return decodeURIComponent(value.slice(encodedName.length));
                }
            }
        } catch {
            // Ignore cookie failures.
        }
        return "";
    }

    function loadDisplaySettings() {
        // Replace the earlier preview defaults that hid deeper routes and labels.
        if (loadSetting("xananode.graphReadabilityVersion", 0) < 1) {
            if (loadSetting(STORAGE_KEYS.edgeScope, "focus") === "focus") saveSetting(STORAGE_KEYS.edgeScope, "paths");
            if (loadSetting(STORAGE_KEYS.edgeLabels, "none") === "none") saveSetting(STORAGE_KEYS.edgeLabels, "nearby");
            saveSetting("xananode.graphReadabilityVersion", 1);
        }
        const tourMode = loadSetting(STORAGE_KEYS.tourMode, DISPLAY_DEFAULTS.tourMode);
        return {
            viewerMode: loadSetting(STORAGE_KEYS.viewerMode, DISPLAY_DEFAULTS.viewerMode),
            edgeScope: loadSetting(STORAGE_KEYS.edgeScope, DISPLAY_DEFAULTS.edgeScope),
            edgeLabels: loadSetting(STORAGE_KEYS.edgeLabels, DISPLAY_DEFAULTS.edgeLabels),
            colorTheme: loadSetting(STORAGE_KEYS.colorTheme, DISPLAY_DEFAULTS.colorTheme),
            uiDensity: loadSetting(STORAGE_KEYS.uiDensity, DISPLAY_DEFAULTS.uiDensity),
            readerFontScale: clampNumber(loadSetting(STORAGE_KEYS.readerFontScale, DISPLAY_DEFAULTS.readerFontScale), 85, 150, DISPLAY_DEFAULTS.readerFontScale),
            graphAtmosphere: loadSetting(STORAGE_KEYS.graphAtmosphere, DISPLAY_DEFAULTS.graphAtmosphere),
            tourMode,
            ttsNarrator: tourMode === "narration" ? loadSetting(STORAGE_KEYS.ttsNarrator, DISPLAY_DEFAULTS.ttsNarrator) : false,
            ttsVoice: loadSetting(STORAGE_KEYS.ttsVoice, DISPLAY_DEFAULTS.ttsVoice),
            ttsRate: clampNumber(loadSetting(STORAGE_KEYS.ttsRate, DISPLAY_DEFAULTS.ttsRate), 0.65, 1.35, DISPLAY_DEFAULTS.ttsRate),
            ttsPitch: clampNumber(loadSetting(STORAGE_KEYS.ttsPitch, DISPLAY_DEFAULTS.ttsPitch), 0.75, 1.35, DISPLAY_DEFAULTS.ttsPitch),
            ttsDetail: loadSetting(STORAGE_KEYS.ttsDetail, DISPLAY_DEFAULTS.ttsDetail)
        };
    }

    function clampNumber(value, min, max, fallback) {
        const number = Number(value);
        if (!Number.isFinite(number)) return fallback;
        return Math.min(max, Math.max(min, number));
    }

    function applyDisplaySettings(settings) {
        const resolved = { ...DISPLAY_DEFAULTS, ...(settings || {}) };
        document.documentElement.dataset.xanaTheme = resolved.colorTheme;
        document.documentElement.dataset.xanaDensity = resolved.uiDensity;
        document.documentElement.dataset.xanaAtmosphere = resolved.graphAtmosphere;
        graphEl.dataset.tourMode = resolved.tourMode;
        document.documentElement.style.setProperty("--xana-reader-scale", `${clampNumber(resolved.readerFontScale, 85, 150, 100) / 100}`);
    }

    function updateDisplaySettingButtons(state) {
        const settings = { ...DISPLAY_DEFAULTS, ...(state.displaySettings || {}) };
        graphEl.querySelectorAll("[data-display-setting]").forEach((button) => {
            const key = button.getAttribute("data-display-setting");
            const value = button.getAttribute("data-value");
            const active = settings[key] === value;
            button.classList.toggle("active", active);
            button.setAttribute("aria-pressed", active ? "true" : "false");
        });
    }

    function clearSearchUi(state) {
        const input = graphEl.querySelector("#xana-search-input");
        const clearButton = graphEl.querySelector("[data-search-clear]");
        const searchWrap = graphEl.querySelector(".xana-search-wrap");

        state.searchQuery = "";
        state.searchResults = [];
        saveSetting(STORAGE_KEYS.searchQuery, "");
        if (input) input.value = "";
        if (clearButton) clearButton.hidden = true;
        if (searchWrap) searchWrap.classList.remove("has-value");
        renderSearchResults(state);
    }

    function closeTransientUi(state, options = {}) {
        const settingsOverlay = graphEl.querySelector(".xana-settings");
        const settingsToggle = graphEl.querySelector("[data-settings-toggle]");
        const filterPanel = graphEl.querySelector(".xana-filter-popover");
        const filterToggle = graphEl.querySelector("[data-filter-toggle]");
        const toolsPanel = graphEl.querySelector(".xana-tools-popover");
        const toolsToggle = graphEl.querySelector("[data-tools-toggle]");
        const pathToggle = graphEl.querySelector("[data-path-open]");
        const pathStage = graphEl.querySelector("#xana-path-stage");
        const stage = graphEl.querySelector("#xana-stage");

        if (options.clearSearch) clearSearchUi(state);
        if (settingsOverlay) settingsOverlay.hidden = true;
        if (settingsToggle) settingsToggle.classList.remove("active");
        if (filterPanel) filterPanel.hidden = true;
        if (filterToggle) filterToggle.classList.remove("active");
        if (toolsPanel) toolsPanel.hidden = true;
        if (toolsToggle) toolsToggle.classList.remove("active");
        pathToggle?.classList.remove("active");
        pathToggle?.setAttribute("aria-expanded", "false");

        if (state.pathExplorer) {
            state.pathExplorer.active = false;
            state.pathExplorer.results = [];
            state.pathExplorer.summary = "";
        }

        if (pathStage) {
            pathStage.hidden = true;
            pathStage.innerHTML = "";
        }
        if (stage && !state.auditMode) stage.hidden = state.displaySettings.viewerMode === "tree";
    }

    function startSearchVerbRotation() {
        const input = graphEl.querySelector("#xana-search-input");
        const promptText = graphEl.querySelector("[data-search-prompt-text]");
        if (!input || !promptText || input.dataset.verbRotation === "1") return;

        input.dataset.verbRotation = "1";
        let promptIndex = 0;
        let charIndex = SEARCH_PROMPTS[0].length;
        let direction = -1;
        let pauseUntil = performance.now() + 1500;
        window.setInterval(() => {
            if (document.activeElement === input || input.value.trim()) return;

            const now = performance.now();
            if (now < pauseUntil) return;

            const prompt = SEARCH_PROMPTS[promptIndex];
            charIndex += direction;
            const visiblePrompt = prompt.slice(0, Math.max(0, charIndex));
            promptText.textContent = visiblePrompt;
            input.setAttribute("aria-label", visiblePrompt || SEARCH_PROMPTS[promptIndex]);

            if (charIndex <= 0) {
                direction = 1;
                promptIndex = (promptIndex + 1) % SEARCH_PROMPTS.length;
                pauseUntil = now + 260;
            } else if (charIndex >= SEARCH_PROMPTS[promptIndex].length) {
                direction = -1;
                pauseUntil = now + 1600;
            }
        }, 48);
    }

    function escapeHtml(value) {
        return String(value ?? "")
            .replaceAll("&", "&amp;")
            .replaceAll("<", "&lt;")
            .replaceAll(">", "&gt;")
            .replaceAll('"', "&quot;")
            .replaceAll("'", "&#039;");
    }

    function buildTypeColorMap(nodeTypesData) {
        const map = new Map();

        if (nodeTypesData?.node_types) {
            nodeTypesData.node_types.forEach((entry) => {
                if (entry?.type && entry?.color) {
                    map.set(entry.type, entry.color);
                }
            });
        }

        return map;
    }

    function buildRelationshipStyleMap(relationshipTypesData) {
        const map = new Map();

        if (relationshipTypesData?.relationship_types) {
            relationshipTypesData.relationship_types.forEach((entry) => {
                if (entry?.type) {
                    map.set(entry.type, {
                        color: entry.color || "#55d6be",
                        inverse_color: entry.inverse_color || entry.color || "#9ae6db",
                        line_style: entry.line_style || "solid",
                        inverse_line_style: entry.inverse_line_style || entry.line_style || "dashed"
                    });
                }
                if (entry?.inverse) {
                    map.set(entry.inverse, {
                        color: entry.inverse_color || entry.color || "#9ae6db",
                        inverse_color: entry.color || entry.inverse_color || "#55d6be",
                        line_style: entry.inverse_line_style || entry.line_style || "dashed",
                        inverse_line_style: entry.line_style || entry.inverse_line_style || "solid"
                    });
                }
            });
        }

        return map;
    }

    function relationshipTypeStyle(state, type) {
        return state?.relationshipTypeStyles?.get(type) || {
            color: "#55d6be",
            inverse_color: "#9ae6db",
            line_style: "solid",
            inverse_line_style: "dashed"
        };
    }

    function mapRelationshipLineStyle(style) {
        const clean = String(style || "solid").toLowerCase();
        if (clean === "dashed" || clean === "dotted") return clean;
        return "solid";
    }

    function getTypeColor(type, nodeTypeColors) {
        const key = (type || "").toLowerCase();
        if (document.documentElement.dataset.xanaTheme === "accessible") {
            return ACCESSIBLE_TYPE_PALETTE[key] || ACCESSIBLE_TYPE_PALETTE.concept;
        }
        return nodeTypeColors.get(key) || TYPE_PALETTE[key] || TYPE_PALETTE.concept;
    }

    function nodeRoleTypes(node, nodeTypeColors) {
        const values = [node?.type, ...(Array.isArray(node?.facets) ? node.facets : [])]
            .filter(Boolean)
            .map((value) => String(value).toLowerCase());
        const known = values.filter((value) => nodeTypeColors.has(value) || TYPE_PALETTE[value] || ACCESSIBLE_TYPE_PALETTE[value]);
        return [...new Set(known)].slice(0, 6);
    }

    function nodeVisualData(node, nodeTypeColors) {
        const roles = nodeRoleTypes(node, nodeTypeColors);
        const primary = getTypeColor(node?.type, nodeTypeColors);
        const mixed = roles.length > 1;
        const base = {
            primaryColor: primary.bg || "#55d6be",
            labelColor: primary.fg || "#f8fafc",
            textOutlineColor: primary.outline || primary.bg || "#05070a",
            roleSummary: roles.map(humanLabel).join(", "),
            hasMixedRoles: mixed,
            pie1Color: primary.bg || "#55d6be",
            pie1Size: 100,
            pie2Color: primary.bg || "#55d6be",
            pie2Size: 0,
            pie3Color: primary.bg || "#55d6be",
            pie3Size: 0,
            pie4Color: primary.bg || "#55d6be",
            pie4Size: 0,
            pie5Color: primary.bg || "#55d6be",
            pie5Size: 0,
            pie6Color: primary.bg || "#55d6be",
            pie6Size: 0
        };

        if (!mixed) return base;

        const size = Math.floor(100 / roles.length);
        const remainder = 100 - (size * roles.length);
        roles.forEach((role, index) => {
            const colors = getTypeColor(role, nodeTypeColors);
            const slot = index + 1;
            base[`pie${slot}Color`] = colors.bg || base.primaryColor;
            base[`pie${slot}Size`] = size + (index === 0 ? remainder : 0);
        });
        return base;
    }

    function nodeTypeStyle(type, nodeTypeColors, overrides = {}) {
        const colors = getTypeColor(type, nodeTypeColors);

        return {
            "background-color": colors.bg,
            color: colors.fg || "#f8fafc",
            "text-outline-color": colors.outline || colors.bg,
            ...overrides
        };
    }

    function getCyStyle(nodeTypeColors, relationshipTypeStyles = new Map()) {
        return [
            {
                selector: "node",
                style: {
                    label: "data(title)",
                    "text-wrap": "wrap",
                    "text-max-width": 88,
                    "text-valign": "center",
                    "text-halign": "center",
                    color: "#f8fafc",
                    "font-family": "IBM Plex Sans, Segoe UI, sans-serif",
                    "font-size": 14,
                    "font-weight": 800,
                    "text-outline-width": 4,
                    "text-outline-color": "#05070a",
                    "text-background-color": "#05070a",
                    "text-background-opacity": 0.72,
                    "text-background-padding": 4,
                    "text-background-shape": "roundrectangle",
                    "background-color": "data(primaryColor)",
                    "border-width": 3,
                    "border-color": "data(textOutlineColor)",
                    width: 92,
                    height: 92
                }
            },
            {
                selector: ".multi-role",
                style: {
                    "pie-size": "92%",
                    "pie-1-background-color": "data(pie1Color)",
                    "pie-1-background-size": "data(pie1Size)",
                    "pie-2-background-color": "data(pie2Color)",
                    "pie-2-background-size": "data(pie2Size)",
                    "pie-3-background-color": "data(pie3Color)",
                    "pie-3-background-size": "data(pie3Size)",
                    "pie-4-background-color": "data(pie4Color)",
                    "pie-4-background-size": "data(pie4Size)",
                    "pie-5-background-color": "data(pie5Color)",
                    "pie-5-background-size": "data(pie5Size)",
                    "pie-6-background-color": "data(pie6Color)",
                    "pie-6-background-size": "data(pie6Size)",
                    "border-width": 5
                }
            },
            {
                selector: ".has-image",
                style: {
                    shape: "round-rectangle",
                    "background-color": "#111827",
                    "background-image": "data(image)",
                    "background-fit": "contain",
                    "background-clip": "node",
                    "background-repeat": "no-repeat",
                    "background-position-x": "50%",
                    "background-position-y": "50%",
                    "background-opacity": 1,
                    "border-color": "#55d6be",
                    "border-width": 4,
                    "text-valign": "bottom",
                    "text-margin-y": 8,
                    "text-background-shape": "roundrectangle"
                }
            },
            {
                selector: ".has-image.image-contain",
                style: {
                    "background-fit": "contain",
                    "background-position-x": "50%",
                    "background-position-y": "50%"
                }
            },
            {
                selector: ".focused-node",
                style: {
                    width: 160,
                    height: 160,
                    "font-size": 19,
                    "text-max-width": 170,
                    "text-outline-width": 5,
                    "text-background-opacity": 0.82,
                    "text-background-padding": 5,
                    "border-width": 8,
                    "border-color": "#ffffff",
                    "z-index": 999
                }
            },
            {
                selector: ".distance-1",
                style: {
                    width: 118,
                    height: 118,
                    "font-size": 15,
                    "text-max-width": 128,
                    "text-outline-width": 4,
                    "text-background-opacity": 0.76,
                    opacity: 0.95,
                    "z-index": 500
                }
            },
            {
                selector: ".distance-2",
                style: {
                    width: 78,
                    height: 78,
                    "font-size": 12,
                    "text-max-width": 96,
                    "text-outline-width": 3,
                    "text-background-opacity": 0.58,
                    opacity: 0.62,
                    "z-index": 100
                }
            },
            {
                selector: ".distance-3",
                style: {
                    width: 52,
                    height: 52,
                    "font-size": 10,
                    "text-max-width": 80,
                    "text-outline-width": 3,
                    "text-background-opacity": 0.42,
                    opacity: 0.32,
                    "z-index": 10
                }
            },
            {
                selector: ".distance-4",
                style: {
                    width: 38,
                    height: 38,
                    "font-size": 9,
                    "text-max-width": 70,
                    "text-outline-width": 2,
                    "text-background-opacity": 0.28,
                    opacity: 0.18,
                    "z-index": 1
                }
            },
            {
                selector: ".search-match",
                style: {
                    "border-color": "#ffd166",
                    "border-width": 7
                }
            },
            {
                selector: ".essay",
                style: nodeTypeStyle("essay", nodeTypeColors)
            },
            {
                selector: ".concept",
                style: nodeTypeStyle("concept", nodeTypeColors)
            },
            {
                selector: ".source",
                style: nodeTypeStyle("source", nodeTypeColors, {
                    shape: "ellipse",
                    width: 78,
                    height: 78,
                    "text-valign": "bottom",
                    "text-margin-y": 9,
                    "text-max-width": 132,
                    "text-background-color": "#05070a",
                    "text-background-opacity": 0.84,
                    "text-background-padding": 3,
                    "text-background-shape": "roundrectangle"
                })
            },
            {
                selector: ".person",
                style: nodeTypeStyle("person", nodeTypeColors)
            },
            {
                selector: ".observation",
                style: nodeTypeStyle("observation", nodeTypeColors)
            },
            {
                selector: ".trail",
                style: nodeTypeStyle("trail", nodeTypeColors)
            },
            {
                selector: ".project",
                style: nodeTypeStyle("project", nodeTypeColors)
            },
            {
                selector: ".artifact",
                style: nodeTypeStyle("artifact", nodeTypeColors)
            },
            {
                selector: ".organization",
                style: nodeTypeStyle("organization", nodeTypeColors, {
                    shape: "round-rectangle",
                    width: 130,
                    height: 72,
                    "text-max-width": 190
                })
            },
            {
                selector: ".media",
                style: nodeTypeStyle("media", nodeTypeColors, {
                    "border-color": "#55d6be"
                })
            },
            {
                selector: ".media.has-image",
                style: {
                    "background-color": "#111827",
                    "border-color": "#55d6be"
                }
            },
            {
                selector: ".focused-node.has-image",
                style: {
                    width: 118,
                    height: 118,
                    opacity: 1
                }
            },
            {
                selector: ".distance-1.has-image",
                style: {
                    width: 118,
                    height: 118,
                    opacity: 1
                }
            },
            {
                selector: ".distance-2.has-image",
                style: {
                    width: 118,
                    height: 118,
                    opacity: 0.92
                }
            },
            {
                selector: ".distance-3.has-image",
                style: {
                    width: 118,
                    height: 118,
                    opacity: 0.82
                }
            },
            {
                selector: ".distance-4.has-image",
                style: {
                    width: 84,
                    height: 84,
                    opacity: 0.46
                }
            },
            {
                selector: "edge",
                style: {
                    width: "mapData(weight, 1, 5, 1, 5)",
                    "line-color": "data(color)",
                    "target-arrow-color": "data(color)",
                    "line-style": "data(lineStyle)",
                    "target-arrow-shape": "triangle",
                    "curve-style": "bezier",
                    label: "data(label)",
                    "font-family": "IBM Plex Sans, Segoe UI, sans-serif",
                    "font-size": 11,
                    "font-weight": 600,
                    color: "#e2e8f0",
                    "text-outline-width": 3,
                    "text-outline-color": "#05070a",
                    opacity: 0.62
                }
            },
            {
                selector: ".focus-edge",
                style: {
                    width: "mapData(weight, 1, 5, 3, 7)",
                    opacity: 0.95,
                    "line-color": "data(color)",
                    "target-arrow-color": "data(color)",
                    "line-style": "data(lineStyle)",
                    "font-size": 13,
                    "font-weight": 700,
                    color: "#f0fdfa",
                    "text-outline-width": 3,
                    "text-outline-color": "#05070a"
                }
            },
            {
                selector: ".mist-edge",
                style: {
                    opacity: 0.08,
                    label: ""
                }
            },
            {
                selector: ".travel-dim",
                style: {
                    opacity: 0.08
                }
            },
            {
                selector: ".travel-origin",
                style: {
                    opacity: 1,
                    "border-color": "#ffd166",
                    "border-width": 7,
                    "z-index": 900
                }
            },
            {
                selector: ".travel-destination",
                style: {
                    opacity: 1,
                    "border-color": "#ffffff",
                    "border-width": 9,
                    "z-index": 999
                }
            },
            {
                selector: ".travel-path",
                style: {
                    opacity: 1,
                    width: 7,
                    "line-color": "#ffd166",
                    "target-arrow-color": "#ffd166",
                    "z-index": 950
                }
            },
            {
                selector: ".pre-exit",
                style: {
                    opacity: 0.02
                }
            },
            {
                selector: ".claim",
                style: nodeTypeStyle("claim", nodeTypeColors, {
                    shape: "round-rectangle",
                    width: 155,
                    height: 68,
                    "text-max-width": 218
                })
            },
            // Compound overrides — claim dimensions per distance (placed after distance rules so they win)
            {
                selector: ".focused-node.claim",
                style: { width: 260, height: 110, "text-max-width": 300, "font-size": 16 }
            },
            {
                selector: ".distance-1.claim",
                style: { width: 175, height: 76 }
            },
            {
                selector: ".distance-2.claim",
                style: { width: 115, height: 50 }
            },
            {
                selector: ".distance-3.claim",
                style: { width: 75, height: 32 }
            },
            {
                selector: ".distance-4.claim",
                style: { width: 54, height: 26 }
            },
            // Source nodes stay compact; labels live outside the marker so
            // repositories and web sources do not read as banner ads.
            {
                selector: ".focused-node.source",
                style: { width: 112, height: 112, "text-max-width": 160, "font-size": 15, "text-margin-y": 10 }
            },
            {
                selector: ".distance-1.source",
                style: { width: 86, height: 86, "text-max-width": 130, "font-size": 13, "text-margin-y": 8 }
            },
            {
                selector: ".distance-2.source",
                style: { width: 64, height: 64, "text-max-width": 112, "font-size": 11, "text-margin-y": 7 }
            },
            {
                selector: ".distance-3.source",
                style: { width: 48, height: 48, "text-max-width": 96, "font-size": 10, "text-margin-y": 6 }
            },
            {
                selector: ".distance-4.source",
                style: { width: 36, height: 36, "text-max-width": 82, "font-size": 9, "text-margin-y": 5 }
            },
            // Organization nodes remain compact labels, but are larger than
            // simple sources because they often name institutions.
            {
                selector: ".focused-node.organization",
                style: { width: 220, height: 96, "text-max-width": 270, "font-size": 16 }
            },
            {
                selector: ".distance-1.organization",
                style: { width: 150, height: 82 }
            },
            {
                selector: ".distance-2.organization",
                style: { width: 98, height: 54 }
            },
            {
                selector: ".distance-3.organization",
                style: { width: 64, height: 34 }
            },
            {
                selector: ".distance-4.organization",
                style: { width: 52, height: 30 }
            },
            {
                selector: ".event",
                style: nodeTypeStyle("event", nodeTypeColors)
            },
            {
                selector: ".place",
                style: nodeTypeStyle("place", nodeTypeColors)
            },
            {
                selector: ".technology",
                style: nodeTypeStyle("technology", nodeTypeColors)
            },
            {
                selector: ".publication",
                style: nodeTypeStyle("publication", nodeTypeColors)
            },
            {
                selector: ".community",
                style: nodeTypeStyle("community", nodeTypeColors)
            },
            {
                selector: ".relationship",
                style: nodeTypeStyle("relationship", nodeTypeColors)
            },
            {
                selector: ".revision",
                style: nodeTypeStyle("revision", nodeTypeColors)
            },
            {
                selector: ".schema",
                style: {
                    "background-color": "#e2e8f0",
                    color: "#0a0f1a",
                    "text-outline-color": "#ffffff"
                }
            },
            {
                selector: ".schema-violation",
                style: {
                    "border-color": "#ff6b6b",
                    "border-width": 5,
                    "border-style": "dashed"
                }
            }
        ];
    }
})();
