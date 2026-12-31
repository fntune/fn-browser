# fn-browser reference

Material moved out of the README so it stays short. Start with the [README](../README.md) if you are new.

## MCP tools

The host serves these at `http://127.0.0.1:7722/mcp/browser`. Each tool's full description and arguments are in [packages/browser/src/mcp/tool-catalog.ts](../packages/browser/src/mcp/tool-catalog.ts), and `list_browsers` is added by the host in [apps/native-host/src/plugins.ts](../apps/native-host/src/plugins.ts).

| Group | Tools |
|---|---|
| Sessions and tabs | `start`, `end`, `info`, `list_sessions`, `list_tabs`, `create_tab`, `adopt_tab`, `list_browsers` |
| Reading pages | `navigate`, `read_page`, `get_page_text`, `screenshot`, `find`, `observe`, `read_console`, `read_network` |
| Acting on pages | `click`, `fill_form`, `press_key`, `type_text`, `upload_file`, `evaluate_js` |
| Sign-in | `google_signin` |
| Consent | `require_consent` |

- `click`, `fill_form`, `press_key`, `type_text` and `evaluate_js` take a `destructive` argument. When it is `true`, the call waits for your answer in the side panel.
- `adopt_tab` on one of your own tabs, and `list_tabs` with `scope: "all"`, also ask first.
- `google_signin` finishes a Google sign-in with the profile's own account. It picks that account on the chooser and presses Continue, and stops at a password, a verification step or any page asking for more than sign-in.
- `require_consent` lets a workflow ask you before a step of its own choosing.
- `screenshot` saves a PNG under `~/.fn-browser/screenshots/<date>/` and returns its path.

## Install from a release

Each tagged release has a macOS zip and a `SHA256SUMS` file, built by CI from the tagged source. Download both, check the zip, and follow the `SETUP.md` inside:

```bash
shasum -c SHA256SUMS --ignore-missing   # checks the zip you downloaded against the published checksum
```

Unzip it somewhere permanent, because the installer records absolute paths.

## Multiple Chrome profiles

By default Chrome starts the host on demand, which serves one profile at a time. To drive several profiles, load the extension in each and run the `fn-browserd` daemon, which on macOS can be installed as a login item with `apps/native-host/install-launchd.sh`. Every profile then stays connected, identified by its own id and labelled with its signed-in email.

`list_browsers` shows them. Each session drives one profile, chosen with `start`'s `browser` argument, or the most recently focused profile when you leave it out. `list_tabs` with `scope: "all"` spans every profile.

The daemon listens on `127.0.0.1` unless you set `FN_BROWSER_BIND`. It refuses a non-loopback address unless `FN_BROWSER_EXTENSION_TOKEN` is also set, so the extension's WebSocket is never exposed without a token.

## Where things are written

| Path | What |
|---|---|
| `~/.fn-browser/env` | The MCP bearer token and auth scope, chmod 600 |
| `~/.fn-browser/runs/` | Run logs |
| `~/.fn-browser/screenshots/` | Screenshots, by date |
| `~/.fn-browser/host-crashes.log` | Host crash log |

## How it fits together

| Path | What it is |
|---|---|
| `packages/browser` | CDP wrappers with the stealth guard, the MCP server factory, sessions and the consent policy |
| `apps/chrome-extension` | MV3 extension: a background service worker that owns `chrome.debugger`, and a React side panel |
| `apps/native-host` | Bun binaries Chrome spawns over native messaging, serving MCP over HTTP with Hono on `127.0.0.1:7722` |
| `scripts/release/bundle-browser.sh` | Builds the release zip: extension, host binaries, installer and `SETUP.md` |

The diagram in [hero.svg](hero.svg) shows the same flow: Claude Code calls the host, the host talks to the extension over native messaging, and the extension drives your tabs through `chrome.debugger`, asking in the side panel before a step flagged as destructive.

For development and releases, see [CONTRIBUTING.md](../CONTRIBUTING.md).
