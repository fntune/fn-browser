/**
 * press_key / type_text: the CDP key events they send, checked against a fake
 * chrome.debugger. No browser runs here, so these pin the event shapes; whether
 * a given page acts on them is a live check.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { __resetAttachStateForTests } from "../cdp/attach.js";
import { pressKey, typeText } from "../cdp/keyboard.js";
import { keysForText, parseKeyCombo } from "../cdp/keys.js";
import { __resetMutexStateForTests } from "../cdp/mutex.js";
import type { TabId } from "../cdp/types.js";

const TAB = 7 as unknown as TabId;
const MAC_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/142.0";
const LINUX_UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/142.0";

interface Call {
  method: string;
  params: Record<string, unknown>;
}

function installFakeChrome(failOn?: (call: Call) => boolean): Call[] {
  const calls: Call[] = [];
  const runtime: { lastError?: { message: string } } = {};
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
        _target: unknown,
        method: string,
        params: Record<string, unknown>,
        cb: (result: unknown) => void,
      ): void {
        const call = { method, params };
        calls.push(call);
        if (failOn?.(call)) runtime.lastError = { message: "boom" };
        cb(responseFor(method));
        runtime.lastError = undefined;
      },
    },
    runtime,
  };
  return calls;
}

function responseFor(method: string): unknown {
  if (method === "DOM.getDocument") return { root: { nodeId: 1 } };
  if (method === "DOM.querySelector") return { nodeId: 42 };
  if (method === "DOM.pushNodesByBackendIdsToFrontend") return { nodeIds: [9] };
  return {};
}

const keyEvents = (calls: Call[]) =>
  calls.filter((c) => c.method === "Input.dispatchKeyEvent").map((c) => c.params);

const ENTER_DOWN = {
  type: "keyDown",
  modifiers: 0,
  key: "Enter",
  code: "Enter",
  windowsVirtualKeyCode: 13,
  text: "\r",
  unmodifiedText: "\r",
};
const ENTER_UP = { type: "keyUp", modifiers: 0, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 };

beforeEach(() => {
  __resetAttachStateForTests();
  __resetMutexStateForTests();
  vi.stubGlobal("navigator", { userAgent: LINUX_UA });
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete (globalThis as { chrome?: unknown }).chrome;
});

describe("parseKeyCombo", () => {
  it.each([
    ["Enter", [], "Enter"],
    ["shift+tab", ["Shift"], "Tab"],
    ["Ctrl+Shift+ArrowLeft", ["Control", "Shift"], "ArrowLeft"],
    ["Meta+a", ["Meta"], "a"],
    ["Cmd+A", ["Meta"], "A"],
    ["esc", [], "Escape"],
    ["Space", [], " "],
    ["+", [], "+"],
    ["Control++", ["Control"], "+"],
    ["é", [], "é"],
  ])("parses %j", (combo, modifiers, key) => {
    const parsed = parseKeyCombo(combo);
    expect(parsed.modifiers).toEqual(modifiers);
    expect(parsed.key.key).toBe(key);
  });

  it.each(["", "Entr", "Hyper+a", "Shift+", "Shift+Shift+a"])("rejects %j", (combo) => {
    expect(() => parseKeyCombo(combo)).toThrow();
  });
});

describe("keysForText", () => {
  it("maps \\n and \\r\\n to one Enter and \\t to Tab", () => {
    expect(keysForText("a\tB\r\nc\n").map((k) => k.key)).toEqual(["a", "Tab", "B", "Enter", "c", "Enter"]);
  });

  it("sends a character outside the US layout as its text with keyCode 0", () => {
    expect(keysForText("é")).toEqual([{ key: "é", code: "", keyCode: 0, text: "é" }]);
  });
});

describe("pressKey", () => {
  it("presses Enter as a keyDown carrying \\r, then a keyUp", async () => {
    const calls = installFakeChrome();
    const r = await pressKey({ tabId: TAB, key: "Enter" });
    expect(r).toEqual({ ok: true, keyCount: 1 });
    expect(keyEvents(calls)).toEqual([ENTER_DOWN, ENTER_UP]);
  });

  it("sends a key that types nothing as rawKeyDown without text", async () => {
    const calls = installFakeChrome();
    await pressKey({ tabId: TAB, key: "Escape" });
    expect(keyEvents(calls)).toEqual([
      { type: "rawKeyDown", modifiers: 0, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 },
      { type: "keyUp", modifiers: 0, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 },
    ]);
  });

  it("holds Shift around Tab and releases it last", async () => {
    const calls = installFakeChrome();
    await pressKey({ tabId: TAB, key: "Shift+Tab" });
    const shift = { key: "Shift", code: "ShiftLeft", windowsVirtualKeyCode: 16, location: 1 };
    const tab = { key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 };
    expect(keyEvents(calls)).toEqual([
      { type: "rawKeyDown", modifiers: 8, ...shift },
      { type: "rawKeyDown", modifiers: 8, ...tab },
      { type: "keyUp", modifiers: 8, ...tab },
      { type: "keyUp", modifiers: 0, ...shift },
    ]);
  });

  it("types the shifted character under Shift", async () => {
    const calls = installFakeChrome();
    await pressKey({ tabId: TAB, key: "Shift+a" });
    expect(keyEvents(calls)[1]).toMatchObject({ type: "keyDown", key: "A", code: "KeyA", text: "A", modifiers: 8 });
  });

  it("types nothing while Control is held", async () => {
    const calls = installFakeChrome();
    await pressKey({ tabId: TAB, key: "Control+a" });
    const down = keyEvents(calls)[1];
    expect(down).toMatchObject({ type: "rawKeyDown", key: "a", code: "KeyA", modifiers: 2 });
    expect(down).not.toHaveProperty("text");
  });

  it.each([
    ["Meta+a", "selectAll"],
    ["Meta+z", "undo"],
    ["Meta+Shift+z", "redo"],
  ])("adds the macOS editing command for %s on a Mac", async (combo, command) => {
    vi.stubGlobal("navigator", { userAgent: MAC_UA });
    const calls = installFakeChrome();
    await pressKey({ tabId: TAB, key: combo });
    const mainDown = keyEvents(calls).find((e) => e.code === "KeyA" || e.code === "KeyZ");
    expect(mainDown).toMatchObject({ commands: [command] });
  });

  it("sends no editing command off macOS, nor for clipboard shortcuts on a Mac", async () => {
    let calls = installFakeChrome();
    await pressKey({ tabId: TAB, key: "Meta+a" });
    expect(keyEvents(calls).some((e) => "commands" in e)).toBe(false);

    vi.stubGlobal("navigator", { userAgent: MAC_UA });
    calls = installFakeChrome();
    await pressKey({ tabId: TAB, key: ["Meta+c", "Meta+v"] });
    expect(keyEvents(calls).some((e) => "commands" in e)).toBe(false);
  });

  it("presses an array of keys in order", async () => {
    const calls = installFakeChrome();
    const r = await pressKey({ tabId: TAB, key: ["ArrowDown", "ArrowDown", "Enter"] });
    expect(r.keyCount).toBe(3);
    expect(keyEvents(calls).map((e) => `${e.type}:${e.key}`)).toEqual([
      "rawKeyDown:ArrowDown",
      "keyUp:ArrowDown",
      "rawKeyDown:ArrowDown",
      "keyUp:ArrowDown",
      "keyDown:Enter",
      "keyUp:Enter",
    ]);
  });

  it("focuses the selector's element before the first key", async () => {
    const calls = installFakeChrome();
    await pressKey({ tabId: TAB, key: "Enter", selector: "input.chips" });
    expect(calls.map((c) => c.method)).toEqual([
      "DOM.getDocument",
      "DOM.querySelector",
      "DOM.focus",
      "Input.dispatchKeyEvent",
      "Input.dispatchKeyEvent",
    ]);
    expect(calls[1]?.params).toMatchObject({ selector: "input.chips" });
    expect(calls[2]?.params).toEqual({ nodeId: 42 });
  });

  it("rejects a bad key in an array before sending anything", async () => {
    const calls = installFakeChrome();
    await expect(pressKey({ tabId: TAB, key: ["Tab", "Entr"] })).rejects.toThrow(/unknown key "Entr"/);
    expect(calls).toHaveLength(0);
  });

  it("releases held modifiers when the key event fails, and surfaces that error", async () => {
    const calls = installFakeChrome((c) => c.params.key === "Tab" && c.params.type === "rawKeyDown");
    await expect(pressKey({ tabId: TAB, key: "Shift+Tab" })).rejects.toThrow(/boom/);
    expect(keyEvents(calls).at(-1)).toMatchObject({ type: "keyUp", key: "Shift", modifiers: 0 });
  });

  it("surfaces a failed modifier release when the key itself went through", async () => {
    installFakeChrome((c) => c.params.key === "Shift" && c.params.type === "keyUp");
    await expect(pressKey({ tabId: TAB, key: "Shift+Tab" })).rejects.toThrow(/boom/);
  });
});

describe("typeText", () => {
  it("sends a keyDown with text and a keyUp for every character", async () => {
    const calls = installFakeChrome();
    const r = await typeText({ tabId: TAB, text: "Hi\n" });
    expect(r).toEqual({ ok: true, characterCount: 3 });
    expect(keyEvents(calls)).toEqual([
      { type: "keyDown", modifiers: 0, key: "H", code: "KeyH", windowsVirtualKeyCode: 72, text: "H", unmodifiedText: "H" },
      { type: "keyUp", modifiers: 0, key: "H", code: "KeyH", windowsVirtualKeyCode: 72 },
      { type: "keyDown", modifiers: 0, key: "i", code: "KeyI", windowsVirtualKeyCode: 73, text: "i", unmodifiedText: "i" },
      { type: "keyUp", modifiers: 0, key: "i", code: "KeyI", windowsVirtualKeyCode: 73 },
      ENTER_DOWN,
      ENTER_UP,
    ]);
  });

  it("types shifted symbols and non-layout characters without pressing Shift", async () => {
    const calls = installFakeChrome();
    await typeText({ tabId: TAB, text: "@é" });
    const downs = keyEvents(calls).filter((e) => e.type === "keyDown");
    expect(downs).toEqual([
      { type: "keyDown", modifiers: 0, key: "@", code: "Digit2", windowsVirtualKeyCode: 50, text: "@", unmodifiedText: "@" },
      { type: "keyDown", modifiers: 0, key: "é", code: "", windowsVirtualKeyCode: 0, text: "é", unmodifiedText: "é" },
    ]);
  });

  it("focuses the ref's element first", async () => {
    const calls = installFakeChrome();
    await typeText({ tabId: TAB, text: "x", ref: "ax-123" });
    expect(calls.slice(0, 2)).toEqual([
      { method: "DOM.pushNodesByBackendIdsToFrontend", params: { backendNodeIds: [123] } },
      { method: "DOM.focus", params: { nodeId: 9 } },
    ]);
  });

  it("never falls back to Input.insertText", async () => {
    const calls = installFakeChrome();
    await typeText({ tabId: TAB, text: "a b\tc" });
    expect(calls.some((c) => c.method === "Input.insertText")).toBe(false);
  });
});
