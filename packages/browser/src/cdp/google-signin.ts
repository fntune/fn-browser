/**
 * google_signin: take a tab through Google's sign-in pages with the Chrome
 * profile's own account.
 *
 * It picks that account on the account chooser and presses Continue on the
 * sign-in confirmation (`/signin/oauth/id`, the page that shares only name,
 * email address and picture), then waits until Google sends the tab back to
 * the site. It never types a password or a code and never picks another
 * account. It stops, with the reason, when Google asks for a password or a
 * verification step, when the account is not offered, or on any other OAuth
 * page (a consent screen for more access, an unverified-app warning, an error),
 * so the person decides those.
 *
 * The page is read with one Runtime.evaluate per poll and clicked with the
 * trusted click primitive. The decision is `nextSigninStep`, a pure function
 * of what the probe read.
 */

import { click } from "./click.js";
import { evaluateJs } from "./evaluate-js.js";
import { getBrowserError } from "./send.js";
import { browserError, type GoogleSigninStopReason, type TabId } from "./types.js";

export const GOOGLE_ACCOUNTS_HOST = "accounts.google.com";
export const GOOGLE_SIGNIN_DEFAULT_TIMEOUT_MS = 30_000;
/** How long a tab may take to reach Google after the call starts. */
export const GOOGLE_SIGNIN_REACH_MS = 5_000;
/** A click that leaves the page where it was is repeated after this long. */
export const GOOGLE_SIGNIN_RECLICK_MS = 3_000;
const POLL_MS = 250;
const CONTINUE_MARK = "data-fn-google-signin";

/** What the probe reads from the page. */
export interface GooglePage {
  href: string;
  host: string;
  path: string;
  heading: string;
  /** Emails on an account chooser, as the page writes them, in page order. */
  accounts: string[];
  passwordField: boolean;
  emailField: boolean;
  /** A visible "Continue" button exists and carries the click mark. */
  continueMarked: boolean;
}

export type SigninStep =
  | { kind: "done"; url: string }
  | { kind: "choose"; selector: string; account: string }
  | { kind: "continue"; selector: string }
  | { kind: "stop"; reason: GoogleSigninStopReason; message: string }
  | { kind: "wait" };

export interface GoogleSigninArgs {
  tabId: TabId;
  /** The profile's own account. */
  email: string;
  timeoutMs?: number;
}

export interface GoogleSigninResult {
  ok: true;
  /** Where Google sent the tab. */
  url: string;
  account: string;
  steps: string[];
}

export interface GoogleSigninDeps {
  evaluate(tabId: TabId, expression: string): Promise<unknown>;
  click(tabId: TabId, selector: string): Promise<void>;
  sleep(ms: number): Promise<void>;
  now(): number;
}

const IDENTITY_PATH = /^\/signin\/oauth\/(?:v\d+\/)?id$/;

/**
 * Runs in the page. Reads what the step decision needs and marks the visible
 * "Continue" button so the trusted click can find it by selector.
 */
export const GOOGLE_PAGE_PROBE = `(() => {
  const mark = ${JSON.stringify(CONTINUE_MARK)};
  const visible = (el) => el.getClientRects().length > 0;
  for (const el of document.querySelectorAll("[" + mark + "]")) el.removeAttribute(mark);
  const accounts = [...document.querySelectorAll('[data-identifier][data-button-type="multipleChoiceIdentifier"]')]
    .filter(visible)
    .map((el) => el.getAttribute("data-identifier"));
  const button = [...document.querySelectorAll("button")]
    .find((el) => visible(el) && el.innerText.trim() === "Continue");
  if (button) button.setAttribute(mark, "continue");
  const heading = document.querySelector("h1");
  return {
    href: location.href,
    host: location.host,
    path: location.pathname,
    heading: heading ? heading.innerText.trim() : "",
    accounts,
    passwordField: [...document.querySelectorAll('input[type="password"]')].some(visible),
    emailField: [...document.querySelectorAll('input[type="email"]')].some(visible),
    continueMarked: Boolean(button),
  };
})()`;

/** The next thing to do on a page, for the given account. */
export function nextSigninStep(page: GooglePage, email: string): SigninStep {
  if (page.host !== GOOGLE_ACCOUNTS_HOST) return { kind: "done", url: page.href };

  const where = `${page.path}${page.heading ? ` ("${page.heading}")` : ""}`;
  if (page.passwordField || page.path.includes("/challenge/")) {
    return {
      kind: "stop",
      reason: "password_required",
      message: `Google is asking for a password or a verification step at ${where}. google_signin never types one; finish it in the tab.`,
    };
  }

  if (page.accounts.length > 0) {
    const wanted = email.trim().toLowerCase();
    const account = page.accounts.find((a) => a.trim().toLowerCase() === wanted);
    if (!account) {
      return {
        kind: "stop",
        reason: "account_not_listed",
        message: `The account chooser offers ${page.accounts.join(", ")}, not ${email}. google_signin picks only this profile's own account.`,
      };
    }
    return {
      kind: "choose",
      account,
      selector: `[data-identifier="${cssString(account)}"][data-button-type="multipleChoiceIdentifier"]`,
    };
  }

  if (page.emailField) {
    return {
      kind: "stop",
      reason: "account_not_signed_in",
      message: `Google is asking for an email address at ${where}: ${email} is not signed in to Google in this profile.`,
    };
  }

  if (IDENTITY_PATH.test(page.path)) {
    return page.continueMarked
      ? { kind: "continue", selector: `[${CONTINUE_MARK}="continue"]` }
      : { kind: "wait" };
  }

  if (page.path.startsWith("/signin/oauth/")) {
    return {
      kind: "stop",
      reason: "needs_person",
      message: `Google shows ${where}, which asks for more than sign-in or reports a problem. google_signin goes no further; read it and decide in the tab.`,
    };
  }

  return { kind: "wait" };
}

export async function googleSignin(
  args: GoogleSigninArgs,
  deps: GoogleSigninDeps = cdpDeps,
): Promise<GoogleSigninResult> {
  const email = args.email.trim();
  if (!email) {
    throw stopped(
      "no_profile_account",
      "",
      "This Chrome profile has no signed-in account, so google_signin has no account to pick.",
    );
  }
  const started = deps.now();
  const deadline = started + (args.timeoutMs ?? GOOGLE_SIGNIN_DEFAULT_TIMEOUT_MS);
  const steps: string[] = [];
  let reachedGoogle = false;
  let lastClick: { href: string; kind: string; at: number } | undefined;
  let lastHref = "";

  for (;;) {
    const page = await probe(deps, args.tabId);
    if (page) {
      lastHref = page.href;
      if (page.host === GOOGLE_ACCOUNTS_HOST) reachedGoogle = true;
      const step = nextSigninStep(page, email);
      if (step.kind === "done") {
        if (reachedGoogle) return { ok: true, url: step.url, account: email, steps };
        if (deps.now() - started >= GOOGLE_SIGNIN_REACH_MS) {
          throw stopped(
            "not_on_google",
            page.href,
            `The tab is at ${page.href}, not on ${GOOGLE_ACCOUNTS_HOST}; there is no Google sign-in to finish.`,
          );
        }
      } else if (step.kind === "stop") {
        throw stopped(step.reason, page.href, step.message);
      } else if (step.kind === "choose" || step.kind === "continue") {
        const repeat =
          lastClick?.href === page.href &&
          lastClick.kind === step.kind &&
          deps.now() - lastClick.at < GOOGLE_SIGNIN_RECLICK_MS;
        if (!repeat && (await clickIfThere(deps, args.tabId, step.selector))) {
          lastClick = { href: page.href, kind: step.kind, at: deps.now() };
          steps.push(
            step.kind === "choose"
              ? `chose ${step.account} on the account chooser`
              : "pressed Continue on the sign-in confirmation",
          );
        }
      }
    }
    if (deps.now() >= deadline) {
      throw stopped(
        "timeout",
        lastHref,
        `Google sign-in did not finish within ${args.timeoutMs ?? GOOGLE_SIGNIN_DEFAULT_TIMEOUT_MS} ms; the tab is at ${lastHref || "an unreadable page"}.`,
      );
    }
    await deps.sleep(POLL_MS);
  }
}

/** The page, or undefined while it is between documents. */
async function probe(deps: GoogleSigninDeps, tabId: TabId): Promise<GooglePage | undefined> {
  try {
    const value = await deps.evaluate(tabId, GOOGLE_PAGE_PROBE);
    return isGooglePage(value) ? value : undefined;
  } catch (err) {
    if (getBrowserError(err)?.code === "cdp_error") return undefined;
    throw err;
  }
}

/** Clicks when the element is still there; false when the page moved first. */
async function clickIfThere(deps: GoogleSigninDeps, tabId: TabId, selector: string): Promise<boolean> {
  try {
    await deps.click(tabId, selector);
    return true;
  } catch (err) {
    const code = getBrowserError(err)?.code;
    if (code === "element_not_found" || code === "cdp_error") return false;
    throw err;
  }
}

function isGooglePage(value: unknown): value is GooglePage {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.href === "string" &&
    typeof v.host === "string" &&
    typeof v.path === "string" &&
    typeof v.heading === "string" &&
    Array.isArray(v.accounts) &&
    v.accounts.every((a) => typeof a === "string") &&
    typeof v.passwordField === "boolean" &&
    typeof v.emailField === "boolean" &&
    typeof v.continueMarked === "boolean"
  );
}

function cssString(value: string): string {
  return value.replace(/["\\]/g, "\\$&");
}

function stopped(reason: GoogleSigninStopReason, url: string, message: string): Error {
  const err = browserError("google_signin_stopped", {
    reason,
    url,
    message: `google_signin stopped (${reason}): ${message}`,
  });
  const e = new Error(err.message);
  (e as Error & { browserError: typeof err }).browserError = err;
  return e;
}

const cdpDeps: GoogleSigninDeps = {
  async evaluate(tabId, expression) {
    return (await evaluateJs({ tabId, expression, awaitPromise: false })).value;
  },
  async click(tabId, selector) {
    await click({ tabId, selector, reason: "google_signin" });
  },
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now: () => Date.now(),
};
