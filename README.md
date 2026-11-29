# fn-browser

**Let Claude use your real Chrome, with your sign-ins, and ask you before it does anything risky.**

fn-browser is a browser automation MCP server for Claude. A small Chrome extension drives your tabs through `chrome.debugger`, and a local Bun host exposes those controls as MCP tools on `127.0.0.1:7722`. Claude works in the browser you already use, in its own tab group, and destructive steps wait for your approval in the side panel.

<!-- Screenshot: the side panel showing a consent prompt next to a Claude-driven tab group. -->

## Why fn-browser

Most browser agents run a fresh, empty browser. That is safe, but it means no sign-ins, no extensions and constant bot checks. Pointing an agent at your everyday browser solves that, but only if you stay in control.

fn-browser is built around that trade:

- **Your profile, your sessions.** Claude acts in your existing Chrome profile, so sites you are signed in to just work.
- **You approve what matters.** Clicks, keystrokes, form fills and script runs flagged as destructive prompt in the side panel, and so do taking over one of your own tabs and listing tabs outside the session. Allow once, allow a site, or turn on full access when you trust the task.
- **Kept to its own tabs.** Each session gets its own Chrome tab group, so you can watch what Claude is doing and keep working next to it.
- **Quiet on the wire.** The CDP layer never calls `Runtime.enable`, `Console.enable`, `Debugger.enable` or `Page.evaluateOnNewDocument`, and CI enforces it.
- **Local only.** The MCP server binds to loopback and requires a bearer token that the installer generates.

## Features

- **Sessions and tabs:** `start`, `end`, `info`, `list_sessions`, `list_tabs`, `create_tab`, `adopt_tab`, plus `list_browsers` for multi-profile setups.
- **Reading pages:** `navigate`, `read_page`, `get_page_text`, `screenshot`, `find`, `observe`, `read_console`, `read_network`.
- **Acting on pages:** `click`, `fill_form`, `press_key`, `type_text`, `upload_file`, `evaluate_js`.
- **Google sign-in:** `google_signin` finishes a Google sign-in with the profile's own account. It picks that account on the chooser and presses Continue, and stops at a password, a verification step or any page asking for more than sign-in.
- **Consent:** `require_consent` lets a workflow ask you before a step of its own choosing.
- **Several Chrome profiles at once** through the optional `fn-browserd` daemon.
- **Run logs and screenshots** written to `~/.fn-browser/` for every run.

## Quick start

You need [Bun](https://bun.sh) and a Chromium-family browser (Chrome, Chromium, Brave, Edge or Arc). The installer supports macOS and Linux.

```bash
git clone https://github.com/fntune/fn-browser
cd fn-browser
bun install
bun run build      # browser package, then extension, then native host
```

Then:

1. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and pick `apps/chrome-extension/dist`. The extension ID is pinned, so it is the same on every machine.
2. Install the native host. It registers itself with every Chromium-family browser it finds and writes a private token to `~/.fn-browser/env`:

   ```bash
   bash apps/native-host/install/install.sh
   ```

3. Paste the `claude mcp add ...` command the installer prints. It already includes your token.
4. Restart Chrome, or toggle the extension off and on, and open the fn-browser side panel. It should show the native host as connected.

Now ask Claude to open a page. It calls `start`, gets a tab group, and goes from there.

## Install from a release

Each tagged release has a macOS zip and a `SHA256SUMS` file, built by CI from the tagged source. Download both, check the zip, and follow the `SETUP.md` inside:

```bash
shasum -c SHA256SUMS --ignore-missing
```

Unzip it somewhere permanent, because the installer records absolute paths.

## Multiple Chrome profiles

By default Chrome starts the host on demand, which serves one profile at a time. To drive several profiles, load the extension in each and run the `fn-browserd` daemon, which on macOS can be installed as a login item with `apps/native-host/install-launchd.sh`. Every profile then stays connected, identified by its own id and labelled with its signed-in email.

`list_browsers` shows them. Each session drives one profile, chosen with `start`'s `browser` argument, or the most recently focused profile when you leave it out. `list_tabs` with `scope: "all"` spans every profile.

## Security model

- **Bearer token on MCP routes.** `127.0.0.1:7722/mcp/*` requires the token in `~/.fn-browser/env` (chmod 600). That keeps out web pages and other OS users, but any process running as you can read the file.
- **Side-panel routes are open locally.** `/global-policy`, `/sessions` and `/consents` take no token, so any local process can change the consent policy or approve most prompts through them.
- **Consent by default.** Tool calls flagged destructive prompt in the side panel unless you allow an origin ("Always allow on <host>") or turn on **Full access**, which approves every prompt in every session. To keep a site away from agents entirely, use it in a Chrome profile without the extension.
- **Stealth checks in CI.** `packages/browser/scripts/check-stealth.sh` fails the build if the CDP layer starts using the domains listed above.
- **Where things are written.** Run logs go to `~/.fn-browser/runs/`, screenshots to `~/.fn-browser/screenshots/` and host crashes to `~/.fn-browser/host-crashes.log`.

## How it fits together

| Path | What it is |
|---|---|
| `packages/browser` | CDP wrappers with the stealth guard, the MCP server factory, sessions and the consent policy |
| `apps/chrome-extension` | MV3 extension: a background service worker that owns `chrome.debugger`, and a React side panel |
| `apps/native-host` | Bun binaries Chrome spawns over native messaging, serving MCP over HTTP with Hono on `127.0.0.1:7722` |
| `scripts/release/bundle-browser.sh` | Builds the release zip: extension, host binaries, installer and `SETUP.md` |

## Development

```bash
bun install
bun run ci         # build, typecheck, lint and test
```

`bun run test` runs the browser and native-host test suites. `scripts/release/bundle-browser.sh` builds the release zip and runs on macOS only.

### Releasing

1. Bump `version` in `apps/chrome-extension/package.json`, which is the source of truth.
2. Tag and push: `git tag v<version> && git push origin v<version>`.
3. CI builds the bundle on a macOS arm64 runner and attaches the zip and checksums to the release.

## License

MIT. See [LICENSE](LICENSE).
