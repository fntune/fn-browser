# Security policy

fn-browser drives a real browser profile, with your sign-ins, through `chrome.debugger`. A flaw here can let someone act in your accounts, so security reports are welcome and taken seriously.

## Report a vulnerability

Please report privately through GitHub's private vulnerability reporting:

1. Go to the repository's **Security** tab.
2. Click **Report a vulnerability**, or open [a new advisory](https://github.com/fntune/fn-browser/security/advisories/new) directly.
3. Describe the issue, the version or commit, and the steps to reproduce it.

Do not open a public issue, pull request or discussion for a security problem. Do not include real tokens, cookies or data from your own accounts in the report.

You will get an acknowledgement in the advisory thread. Fixes are released as a new tagged version, and the advisory is published once a fix is out.

## Supported versions

Only the latest release and `main` get security fixes.

## In scope

- **Consent bypass.** Any way for a tool call flagged as destructive, or a tab takeover, to run without the side-panel prompt when full access is off. This includes a web page approving its own prompt, or a session changing another session's consent state.
- **Host exposure beyond loopback.** The default host listening on anything other than `127.0.0.1`, the MCP routes (`/mcp/*`) answering without the bearer token, a web page reaching the host's routes from the browser, or `fn-browserd` accepting an extension WebSocket from the wrong origin or without its token on a non-loopback bind.
- **Extension permissions.** The extension being used by a web page or another extension to drive tabs, read pages or reach the native host, or gaining access beyond what its manifest needs for the session it is serving.
- **Token handling.** The bearer token leaking into logs, run files, screenshots, error messages or anywhere outside `~/.fn-browser/env`.
- **Stealth guard bypass.** Code that calls `Runtime.enable`, `Console.enable`, `Debugger.enable` or `Page.evaluateOnNewDocument` without the guard in `packages/browser/src/cdp/send.ts` refusing it.

## Out of scope

These are known limits of the current design, described in the README's security model:

- A process already running as your OS user. It can read `~/.fn-browser/env`, and the side-panel routes (`/global-policy`, `/sessions`, `/consents`) are open to local callers by design.
- Actions you approved, or actions taken while **Full access** or "Always allow on a site" is on.
- Steps the agent did not flag as destructive. Consent for `click`, `fill_form`, `press_key`, `type_text` and `evaluate_js` depends on the caller setting `destructive`.
- Sites detecting automation by other means than the CDP domains listed above.
- Running `fn-browserd` on a non-loopback address you chose yourself, beyond the token checks it already enforces.

If you are not sure whether something is in scope, report it anyway.
