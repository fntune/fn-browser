/**
 * press_key / type_text: trusted keyboard input via CDP Input.dispatchKeyEvent.
 *
 * Each key is a keyDown and a keyUp event, so the page gets keydown, keypress
 * (for a key that types a character), input and keyup with isTrusted=true, the
 * same as hardware. fill_form's Input.insertText sends none of the key events.
 * A key that types text is sent as "keyDown" with that text; any other key
 * (Tab, Escape, the arrows, a modifier) as "rawKeyDown" without text.
 *
 * Combos ("Shift+Tab", "Meta+a"): each modifier goes down as its own key event
 * before the key and comes up after it in reverse order, and every event
 * carries the held modifiers' bits. Holding Control, Alt or Meta drops the
 * key's text, so Control+a types nothing; Shift turns a into A.
 *
 * macOS: Chrome runs editing shortcuts such as Cmd+A from the OS, not from the
 * key event, so a synthesized Meta+a fires the events but selects nothing. On
 * a Mac, Meta+a, Meta+z and Meta+Shift+z also carry the matching editing
 * command (selectAll, undo, redo). The clipboard shortcuts are left out on
 * purpose: they would read or overwrite the user's own clipboard.
 *
 * The keys go to the element that has focus in the page; pass a selector or
 * ref to focus one first (DOM.focus).
 */

import { attachIfNeeded } from "./attach.js";
import { focusNode, resolveNodeId } from "./dom.js";
import {
  type KeyCombo,
  type KeyDefinition,
  keysForText,
  MODIFIER_BITS,
  MODIFIER_KEYS,
  type ModifierName,
  parseKeyCombo,
} from "./keys.js";
import { withTabMutex } from "./mutex.js";
import { send } from "./send.js";
import type { PressKeyArgs, TabId, TypeTextArgs } from "./types.js";

export interface PressKeyResult {
  ok: true;
  keyCount: number;
}

export interface TypeTextResult {
  ok: true;
  characterCount: number;
}

const SHIFT = MODIFIER_BITS.Shift;

/** Editing commands Chrome on macOS needs alongside a synthesized shortcut. */
const MAC_EDITING_COMMANDS: ReadonlyMap<string, string> = new Map([
  [`${MODIFIER_BITS.Meta}:KeyA`, "selectAll"],
  [`${MODIFIER_BITS.Meta}:KeyZ`, "undo"],
  [`${MODIFIER_BITS.Meta | SHIFT}:KeyZ`, "redo"],
]);

export async function pressKey(args: PressKeyArgs): Promise<PressKeyResult> {
  // Parse every combo before the first event, so a bad one presses nothing.
  const combos = (Array.isArray(args.key) ? args.key : [args.key]).map(parseKeyCombo);
  return withTabMutex(args.tabId, async () => {
    await attachIfNeeded(args.tabId);
    await focusTarget(args.tabId, args);
    const mac = isMacPlatform();
    for (const combo of combos) {
      await pressCombo(args.tabId, combo, mac);
    }
    return { ok: true, keyCount: combos.length };
  });
}

export async function typeText(args: TypeTextArgs): Promise<TypeTextResult> {
  const keys = keysForText(args.text);
  return withTabMutex(args.tabId, async () => {
    await attachIfNeeded(args.tabId);
    await focusTarget(args.tabId, args);
    for (const [index, def] of keys.entries()) {
      if (args.humanPace && index > 0) await sleep(humanDwellMs());
      await keyDown(args.tabId, def, 0, def.key, def.text);
      await keyUp(args.tabId, def, 0);
    }
    return { ok: true, characterCount: keys.length };
  });
}

async function focusTarget(
  tabId: TabId,
  target: { selector?: string; ref?: string },
): Promise<void> {
  if (!target.selector && !target.ref) return;
  const nodeId = await resolveNodeId(tabId, target);
  await focusNode(tabId, nodeId);
}

async function pressCombo(tabId: TabId, combo: KeyCombo, mac: boolean): Promise<void> {
  let bits = 0;
  const held: ModifierName[] = [];
  try {
    for (const modifier of combo.modifiers) {
      bits |= MODIFIER_BITS[modifier];
      held.push(modifier);
      await keyDown(tabId, MODIFIER_KEYS[modifier], bits, modifier, undefined);
    }
    const { key: def } = combo;
    const shifted = bits & SHIFT ? def.shiftKey : undefined;
    const key = shifted ?? def.key;
    // Control, Alt or Meta held: the shortcut types nothing.
    const text = bits & ~SHIFT ? undefined : (shifted ?? def.text);
    const command = mac ? MAC_EDITING_COMMANDS.get(`${bits}:${def.code}`) : undefined;
    await keyDown(tabId, def, bits, key, text, command);
    await keyUp(tabId, def, bits, key);
  } catch (err) {
    // Release whatever went down; the original error is the one to surface.
    await releaseModifiers(tabId, held, bits, true);
    throw err;
  }
  await releaseModifiers(tabId, held, bits, false);
}

async function releaseModifiers(
  tabId: TabId,
  held: readonly ModifierName[],
  bits: number,
  bestEffort: boolean,
): Promise<void> {
  let remaining = bits;
  for (const modifier of [...held].reverse()) {
    remaining &= ~MODIFIER_BITS[modifier];
    const up = keyUp(tabId, MODIFIER_KEYS[modifier], remaining);
    if (bestEffort) await up.catch(() => undefined);
    else await up;
  }
}

async function keyDown(
  tabId: TabId,
  def: KeyDefinition,
  modifiers: number,
  key: string,
  text: string | undefined,
  command?: string,
): Promise<void> {
  await send(tabId, "Input.dispatchKeyEvent", {
    type: text ? "keyDown" : "rawKeyDown",
    modifiers,
    key,
    code: def.code,
    windowsVirtualKeyCode: def.keyCode,
    ...(text ? { text, unmodifiedText: text } : {}),
    ...(def.location !== undefined ? { location: def.location } : {}),
    ...(command ? { commands: [command] } : {}),
  });
}

async function keyUp(
  tabId: TabId,
  def: KeyDefinition,
  modifiers: number,
  key: string = def.key,
): Promise<void> {
  await send(tabId, "Input.dispatchKeyEvent", {
    type: "keyUp",
    modifiers,
    key,
    code: def.code,
    windowsVirtualKeyCode: def.keyCode,
    ...(def.location !== undefined ? { location: def.location } : {}),
  });
}

/** True when the browser runs on macOS (read in the extension's service worker). */
function isMacPlatform(): boolean {
  const userAgent = (globalThis as { navigator?: { userAgent?: string } }).navigator?.userAgent;
  return typeof userAgent === "string" && userAgent.includes("Mac");
}

/** 80–250 ms between keys, with a rare longer pause, as fill_form's human_pace. */
function humanDwellMs(): number {
  const dwell = 80 + Math.random() * 170;
  return Math.random() < 0.05 ? dwell + 300 + Math.random() * 400 : dwell;
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
