# @fn-browser/browser

Browser automation primitives and MCP server for Chrome via `chrome.debugger`.

Architecture: a MV3 Chrome extension owns the CDP session (through `chrome.debugger`). A Bun native-messaging host exposes browser primitives as MCP tools over HTTP on `localhost:7722`. It runs in the user's normal Chrome profile(s) — no launch flags, no dedicated profile.

## Subpath exports

| Subpath | Purpose |
|---|---|
| `@fn-browser/browser` | Re-exports of commonly-used types |
| `@fn-browser/browser/cdp` | `BrowserController`, typed `chrome.debugger` wrappers, shared types |
| `@fn-browser/browser/mcp` | `createBrowserMcpServer()` factory + `McpToolPlugin` extension point |

The MCP server accepts extra tools via `createBrowserMcpServer({ plugins })`.

## Apps

- `apps/chrome-extension/` — MV3 extension that owns CDP and side panel UI
- `apps/native-host/` — Bun process Chrome spawns via native messaging; hosts the MCP HTTP server

## Stealth hygiene

This library **never** calls the CDP domains that leak side channels detectable by tier-1 bot vendors:

- `Runtime.enable`
- `Console.enable`
- `Page.evaluateOnNewDocument`
- `Debugger.enable`

The primitives used (`DOM.setFileInputFiles`, `Input.dispatchMouseEvent`, `Input.dispatchKeyEvent`, `Page.captureScreenshot`, `Accessibility.getFullAXTree`, etc.) do not require any of the above. A CI grep guards against regressions.
