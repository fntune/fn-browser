/**
 * press_key / type_text in the extension's command router: a host command
 * becomes Input.dispatchKeyEvent calls on that tab and one response back.
 * chrome.* is faked; allowlist.ts registers a storage listener on import, so
 * the router is imported only after the fake is installed.
 */

import { beforeAll, describe, expect, it } from "vitest";

import type { HostCommandMethod } from "../../shared/protocol.js";

interface Sent {
  tabId: number;
  method: string;
  params: Record<string, unknown>;
}

const sent: Sent[] = [];
/** What Runtime.evaluate answers, and the profile's signed-in email. */
let pageValue: unknown = null;
let profile = "";

beforeAll(() => {
  (globalThis as { chrome?: unknown }).chrome = {
    debugger: {
      attach(_target: unknown, _version: string, cb: () => void): void {
        cb();
      },
      detach(_target: unknown, cb: () => void): void {
        cb();
      },
      onDetach: { addListener(): void {} },
      sendCommand(
        target: { tabId: number },
        method: string,
        params: Record<string, unknown>,
        cb: (result: unknown) => void,
      ): void {
        sent.push({ tabId: target.tabId, method, params });
        if (method === "Runtime.evaluate") cb({ result: { type: "object", value: pageValue } });
        else cb(method === "DOM.getDocument" ? { root: { nodeId: 1 } } : { nodeId: 3 });
      },
    },
    runtime: {},
    identity: {
      AccountStatus: { ANY: "ANY" },
      getProfileUserInfo: async () => ({ email: profile, id: "" }),
    },
    storage: { onChanged: { addListener(): void {} }, local: { get: async () => ({}) } },
    tabs: { sendMessage: async () => undefined },
  };
});

async function route(method: HostCommandMethod, params: Record<string, unknown>): Promise<unknown> {
  const { createCommandRouter } = await import("../command-router.js");
  const responses: unknown[] = [];
  const router = createCommandRouter({ sendResponse: (msg) => responses.push(msg) });
  await router.handle({ id: "cmd-1", kind: "command", method, params });
  return responses[0];
}

const keyEventsOn = (tabId: number) =>
  sent
    .filter((s) => s.tabId === tabId && s.method === "Input.dispatchKeyEvent")
    .map((s) => `${s.params.type}:${s.params.key}:${s.params.modifiers}`);

describe("command router: keyboard", () => {
  it("routes press_key to trusted key events on its tab", async () => {
    const res = await route("press_key", { tabId: 11, key: ["Shift+Tab", "Enter"] });
    expect(res).toEqual({ id: "cmd-1", kind: "response", ok: true, result: { ok: true, keyCount: 2 } });
    expect(keyEventsOn(11)).toEqual([
      "rawKeyDown:Shift:8",
      "rawKeyDown:Tab:8",
      "keyUp:Tab:8",
      "keyUp:Shift:0",
      "keyDown:Enter:0",
      "keyUp:Enter:0",
    ]);
  });

  it("routes type_text with its target focused first", async () => {
    const res = await route("type_text", { tabId: 12, text: "ok", selector: "#to" });
    expect(res).toEqual({
      id: "cmd-1",
      kind: "response",
      ok: true,
      result: { ok: true, characterCount: 2 },
    });
    const onTab = sent.filter((s) => s.tabId === 12).map((s) => s.method);
    expect(onTab.slice(0, 3)).toEqual(["DOM.getDocument", "DOM.querySelector", "DOM.focus"]);
    expect(keyEventsOn(12)).toEqual(["keyDown:o:0", "keyUp:o:0", "keyDown:k:0", "keyUp:k:0"]);
  });

  it("answers an unknown key with an error response and sends no key event", async () => {
    const res = await route("press_key", { tabId: 13, key: "Entr" });
    expect(res).toMatchObject({ id: "cmd-1", kind: "response", ok: false });
    expect((res as { error: { message: string } }).error.message).toMatch(/unknown key "Entr"/);
    expect(sent.some((s) => s.tabId === 13)).toBe(false);
  });
});

describe("command router: google_signin", () => {
  const chooser = (accounts: string[]) => ({
    href: "https://accounts.google.com/v3/signin/accountchooser",
    host: "accounts.google.com",
    path: "/v3/signin/accountchooser",
    heading: "Choose an account",
    accounts,
    passwordField: false,
    emailField: false,
    continueMarked: false,
  });

  it("looks for the profile's own account on the tab it was given", async () => {
    profile = "ops@example.com";
    pageValue = chooser(["marketing@example.com"]);
    const res = (await route("google_signin", { tabId: 21 })) as { ok: boolean; error: { code: string; message: string } };
    expect(res.ok).toBe(false);
    expect(res.error.code).toBe("google_signin_stopped");
    expect(res.error.message).toContain("not ops@example.com");
    expect(sent.some((s) => s.tabId === 21 && s.method === "Runtime.evaluate")).toBe(true);
    expect(sent.some((s) => s.tabId === 21 && s.method === "Input.dispatchMouseEvent")).toBe(false);
  });

  it("stops before reading the page when the profile has no account", async () => {
    profile = "";
    pageValue = chooser(["ops@example.com"]);
    const res = (await route("google_signin", { tabId: 22 })) as { ok: boolean; error: { code: string; message: string } };
    expect(res).toMatchObject({ ok: false, error: { code: "google_signin_stopped" } });
    expect(res.error.message).toMatch(/no_profile_account/);
    expect(sent.some((s) => s.tabId === 22)).toBe(false);
  });
});
