# @fn-browser/chrome-extension

The MV3 extension half of fn-browser. It owns `chrome.debugger`, drives the tabs in each session's tab group, and shows the side panel where you answer consent prompts. It talks to the native host (`apps/native-host`) over native messaging, and the host serves the MCP tools on `http://127.0.0.1:7722/mcp/browser`.

For install and first use, start with the [root README](../../README.md).

## Build

```bash
bun run build   # from this folder; writes dist/
bun run dev     # rebuild on change, then reload the extension in chrome://extensions
bun run test    # extension tests (not part of the root bun run ci)
```

`dist/` holds `manifest.json`, `sidepanel.html`, `globals.css`, `background/index.js` (service worker), `sidepanel/index.js` (side panel) and `content/stop-overlay.js` (the overlay shown on a tab under automation).

## Load into Chrome

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and pick `apps/chrome-extension/dist`.

The manifest pins a public `key`, so Chrome gives the extension the same ID, `kddgkpcbmpmafljodkcmdjccocmkbdon`, on every machine and from any folder. The native host installer allows that ID by default. If you remove the `key` or load a modified build with a different ID, pass the new ID to `apps/native-host/install/install.sh`.

## Permissions and why

| Permission | Why |
|---|---|
| `debugger` | CDP through `chrome.debugger.attach` and `sendCommand`: clicks and keys, file inputs, the accessibility tree, screenshots |
| `sidePanel` | The side panel for run state and consent prompts |
| `nativeMessaging` | The connection to the `com.fn.browser` native host |
| `storage` | Consent preferences, sites you chose to always allow, and this profile's random id |
| `activeTab`, `tabs` | Tab context for routing CDP commands by tab id |
| `tabGroups` | One tab group per session, so sessions stay apart |
| `scripting` | Injecting the stop overlay into a tab under automation |
| `identity`, `identity.email` | Reading this profile's signed-in email with `chrome.identity.getProfileUserInfo`, to label the profile in `list_browsers` and to let `google_signin` pick that account |
| `host_permissions: <all_urls>` | `chrome.debugger` needs broad scope to drive any tab you point it at |

The identity permissions read the profile's email address only. The extension requests no OAuth tokens, declares no `oauth2` client and never calls `chrome.identity.getAuthToken`. A profile with no signed-in account is labelled by its random id instead. It does not use `webRequest` or `proxy`.

## Stealth hygiene

- The stop overlay mounts in a **closed shadow root** with a randomized host id, so page scripts cannot read it.
- `web_accessible_resources` uses `use_dynamic_url: true`, so the overlay's URL changes per session and probing `chrome-extension://<id>/...` finds nothing stable.
- The overlay is removed when fn-browser detaches from the tab.
- The CDP wrapper in `@fn-browser/browser` refuses the domain-enable calls that bot detectors look for. See [packages/browser/README.md](../../packages/browser/README.md#stealth-hygiene) for the list.
