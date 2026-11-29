# fn-browser

**Browser agents start in an empty browser. fn-browser lets Claude use yours.**

Playwright MCP and headless browsers launch a fresh profile, with no sign-ins and no extensions. fn-browser is an MCP server that drives the Chrome you already use, in its own tab group, and asks you in the side panel before a step Claude marks as risky.

[Quick start](#quick-start) · [Security model](#security-model) · [Limits](#limits) · [Reference](docs/reference.md) · [Contributing](CONTRIBUTING.md)

[![CI](https://github.com/fntune/fn-browser/actions/workflows/ci.yml/badge.svg)](https://github.com/fntune/fn-browser/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/fntune/fn-browser)](https://github.com/fntune/fn-browser/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

<p align="center">
  <img src="docs/hero.svg" alt="Diagram: Claude Code talks to the fn-browser host on 127.0.0.1:7722, which drives your Chrome tabs through the extension and asks you in the side panel before risky steps." width="860">
  <br>
  <em>A diagram, not a screenshot. Follow one request from Claude Code to the local host, through the extension and into your tabs, with the side panel asking before a risky step.</em>
</p>

<!-- TODO(owner): add a real screenshot under the diagram: the side panel showing a consent prompt next to a Claude-driven tab group. -->

No cloud browser, no `--remote-debugging-port`, no second Chrome profile. A small MV3 extension drives your tabs through `chrome.debugger`, and a local Bun host serves them as MCP tools on `127.0.0.1:7722`.

## Quick start

You need [Bun](https://bun.sh), Claude Code (or another MCP client that speaks HTTP), and Chrome 116 or later, Chromium, Brave or Edge. Arc works on macOS. The installer runs on **macOS and Linux**.

```bash
git clone https://github.com/fntune/fn-browser   # get the source
cd fn-browser
bun install                                      # install dependencies
bun run build                                    # build the library, the extension and the native host
bash apps/native-host/install/install.sh         # register the host with your browsers and print your MCP command
```

The installer writes a private token to `~/.fn-browser/env` and prints a `claude mcp add` line with that token filled in. Then:

1. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and pick `apps/chrome-extension/dist`. The extension ID is pinned in its manifest, so the installer already knows it.
2. Run the line the installer printed. It looks like this:

   ```bash
   claude mcp add --transport http --scope user fn-browser http://127.0.0.1:7722/mcp/browser \
     --header "Authorization: Bearer <token-from-installer>"   # paste the printed line, not this one
   ```

3. Restart Chrome, or toggle the extension off and on, and open the fn-browser side panel from the toolbar.

**Verify:**

```bash
curl -s http://127.0.0.1:7722/health   # "extension_connected":true means Chrome and the host are talking
```

Now open Claude Code and try these, one at a time:

```text
Open news.ycombinator.com in fn-browser and list the top five headlines.   # a new tab group appears in your Chrome
Open my GitHub notifications in fn-browser and summarise them.             # works because you are already signed in
Comment "thanks" on the issue behind my newest GitHub notification.        # the final click should prompt; deny it to stop
```

When Claude clicks something that sends, submits or pays, it marks the click destructive and the side panel asks you to allow or deny it.

Prefer a prebuilt bundle? See [Install from a release](docs/reference.md#install-from-a-release) (macOS on Apple silicon).

## Why not a fresh browser

A fresh browser is safe and repeatable, but it looks new to every site: you sign in again, lose your extensions and meet more checks. fn-browser takes the other side of that trade, and adds consent prompts so you stay in charge.

| | fn-browser | Playwright MCP (default) | Fresh headless browser |
|---|---|---|---|
| Your sign-ins | **Yes**, your everyday Chrome profile | Its own profile; your browser only through its extension mode | No, unless you load saved cookies |
| Your extensions | **Yes** | Not in its own profile | Usually none |
| Asks before risky steps | **Yes**, in the side panel | Your MCP client's tool permissions | No |
| Where it runs | Your machine, host on loopback | Your machine | Your machine or a cloud service |

Use a fresh browser for clean, repeatable runs such as tests. Use fn-browser when the task needs your accounts.

## What you get

- **A prompt before the steps that matter.** Clicks, key presses, form fills and scripts that Claude marks as destructive wait for you in the side panel. So do taking over one of your own tabs and listing tabs outside the session. Allow once, always allow a site, or turn on full access when you trust the task.
- **Its own tab group.** Each session gets a Chrome tab group, so you can watch Claude work and keep using the rest of your browser.
- **Google sign-in without passwords.** `google_signin` picks the profile's own account on Google's chooser and presses Continue. It stops at a password, a verification step or a page asking for more access.
- **Several profiles at once.** The optional `fn-browserd` daemon keeps every profile connected. See [Multiple Chrome profiles](docs/reference.md#multiple-chrome-profiles).
- **A record of each run.** Run logs and screenshots land in `~/.fn-browser/`.

The full tool list is in [docs/reference.md](docs/reference.md#mcp-tools).

## Security model

fn-browser drives a browser that holds your real accounts, so read this before you turn on full access.

- **Prompts depend on the flag.** A click, key press, form fill or script prompts only when the agent marks it destructive. fn-browser cannot tell on its own that a click sends money. Keep sites you never want an agent near in a Chrome profile without the extension.
- **Allow lists skip prompts.** "Always allow on &lt;host&gt;" skips prompts on that site. **Full access** approves every prompt in every session.
- **Bearer token on MCP routes.** `127.0.0.1:7722/mcp/*` requires the token in `~/.fn-browser/env` (chmod 600). That keeps out web pages and other OS users, but any process running as you can read the file.
- **Side-panel routes are open locally.** `/global-policy`, `/sessions` and `/consents` take no token, so any local process can change the consent policy or approve most prompts through them.
- **Loopback only.** The host that Chrome starts binds to `127.0.0.1`. The optional daemon also defaults to loopback, and refuses any other address unless you set an extension token.
- **Quiet on the wire.** The CDP layer refuses to send `Runtime.enable`, `Console.enable`, `Debugger.enable` and `Page.evaluateOnNewDocument`, calls that bot detectors look for. A unit test in CI checks that refusal.

To report a vulnerability, see [SECURITY.md](SECURITY.md).

## Limits

- **Status:** version 0.4.0, before 1.0. Tool names and arguments can still change.
- **Platforms:** the installer supports macOS and Linux, not Windows. The prebuilt release is macOS on Apple silicon only and can lag behind `main`, so on Linux you build from source.
- **Browsers:** Chromium-family only, Chrome 116 or later. No Firefox or Safari.
- **Install:** the extension is not in the Chrome Web Store, so you load it unpacked with Developer mode on.
- **One profile by default.** Chrome starts the host for one profile at a time. More than one needs `fn-browserd`, and its login-item installer is macOS only.

## Privacy

fn-browser has no account and no server of its own. Apart from the pages Claude opens in your browser, it sends nothing off your machine. What Claude reads, including page text and screenshots, goes to the MCP client you connect and the model behind it.

## More

- [Reference](docs/reference.md): MCP tools, install from a release, multiple profiles, how the repo fits together.
- [Contributing](CONTRIBUTING.md): dev setup, `bun run ci`, pull requests and releases.

## License

MIT. See [LICENSE](LICENSE).
