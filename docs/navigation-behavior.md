# Graph navigation

Approved December 11, 2026.

When focus changes, retain the visual continuity of shared nodes. Move them from their previous positions to their new positions while fading departing nodes and introducing newly visible nodes from the selected location. Connections follow their endpoints. Do not replace this with a camera zoom followed by an abrupt redraw.

Transitions last 650 ms. Reduced-motion preferences skip animation. A new navigation or direct drag, pan, zoom, or fit gesture finishes the current transition first. Temporary departure elements must be removed afterward.

Run `npm run test:navigation` against a running preview. Set `XANANODE_TEST_URL` and optionally `XANANODE_TEST_PAGE` to choose the site and page. Set `XANANODE_PLAYWRIGHT_MODULE` if Playwright is installed outside this package, and `XANANODE_BROWSER_CHANNEL` to choose the browser. The selected page should have connected nodes.
