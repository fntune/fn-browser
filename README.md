# fn-browser

Browser automation MCP for Claude: Claude drives your Chrome through a local
MV3 extension + Bun native-messaging host. MCP tools for navigate, click,
screenshot, fill_form, press_key, type_text, upload_file, google_signin,
evaluate_js, tabs and sessions, with human-in-the-loop consent prompts for
anything destructive. google_signin finishes a Google sign-in with the
profile's own account: it picks that account on the chooser and presses
Continue on the sign-in confirmation, and stops at a password, a verification
step or any page asking for more than sign-in.

## Layout

| Path | What it is |
|---|---|
| `packages/browser` | CDP wrappers (stealth-guarded), MCP server factory, sessions, HITL policy |
| `apps/chrome-extension` | MV3 extension: background SW owns `chrome.debugger`, React side panel |
| `apps/native-host` | Bun binary Chrome spawns via native messaging; Hono HTTP MCP on `127.0.0.1:7722` |
| `scripts/release/bundle-browser.sh` | Builds the distributable zip (extension + binaries + installer + SETUP.md) |

## Quick start (build from source)

```bash
bun install
bun run build          # browser -> extension -> host
bun run test
./scripts/release/bundle-browser.sh   # optional: produce release/fn-browser-<v>-darwin-<arch>.zip
```

Then follow the generated `SETUP.md` inside the bundle — or, from source:
load `apps/chrome-extension/dist` unpacked in `chrome://extensions`, then run
`bash apps/native-host/install/install.sh` and paste the `claude mcp add`
command it prints.

## Install from a Release

Grab the zip + `SHA256SUMS` from the latest GitHub Release (built by CI from
the tagged source — the release notes link the exact run), verify with
`shasum -c SHA256SUMS --ignore-missing`, unzip somewhere permanent, and follow
`SETUP.md` inside.

## Multiple Chrome profiles

Load the extension in each profile you want Claude to drive. With the daemon
(`fn-browserd`) running, every profile stays connected at once, identified by
a per-profile id and labeled with the profile's signed-in email.
`list_browsers` shows them; each session drives one profile, picked by
`start`'s `browser` argument or, when omitted, the profile focused most
recently. `list_tabs` with `scope: "all"` spans every profile. The on-demand
shim serves one profile at a time (each profile spawns its own host and only
one can bind `:7722`), so use the daemon for several profiles.

## Security model

- **MCP-scoped bearer auth**: `127.0.0.1:7722/mcp/*` requires the token the
  installer generates in `~/.fn-browser/env` (chmod 600). That keeps out web
  pages and other OS users, but any process running as you can read the file.
  Side-panel routes (`/global-policy`, `/sessions`, `/consents`) take no token,
  so any local process can change the consent policy or approve most prompts
  through them.
- **HITL consent**: destructive tool calls always prompt in the side panel
  unless you explicitly allowlist an origin ("Always allow on <host>") or turn
  on **Full access** in the panel's Defaults, which auto-approves every consent
  prompt in every session. To keep a site away from agents entirely, sign in to
  it in a Chrome profile without the extension.
- **Stealth CDP hygiene**: never calls `Runtime.enable`, `Console.enable`,
  `Debugger.enable`, or `Page.evaluateOnNewDocument`
  (`packages/browser/scripts/check-stealth.sh` enforces this in CI via the
  browser test suite).
- **Observability**: run logs in `~/.fn-browser/runs/`, screenshots in
  `~/.fn-browser/screenshots/`, crash log in `~/.fn-browser/host-crashes.log`.

## Releasing

1. Bump `version` in `apps/chrome-extension/package.json` (source of truth).
2. Tag: `git tag v<version> && git push origin v<version>`.
3. CI builds the bundle on a macOS arm64 runner and attaches zip + checksums
   to the Release.
