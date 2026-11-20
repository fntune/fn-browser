/**
 * fill_form: focus each target input, insert its value with Input.insertText,
 * move on. It does not clear the field first.
 *
 * Input.insertText inserts text the way an IME or emoji keyboard does: the page
 * gets trusted beforeinput/input events, but no keydown, keypress or keyup. A
 * handler that waits for a key (Enter to commit a chip, say) never fires, and a
 * "\n" in the value is not an Enter press.
 *
 * Human-pace hygiene: 80–250 ms between characters, with occasional 400-800 ms
 * "thinking" pauses between fields. Applied when humanPace is true.
 */

import { attachIfNeeded } from "./attach.js";
import { focusNode, resolveNodeId } from "./dom.js";
import { withTabMutex } from "./mutex.js";
import { send } from "./send.js";
import type { FillFormArgs, TabId } from "./types.js";

export interface FillFormResult {
  ok: true;
  fieldCount: number;
}

export async function fillForm(args: FillFormArgs): Promise<FillFormResult> {
  return withTabMutex(args.tabId, async () => {
    await attachIfNeeded(args.tabId);

    for (const field of args.fields) {
      const nodeId = await resolveNodeId(args.tabId, field, "fill_form field");
      await focusNode(args.tabId, nodeId);

      const values = Array.isArray(field.value) ? field.value : [field.value];
      for (const value of values) {
        if (args.humanPace) {
          await humanTypeText(args.tabId, value);
        } else {
          await send(args.tabId, "Input.insertText", { text: value });
        }
      }

      if (args.humanPace) {
        await sleep(400 + Math.random() * 400);
      }
    }

    return { ok: true, fieldCount: args.fields.length };
  });
}

async function humanTypeText(tabId: TabId, text: string): Promise<void> {
  for (const ch of text) {
    await send(tabId, "Input.insertText", { text: ch });
    // Per-character dwell: 80–250ms, with rare longer pauses (simulate thought).
    const dwell = 80 + Math.random() * 170;
    const pause = Math.random() < 0.05 ? 300 + Math.random() * 400 : 0;
    await sleep(dwell + pause);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
