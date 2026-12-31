# @fn-browser/native-host

The Bun half of fn-browser. Chrome starts this host when the extension calls `chrome.runtime.connectNative("com.fn.browser")`. The host serves the MCP tools over HTTP on `127.0.0.1:7722` and passes each call to the extension, which owns CDP.

The host runs until the extension disconnects (you close Chrome or turn the extension off), then exits. Chrome starts it again on the next connect.

For install and first use, start with the [root README](../../README.md).

## Build

```bash
bun run build        # from this folder; writes bin/host and bin/fn-browserd
bun run dev          # run the host with watch
bun run dev:daemon   # run the fn-browserd daemon with watch
```

`bin/host` is the binary Chrome's native-messaging manifest points at. `bin/fn-browserd` is the optional daemon for driving several Chrome profiles at once; see [Multiple Chrome profiles](../../docs/reference.md#multiple-chrome-profiles).

## Install the native-messaging manifest

```bash
bash install/install.sh   # or: bun run install-host
```

The installer runs on macOS and Linux. It writes `com.fn.browser.json` into the `NativeMessagingHosts` folder of every Chromium-family browser it finds: Chrome, Chromium, Brave and Edge, plus Arc on macOS. It also creates `~/.fn-browser/env` with an MCP bearer token on first run, sets it to chmod 600, and prints the `claude mcp add` command with the token filled in.

The extension ID is pinned in the extension's manifest, so you do not need to pass one. Pass an ID only for a modified build that Chrome gives a different ID: `bash install/install.sh <extension_id>`.

## Smoke test

1. Build all three workspaces from the repo root with `bun run build`.
2. Load `apps/chrome-extension/dist` unpacked in `chrome://extensions` with **Developer mode** on.
3. Run the installer above, then the `claude mcp add` command it printed. The MCP endpoint requires the bearer token (`FN_BROWSER_AUTH_SCOPE=mcp`), so a registration without it gets 401.
4. Restart Chrome and open the fn-browser side panel from the toolbar. It should show the host as connected.
5. Check the host from a terminal:

   ```bash
   curl -s http://127.0.0.1:7722/health   # {"ok":true,"extension_connected":true,...}
   ```

6. Open `apps/native-host/fixtures/upload-test.html` in a tab yourself, since `navigate` and `create_tab` accept only http, https and about URLs. Ask Claude to adopt that tab (the side panel asks you first), then call `upload_file` with its `tabId`, `selector: "input[type=file]"` and a local file path. The page shows the uploaded file name.

## Protocol

The host speaks Chrome's native-messaging protocol on stdin and stdout:

- a 4-byte little-endian length prefix
- a UTF-8 JSON payload
- at most 1 MB per message from the host to Chrome, so long payloads are split at the application layer

On top of that runs a typed request and response protocol, [src/protocol.ts](src/protocol.ts), mirrored in the extension at `apps/chrome-extension/src/shared/protocol.ts`.

## Ports

- `127.0.0.1:7722`: the MCP HTTP server (Claude to host)
- stdio: native messaging (Chrome to host)

The host that Chrome starts always binds to `127.0.0.1`. `fn-browserd` defaults to `127.0.0.1:7722` too, takes `FN_BROWSER_BIND` and `FN_BROWSER_PORT` to change that, and refuses a non-loopback bind unless `FN_BROWSER_EXTENSION_TOKEN` is set.
