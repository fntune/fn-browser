# @fn-browser/browser

Browser automation primitives and MCP server for Chrome via `chrome.debugger`.

This is the shared library behind fn-browser. An MV3 Chrome extension owns the CDP session through `chrome.debugger`, and a Bun native-messaging host serves the browser primitives as MCP tools over HTTP on `127.0.0.1:7722`. It runs in your normal Chrome profiles, with no launch flags and no dedicated profile. For install and first use, start with the [root README](../../README.md).

## Subpath exports

| Subpath | Purpose |
|---|---|
| `@fn-browser/browser` | Re-exports of commonly-used types |
| `@fn-browser/browser/cdp` | `BrowserController`, typed `chrome.debugger` wrappers, shared types |
| `@fn-browser/browser/mcp` | `createBrowserMcpServer()` factory + `McpToolPlugin` extension point |

The MCP server accepts extra tools via `createBrowserMcpServer({ plugins })`.

## Apps

- [`apps/chrome-extension/`](../../apps/chrome-extension): the MV3 extension that owns CDP and the side panel
- [`apps/native-host/`](../../apps/native-host): the Bun process Chrome starts over native messaging, which hosts the MCP HTTP server

## Stealth hygiene

`send()` in [src/cdp/send.ts](src/cdp/send.ts) **refuses** the CDP calls that leave side channels bot detectors look for:

- `Runtime.enable`
- `Console.enable`
- `Page.evaluateOnNewDocument`
- `Debugger.enable`

The primitives used (`DOM.setFileInputFiles`, `Input.dispatchMouseEvent`, `Input.dispatchKeyEvent`, `Page.captureScreenshot`, `Accessibility.getFullAXTree`, etc.) do not need any of them. [src/__tests__/send.stealth.test.ts](src/__tests__/send.stealth.test.ts) checks the refusal in CI.
