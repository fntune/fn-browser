/**
 * google_signin: the step decision against pages shaped like the ones Google
 * served on 27 Nov 2026 (account chooser, then /signin/oauth/id), and the loop
 * against a scripted tab. Whether Google's live pages still match is a live
 * check; see the probe in google-signin.ts.
 */

import { describe, expect, it } from "vitest";

import {
  GOOGLE_SIGNIN_REACH_MS,
  GOOGLE_SIGNIN_RECLICK_MS,
  type GooglePage,
  type GoogleSigninDeps,
  googleSignin,
  nextSigninStep,
} from "../cdp/google-signin.js";
import { getBrowserError } from "../cdp/send.js";
import type { TabId } from "../cdp/types.js";

const TAB = 3 as unknown as TabId;
const ME = "ops@example.com";

const page = (over: Partial<GooglePage>): GooglePage => ({
  href: "https://accounts.google.com/v3/signin/accountchooser?client_id=x",
  host: "accounts.google.com",
  path: "/v3/signin/accountchooser",
  heading: "Choose an account",
  accounts: [],
  passwordField: false,
  emailField: false,
  continueMarked: false,
  ...over,
});

const chooser = page({ accounts: [ME, "marketing@example.com"] });
const confirm = page({
  href: "https://accounts.google.com/signin/oauth/id?authuser=0&part=x",
  path: "/signin/oauth/id",
  heading: "You're signing back in to some-app",
  continueMarked: true,
});
const app = page({
  href: "https://board.example.com/",
  host: "board.example.com",
  path: "/",
  heading: "",
});

describe("nextSigninStep", () => {
  it("picks the profile's account on the chooser, ignoring case", () => {
    expect(nextSigninStep(chooser, "Ops@Example.com")).toEqual({
      kind: "choose",
      account: ME,
      selector: `[data-identifier="${ME}"][data-button-type="multipleChoiceIdentifier"]`,
    });
  });

  it("stops when the chooser does not offer the profile's account", () => {
    const step = nextSigninStep(page({ accounts: ["marketing@example.com"] }), ME);
    expect(step).toMatchObject({ kind: "stop", reason: "account_not_listed" });
    expect(step.kind === "stop" && step.message).toContain("marketing@example.com");
  });

  it("presses Continue only on the sign-in confirmation", () => {
    expect(nextSigninStep(confirm, ME)).toEqual({
      kind: "continue",
      selector: '[data-fn-google-signin="continue"]',
    });
    expect(nextSigninStep({ ...confirm, continueMarked: false }, ME)).toEqual({ kind: "wait" });
  });

  it.each([
    ["/signin/oauth/v2/consentsummary", "Some-app wants access to your Google Account"],
    ["/signin/oauth/consent", "Some-app wants to access your Google Account"],
    ["/signin/oauth/warning", "Google hasn't verified this app"],
    ["/signin/oauth/error", "Access blocked"],
  ])("stops on %s even with a Continue button", (path, heading) => {
    expect(nextSigninStep(page({ path, heading, continueMarked: true }), ME)).toMatchObject({
      kind: "stop",
      reason: "needs_person",
    });
  });

  it("never goes past a password or a verification step", () => {
    expect(nextSigninStep(page({ path: "/v3/signin/challenge/pwd", passwordField: true }), ME)).toMatchObject({
      kind: "stop",
      reason: "password_required",
    });
    expect(nextSigninStep(page({ path: "/v3/signin/challenge/ipp/verify" }), ME)).toMatchObject({
      kind: "stop",
      reason: "password_required",
    });
    expect(
      nextSigninStep(page({ accounts: [ME], passwordField: true }), ME),
    ).toMatchObject({ kind: "stop", reason: "password_required" });
  });

  it("stops on the email page: the account is not signed in to Google", () => {
    expect(
      nextSigninStep(page({ path: "/v3/signin/identifier", heading: "Sign in", emailField: true }), ME),
    ).toMatchObject({ kind: "stop", reason: "account_not_signed_in" });
  });

  it("waits on a Google page it does not recognise, and is done off Google", () => {
    expect(nextSigninStep(page({ path: "/o/oauth2/v2/auth", heading: "" }), ME)).toEqual({ kind: "wait" });
    expect(nextSigninStep(app, ME)).toEqual({ kind: "done", url: app.href });
  });
});

/** A tab that shows `pages` in order: a click on the expected selector moves it on. */
function scriptedTab(pages: GooglePage[], options: { ignoreFirstClick?: boolean } = {}) {
  let index = 0;
  let clock = 0;
  let ignore = options.ignoreFirstClick ?? false;
  const clicks: string[] = [];
  const deps: GoogleSigninDeps = {
    async evaluate() {
      return pages[index];
    },
    async click(_tab, selector) {
      clicks.push(selector);
      if (ignore) {
        ignore = false;
        return;
      }
      index = Math.min(index + 1, pages.length - 1);
    },
    async sleep(ms) {
      clock += ms;
    },
    now: () => clock,
  };
  return { deps, clicks, time: () => clock };
}

async function stopReason(promise: Promise<unknown>): Promise<string | undefined> {
  try {
    await promise;
  } catch (err) {
    const e = getBrowserError(err);
    return e?.code === "google_signin_stopped" ? e.reason : `unexpected ${e?.code ?? String(err)}`;
  }
  return "resolved";
}

describe("googleSignin", () => {
  it("chooses the account, presses Continue and returns where Google sent the tab", async () => {
    const tab = scriptedTab([chooser, confirm, app]);
    await expect(googleSignin({ tabId: TAB, email: ME }, tab.deps)).resolves.toEqual({
      ok: true,
      url: app.href,
      account: ME,
      steps: [`chose ${ME} on the account chooser`, "pressed Continue on the sign-in confirmation"],
    });
    expect(tab.clicks).toEqual([
      `[data-identifier="${ME}"][data-button-type="multipleChoiceIdentifier"]`,
      '[data-fn-google-signin="continue"]',
    ]);
  });

  it("clicks again only after the page has sat still for the re-click interval", async () => {
    const tab = scriptedTab([chooser, confirm, app], { ignoreFirstClick: true });
    await googleSignin({ tabId: TAB, email: ME }, tab.deps);
    expect(tab.clicks).toHaveLength(3);
    expect(tab.time()).toBeGreaterThanOrEqual(GOOGLE_SIGNIN_RECLICK_MS);
  });

  it("stops without clicking anything when Google asks for a password", async () => {
    const tab = scriptedTab([page({ path: "/v3/signin/challenge/pwd", passwordField: true })]);
    expect(await stopReason(googleSignin({ tabId: TAB, email: ME }, tab.deps))).toBe("password_required");
    expect(tab.clicks).toEqual([]);
  });

  it("stops after the reach window when the tab never gets to Google", async () => {
    const tab = scriptedTab([app]);
    expect(await stopReason(googleSignin({ tabId: TAB, email: ME }, tab.deps))).toBe("not_on_google");
    expect(tab.time()).toBeGreaterThanOrEqual(GOOGLE_SIGNIN_REACH_MS);
  });

  it("times out on a Google page that never settles", async () => {
    const tab = scriptedTab([page({ path: "/o/oauth2/v2/auth", heading: "" })]);
    expect(await stopReason(googleSignin({ tabId: TAB, email: ME, timeoutMs: 2_000 }, tab.deps))).toBe(
      "timeout",
    );
    expect(tab.time()).toBeGreaterThanOrEqual(2_000);
  });

  it("refuses to start without a profile account", async () => {
    const tab = scriptedTab([chooser]);
    expect(await stopReason(googleSignin({ tabId: TAB, email: " " }, tab.deps))).toBe("no_profile_account");
    expect(tab.clicks).toEqual([]);
  });

  it("reads through a page that is between documents, and passes other failures up", async () => {
    const between = Object.assign(new Error("Execution context was destroyed."), {
      browserError: { code: "cdp_error", cdpCode: -32000, cdpMessage: "gone", message: "gone" },
    });
    const pages = [chooser, confirm, app];
    let index = 0;
    let reads = 0;
    let clock = 0;
    const deps: GoogleSigninDeps = {
      async evaluate() {
        reads += 1;
        if (reads === 2) throw between;
        return pages[index];
      },
      async click() {
        index += 1;
      },
      async sleep(ms) {
        clock += ms;
      },
      now: () => clock,
    };
    await expect(googleSignin({ tabId: TAB, email: ME }, deps)).resolves.toMatchObject({ url: app.href });

    const closed = Object.assign(new Error("tab closed"), {
      browserError: { code: "detached", tabId: TAB, reason: "target_closed", message: "tab closed" },
    });
    const failing: GoogleSigninDeps = { ...deps, evaluate: async () => Promise.reject(closed) };
    expect(await stopReason(googleSignin({ tabId: TAB, email: ME }, failing))).toBe("unexpected detached");
  });
});
