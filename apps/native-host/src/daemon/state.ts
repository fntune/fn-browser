/**
 * Minimal durable daemon state under `~/.fn-browser/state/`.
 *
 * Scope: the global HITL policy, so a panel/HTTP-set policy survives a daemon
 * restart. Live session/tab-group bindings are intentionally NOT persisted —
 * they reconcile when the extension reconnects (the deferred recovery hook), so
 * persisting them here would just record stale ids.
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import type { GlobalHitlMode } from "@fn-browser/browser/cdp";

interface PolicyState {
  globalPolicy: GlobalHitlMode | null;
}

function stateFile(): string {
  const home = process.env.HOME ?? homedir();
  return join(home, ".fn-browser", "state", "policy.json");
}

function isGlobalHitlMode(value: unknown): value is GlobalHitlMode {
  return value === "ask" || value === "act" || value === "follow_plan" || value === "full_access";
}

export function loadPersistedGlobalPolicy(): GlobalHitlMode | null {
  try {
    const parsed = JSON.parse(readFileSync(stateFile(), "utf8")) as Partial<PolicyState>;
    return isGlobalHitlMode(parsed.globalPolicy) ? parsed.globalPolicy : null;
  } catch {
    // Missing/unreadable/corrupt state file → no persisted policy.
    return null;
  }
}

export function persistGlobalPolicy(policy: GlobalHitlMode | null): void {
  try {
    const file = stateFile();
    mkdirSync(dirname(file), { recursive: true });
    const state: PolicyState = { globalPolicy: policy };
    writeFileSync(file, `${JSON.stringify(state)}\n`);
  } catch (err) {
    console.error("[daemon-state] failed to persist global policy:", err);
  }
}
