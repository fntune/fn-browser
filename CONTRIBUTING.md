# Contributing to fn-browser

Thanks for helping. This page covers how to set up the repo, how to check your change, and what a pull request needs.

## Set up

You need [Bun](https://bun.sh). CI uses **Bun 1.3.8** on Ubuntu, so that version is the safest match. To try your change in a browser you also need a Chromium-family browser.

```bash
git clone https://github.com/fntune/fn-browser   # get the source
cd fn-browser
bun install                                      # install workspace dependencies
bun run build                                    # build packages/browser, then the extension, then the native host
```

To load your build into Chrome and connect Claude, follow [Quick start](README.md#quick-start) in the README.

### Repo layout

| Path | What it is |
|---|---|
| `packages/browser` | CDP wrappers with the stealth guard, the MCP server factory, sessions and the consent policy |
| `apps/chrome-extension` | MV3 extension: background service worker that owns `chrome.debugger`, and the React side panel |
| `apps/native-host` | Bun host that Chrome spawns over native messaging, serving MCP over HTTP on `127.0.0.1:7722`, plus the `fn-browserd` daemon |
| `scripts/release/bundle-browser.sh` | Builds the release zip (macOS only) |

### Scripts

Run these from the repo root:

```bash
bun run build       # build all three workspaces in order
bun run typecheck   # tsc --noEmit in each workspace
bun run lint        # biome lint over the repo
bun run test        # stealth check and tests for packages/browser, then apps/native-host tests
bun run ci          # build, typecheck, lint and test: the same thing CI runs
bun run clean       # remove build outputs
```

And these inside a workspace:

```bash
bun run --cwd apps/chrome-extension dev           # rebuild the extension on change (reload it in chrome://extensions)
bun run --cwd apps/chrome-extension test          # extension tests (not part of bun run ci today)
bun run --cwd apps/native-host dev                # run the native-messaging host with watch
bun run --cwd apps/native-host dev:daemon         # run the fn-browserd daemon with watch
bun run --cwd packages/browser check:stealth      # only the CDP stealth check
```

## Check your change

Before you open a pull request, run:

```bash
bun install --frozen-lockfile   # same install CI does
bun run ci                      # must pass
```

If you touched `apps/chrome-extension`, also run its tests with `bun run --cwd apps/chrome-extension test`.

The CDP wrapper (`packages/browser/src/cdp/send.ts`) refuses to send `Runtime.enable`, `Console.enable`, `Debugger.enable` and `Page.evaluateOnNewDocument`, and `packages/browser/src/__tests__/send.stealth.test.ts` checks that refusal in CI. Do not work around it. If you think a change needs one of these, open an issue first.

## Pull requests

- Keep each pull request to one change, and say what it changes and why in the template.
- Add or update tests for behaviour you change. Tests live in `__tests__` folders next to the code.
- If a change touches consent, the bearer token, the loopback bind or the extension's permissions, say so at the top of the description. These are the security-sensitive parts. See [SECURITY.md](SECURITY.md).
- Update the README or [docs/reference.md](docs/reference.md) when you change a tool, a command or a path they mention.
- Do not commit build outputs (`dist/`, `apps/native-host/bin/`, `release/`) or anything from `~/.fn-browser/`.

Found a security problem? Do not open a public issue. Follow [SECURITY.md](SECURITY.md).

## Releasing

Maintainers only.

1. Bump `version` in `apps/chrome-extension/manifest.json`. The bundle script names the zip from it, and the release workflow checks the tag against that name. Keep `apps/chrome-extension/package.json` and `apps/native-host/package.json` at the same version; the host reports its own version from the latter.
2. Tag and push: `git tag v<version> && git push origin v<version>`.
3. CI builds the bundle on a macOS arm64 runner and attaches the zip and checksums to the release.

`scripts/release/bundle-browser.sh` builds the same zip locally and runs on macOS only.

## License

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
