# fn-browser reference

Material moved out of the README so it stays short. Start with the [README](../README.md) if you are new.

## Install from a release

Each tagged release has a macOS zip and a `SHA256SUMS` file, built by CI from the tagged source. Download both, check the zip, and follow the `SETUP.md` inside:

```bash
shasum -c SHA256SUMS --ignore-missing   # checks the zip you downloaded against the published checksum
```

Unzip it somewhere permanent, because the installer records absolute paths.

## Multiple Chrome profiles

By default Chrome starts the host on demand, which serves one profile at a time. To drive several profiles, load the extension in each and run the `fn-browserd` daemon, which on macOS can be installed as a login item with `apps/native-host/install-launchd.sh`. Every profile then stays connected, identified by its own id and labelled with its signed-in email.

`list_browsers` shows them. Each session drives one profile, chosen with `start`'s `browser` argument, or the most recently focused profile when you leave it out. `list_tabs` with `scope: "all"` spans every profile.

## How it fits together

| Path | What it is |
|---|---|
| `packages/browser` | CDP wrappers with the stealth guard, the MCP server factory, sessions and the consent policy |
| `apps/chrome-extension` | MV3 extension: a background service worker that owns `chrome.debugger`, and a React side panel |
| `apps/native-host` | Bun binaries Chrome spawns over native messaging, serving MCP over HTTP with Hono on `127.0.0.1:7722` |
| `scripts/release/bundle-browser.sh` | Builds the release zip: extension, host binaries, installer and `SETUP.md` |

The diagram in [hero.svg](hero.svg) shows the same flow: Claude Code calls the host, the host talks to the extension over native messaging, and the extension drives your tabs through `chrome.debugger`, asking in the side panel before a step flagged as destructive.

For development and releases, see [CONTRIBUTING.md](../CONTRIBUTING.md).
