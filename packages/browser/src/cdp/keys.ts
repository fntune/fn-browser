/**
 * Key definitions and combo parsing for press_key / type_text. Pure data and
 * functions with no chrome.* use, so the host can validate keys before it asks
 * for consent, and the extension can build the CDP events from the same table.
 *
 * Values follow the US layout: KeyboardEvent.key, KeyboardEvent.code and the
 * Windows virtual key code that CDP's Input.dispatchKeyEvent takes as
 * windowsVirtualKeyCode (the same table Puppeteer's keyboard uses).
 */

export type ModifierName = "Alt" | "Control" | "Meta" | "Shift";

/** Input.dispatchKeyEvent `modifiers` bits. */
export const MODIFIER_BITS: Readonly<Record<ModifierName, number>> = {
  Alt: 1,
  Control: 2,
  Meta: 4,
  Shift: 8,
};

export interface KeyDefinition {
  /** KeyboardEvent.key. */
  key: string;
  /** KeyboardEvent.code; empty for a character outside the US layout. */
  code: string;
  /** windowsVirtualKeyCode; 0 for a character outside the US layout. */
  keyCode: number;
  /** Text the key types, if any. */
  text?: string;
  /** key and text with Shift held, for keys Shift changes. */
  shiftKey?: string;
  /** KeyboardEvent.location: 1 for the left-hand modifier keys. */
  location?: number;
}

export interface KeyCombo {
  /** Modifiers in the order given; pressed in this order, released in reverse. */
  modifiers: ModifierName[];
  key: KeyDefinition;
}

const NAMED_KEYS: Readonly<Record<string, KeyDefinition>> = {
  Enter: { key: "Enter", code: "Enter", keyCode: 13, text: "\r" },
  Tab: { key: "Tab", code: "Tab", keyCode: 9 },
  Escape: { key: "Escape", code: "Escape", keyCode: 27 },
  Backspace: { key: "Backspace", code: "Backspace", keyCode: 8 },
  Delete: { key: "Delete", code: "Delete", keyCode: 46 },
  ArrowUp: { key: "ArrowUp", code: "ArrowUp", keyCode: 38 },
  ArrowDown: { key: "ArrowDown", code: "ArrowDown", keyCode: 40 },
  ArrowLeft: { key: "ArrowLeft", code: "ArrowLeft", keyCode: 37 },
  ArrowRight: { key: "ArrowRight", code: "ArrowRight", keyCode: 39 },
  Home: { key: "Home", code: "Home", keyCode: 36 },
  End: { key: "End", code: "End", keyCode: 35 },
  PageUp: { key: "PageUp", code: "PageUp", keyCode: 33 },
  PageDown: { key: "PageDown", code: "PageDown", keyCode: 34 },
  Space: { key: " ", code: "Space", keyCode: 32, text: " " },
  Shift: { key: "Shift", code: "ShiftLeft", keyCode: 16, location: 1 },
  Control: { key: "Control", code: "ControlLeft", keyCode: 17, location: 1 },
  Alt: { key: "Alt", code: "AltLeft", keyCode: 18, location: 1 },
  Meta: { key: "Meta", code: "MetaLeft", keyCode: 91, location: 1 },
};

/** The key each modifier presses when it goes down as part of a combo. */
export const MODIFIER_KEYS: Readonly<Record<ModifierName, KeyDefinition>> = {
  Alt: NAMED_KEYS.Alt,
  Control: NAMED_KEYS.Control,
  Meta: NAMED_KEYS.Meta,
  Shift: NAMED_KEYS.Shift,
};

/** Accepted spellings of the named keys, lower-cased; aliases point at a NAMED_KEYS entry. */
const NAMED_KEY_LOOKUP: ReadonlyMap<string, KeyDefinition> = new Map([
  ...Object.entries(NAMED_KEYS).map(([name, def]) => [name.toLowerCase(), def] as const),
  ...Object.entries({
    esc: "Escape",
    return: "Enter",
    del: "Delete",
    up: "ArrowUp",
    down: "ArrowDown",
    left: "ArrowLeft",
    right: "ArrowRight",
    ctrl: "Control",
    option: "Alt",
    cmd: "Meta",
    command: "Meta",
  }).map(([alias, name]) => [alias, NAMED_KEYS[name]] as const),
]);

const MODIFIER_LOOKUP: ReadonlyMap<string, ModifierName> = new Map([
  ["shift", "Shift"],
  ["control", "Control"],
  ["ctrl", "Control"],
  ["alt", "Alt"],
  ["option", "Alt"],
  ["meta", "Meta"],
  ["cmd", "Meta"],
  ["command", "Meta"],
]);

/** Every character the US layout types, unshifted and shifted. */
const CHARACTER_KEYS: ReadonlyMap<string, KeyDefinition> = buildCharacterKeys();

function buildCharacterKeys(): Map<string, KeyDefinition> {
  const keys = new Map<string, KeyDefinition>();
  for (let c = 65; c <= 90; c++) {
    const upper = String.fromCharCode(c);
    const lower = upper.toLowerCase();
    keys.set(lower, { key: lower, code: `Key${upper}`, keyCode: c, text: lower, shiftKey: upper });
    keys.set(upper, { key: upper, code: `Key${upper}`, keyCode: c, text: upper });
  }
  const shiftedDigits = ")!@#$%^&*(";
  for (let d = 0; d <= 9; d++) {
    const digit = String(d);
    const shifted = shiftedDigits.charAt(d);
    const base = { code: `Digit${digit}`, keyCode: 48 + d };
    keys.set(digit, { ...base, key: digit, text: digit, shiftKey: shifted });
    keys.set(shifted, { ...base, key: shifted, text: shifted });
  }
  const punctuation: ReadonlyArray<[string, string, string, number]> = [
    [";", ":", "Semicolon", 186],
    ["=", "+", "Equal", 187],
    [",", "<", "Comma", 188],
    ["-", "_", "Minus", 189],
    [".", ">", "Period", 190],
    ["/", "?", "Slash", 191],
    ["`", "~", "Backquote", 192],
    ["[", "{", "BracketLeft", 219],
    ["\\", "|", "Backslash", 220],
    ["]", "}", "BracketRight", 221],
    ["'", '"', "Quote", 222],
  ];
  for (const [plain, shifted, code, keyCode] of punctuation) {
    keys.set(plain, { key: plain, code, keyCode, text: plain, shiftKey: shifted });
    keys.set(shifted, { key: shifted, code, keyCode, text: shifted });
  }
  keys.set(" ", NAMED_KEYS.Space);
  return keys;
}

/**
 * The key one character types. A character outside the US layout (é, 中, an
 * emoji) gets an empty code and keyCode 0 but keeps its text, so Chrome still
 * fires keydown, keypress, input and keyup carrying it.
 */
export function keyForCharacter(character: string): KeyDefinition {
  if (character === "\n" || character === "\r") return NAMED_KEYS.Enter;
  if (character === "\t") return NAMED_KEYS.Tab;
  return CHARACTER_KEYS.get(character) ?? { key: character, code: "", keyCode: 0, text: character };
}

/** The keys type_text presses for `text`, one per character; "\r\n" is one Enter. */
export function keysForText(text: string): KeyDefinition[] {
  return [...text.replace(/\r\n/g, "\n")].map(keyForCharacter);
}

/**
 * Parse "Enter", "Shift+Tab", "Control+Shift+ArrowLeft" or "Meta+a". Named
 * keys and modifiers are case-insensitive; a single character stands for
 * itself, so "+" is the plus key and "Control++" is Control with plus.
 * Throws on an unknown or empty key and on an unknown or repeated modifier.
 */
export function parseKeyCombo(combo: string): KeyCombo {
  if (typeof combo !== "string" || combo.length === 0) {
    throw new Error("key must be a non-empty string such as 'Enter' or 'Shift+Tab'");
  }
  let keyToken: string;
  let modifierTokens: string[];
  if ([...combo].length === 1) {
    keyToken = combo;
    modifierTokens = [];
  } else if (combo.endsWith("++")) {
    keyToken = "+";
    modifierTokens = combo.slice(0, -2).split("+");
  } else {
    const parts = combo.split("+");
    keyToken = parts.pop() ?? "";
    modifierTokens = parts;
  }

  const modifiers: ModifierName[] = [];
  for (const token of modifierTokens) {
    const modifier = MODIFIER_LOOKUP.get(token.toLowerCase());
    if (!modifier) {
      throw new Error(
        `unknown modifier "${token}" in key "${combo}"; use Shift, Control, Alt or Meta`,
      );
    }
    if (modifiers.includes(modifier)) {
      throw new Error(`modifier ${modifier} appears twice in key "${combo}"`);
    }
    modifiers.push(modifier);
  }

  if (keyToken.length === 0) throw new Error(`key "${combo}" has no key after its modifiers`);
  const key =
    [...keyToken].length === 1 ? keyForCharacter(keyToken) : NAMED_KEY_LOOKUP.get(keyToken.toLowerCase());
  if (!key) {
    throw new Error(
      `unknown key "${keyToken}" in "${combo}"; use a single character or one of ${Object.keys(NAMED_KEYS).join(", ")}`,
    );
  }
  return { modifiers, key };
}
