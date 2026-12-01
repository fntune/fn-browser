# fn-browser

**An MCP server that lets Claude use your real Chrome, with your sign-ins and extensions.**
Claude works on the sites you are already signed in to, in its own tab group, and asks you in the side panel before a risky step.

<p align="center">
  <img src="docs/hero.svg" alt="Diagram: Claude Code talks to the fn-browser host on 127.0.0.1:7722, which drives your Chrome tabs through the extension and asks you in the side panel before risky steps." width="860">
  <br>
  <em>Diagram of the request flow, not a screenshot.</em>
</p>

<!-- TODO(owner): add a real screenshot here: the side panel showing a consent prompt next to a Claude-driven tab group. -->

A small MV3 extension drives your tabs through `chrome.debugger`. A local Bun host exposes those controls as MCP tools on `127.0.0.1:7722`, and listens on loopback only.

## Install

You need [Bun](https://bun.sh), Claude Code (or another MCP client) and a Chromium-family browser: Chrome 116 or later, Chromium, Brave, Edge, or Arc on macOS. The installer supports **macOS and Linux**.

```bash
git clone https://github.com/fntune/fn-browser   # get the source
cd fn-browser
bun install                                      # install dependencies
bun run build                                    # build the browser package, then the extension, then the native host
```

1. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and pick `apps/chrome-extension/dist`. The extension ID is pinned, so it is the same on every machine.
2. Install the native host. It registers itself with every Chromium-family browser it finds and writes a private token to `~/.fn-browser/env`:

   ```bash
   bash apps/native-host/install/install.sh      # prints a claude mcp add command with your token
   ```

3. Run the `claude mcp add ...` command the installer printed. It looks like this:

   ```bash
   claude mcp add --transport http --scope user fn-browser http://127.0.0.1:7722/mcp/browser \
     --header "Authorization: Bearer <token-from-installer>"   # use the token the installer printed
   ```

4. Restart Chrome, or toggle the extension off and on, and open the fn-browser side panel from the toolbar. It should show the native host as connected. You can also check from a terminal:

   ```bash
   curl -s http://127.0.0.1:7722/health          # look for "extension_connected":true
   ```

Prefer a prebuilt bundle? See [Install from a release](docs/reference.md#install-from-a-release).

## Your first task

Open Claude Code and ask:

> Open news.ycombinator.com in fn-browser and list the top five headlines.

Claude calls `start`, gets its own tab group in your Chrome, then navigates and reads the page. Watch the tab group appear. Then try something that needs your sign-in, such as "open my GitHub notifications and summarise them". When Claude wants to click a button that sends, submits or pays, the side panel asks you first.

## How it compares

Most browser agents start a fresh, empty browser. That is safe, but it means no sign-ins, no extensions and more bot checks. fn-browser takes the other side of that trade and adds consent prompts so you stay in control.

| | fn-browser | Playwright MCP (default) | Fresh headless browser | browser-use-style agents |
|---|---|---|---|---|
| Your sign-ins | **Yes**, your everyday Chrome profile | Its own separate profile; your browser only through its extension mode | No, starts empty unless you load saved cookies | Usually a browser it launches; can be pointed at a profile |
| Your extensions | **Yes**, the ones you already have | Not in its own profile | Usually none | Usually none |
| Asks before risky steps | **Yes**, in the side panel, for steps flagged as destructive | Not built in; your MCP client's tool permissions apply | No | Not built in |
| Who drives | Claude, through MCP tools | Any MCP client | Your script | The library's own LLM loop |
| Where it runs | Your machine, host on loopback only | Your machine | Your machine or a cloud service | Your machine or a cloud service |

Use a fresh browser when you want a clean, repeatable run, such as tests. Use fn-browser when the task needs your accounts.

## Why fn-browser

- **Your profile, your sessions.** Claude acts in your existing Chrome profile, so sites you are signed in to work as they do for you.
- **You approve what matters.** Clicks, keystrokes, form fills and script runs flagged as destructive prompt in the side panel, and so do taking over one of your own tabs and listing tabs outside the session. Allow once, allow a site, or turn on full access when you trust the task.
- **Kept to its own tabs.** Each session gets its own Chrome tab group, so you can watch what Claude is doing and keep working next to it.
- **Quiet on the wire.** The CDP layer never calls `Runtime.enable`, `Console.enable`, `Debugger.enable` or `Page.evaluateOnNewDocument`, and CI enforces it.
- **Local only.** The MCP server binds to loopback and requires a bearer token that the installer generates.

## What Claude can do

- **Sessions and tabs:** `start`, `end`, `info`, `list_sessions`, `list_tabs`, `create_tab`, `adopt_tab`, plus `list_browsers` for multi-profile setups.
- **Reading pages:** `navigate`, `read_page`, `get_page_text`, `screenshot`, `find`, `observe`, `read_console`, `read_network`.
- **Acting on pages:** `click`, `fill_form`, `press_key`, `type_text`, `upload_file`, `evaluate_js`.
- **Google sign-in:** `google_signin` finishes a Google sign-in with the profile's own account. It picks that account on the chooser and presses Continue, and stops at a password, a verification step or any page asking for more than sign-in.
- **Consent:** `require_consent` lets a workflow ask you before a step of its own choosing.
- **Several Chrome profiles at once** through the optional `fn-browserd` daemon. See [Multiple Chrome profiles](docs/reference.md#multiple-chrome-profiles).
- **Run logs and screenshots** written to `~/.fn-browser/` for every run.

## Security model

fn-browser drives a browser that holds your real accounts, so read this before you turn on full access.

- **Bearer token on MCP routes.** `127.0.0.1:7722/mcp/*` requires the token in `~/.fn-browser/env` (chmod 600). That keeps out web pages and other OS users, but any process running as you can read the file.
- **Side-panel routes are open locally.** `/global-policy`, `/sessions` and `/consents` take no token, so any local process can change the consent policy or approve most prompts through them.
- **Consent by default.** Tool calls flagged destructive prompt in the side panel unless you allow an origin ("Always allow on &lt;host&gt;") or turn on **Full access**, which approves every prompt in every session. To keep a site away from agents entirely, use it in a Chrome profile without the extension.
- **Stealth checks in CI.** `packages/browser/scripts/check-stealth.sh` fails the build if the CDP layer starts using the domains listed above.
- **Where things are written.** Run logs go to `~/.fn-browser/runs/`, screenshots to `~/.fn-browser/screenshots/` and host crashes to `~/.fn-browser/host-crashes.log`.

To report a vulnerability, see [SECURITY.md](SECURITY.md).

## More

- [Reference](docs/reference.md): install from a release, multiple Chrome profiles, how the repo fits together.
- [Contributing](CONTRIBUTING.md): dev setup, `bun run ci`, pull requests and releases.

## License

MIT. See [LICENSE](LICENSE).
