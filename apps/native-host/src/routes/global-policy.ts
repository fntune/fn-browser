/** Global HITL override routes; destructive actions still prompt except under full_access. */

import { Hono } from "hono";
import type { McpServer } from "@fn-browser/browser/mcp";
import type { GlobalHitlMode } from "@fn-browser/browser/cdp";
import type { AppEnv } from "../auth/capabilities.js";
import { LOCAL_PRINCIPAL } from "../auth/middleware.js";

export const VALID_POLICIES: ReadonlySet<GlobalHitlMode> = new Set<GlobalHitlMode>([
  "ask",
  "follow_plan",
  "act",
  "full_access",
]);

export type GlobalPolicyEnvOutcome =
  | { applied: GlobalHitlMode }
  | { ignored: string }
  | null;

/** Seed global policy from FN_BROWSER_GLOBAL_POLICY for unattended runs. */
export function applyGlobalPolicyFromEnv(
  server: McpServer,
  env: Record<string, string | undefined> = process.env,
): GlobalPolicyEnvOutcome {
  const raw = env.FN_BROWSER_GLOBAL_POLICY;
  if (!raw) return null;
  if (!VALID_POLICIES.has(raw as GlobalHitlMode)) return { ignored: raw };
  server.policy.setGlobalPolicy(raw as GlobalHitlMode);
  return { applied: raw as GlobalHitlMode };
}

export function createGlobalPolicyRouter(
  server: McpServer,
  onChange?: (policy: GlobalHitlMode | null, principalId: string, previous: GlobalHitlMode | null) => void,
  /** When env-pinned, runtime writes are refused (side panel can't clobber). */
  envLocked = false,
): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.get("/", (c) => {
    return c.json({ policy: server.policy.getGlobalPolicy(), ...(envLocked ? { locked: true } : {}) });
  });

  app.post("/", async (c) => {
    // policy.write required for remote callers; local admin passes.
    const principal = c.get("principal") ?? LOCAL_PRINCIPAL;
    if (!principal.capabilities.has("policy.write")) {
      return c.json({ error: "forbidden", required: "policy.write" }, 403);
    }
    // Env-pinned — no-op write, return authoritative value.
    if (envLocked) {
      return c.json({ policy: server.policy.getGlobalPolicy(), locked: true });
    }
    const body = (await c.req.json().catch(() => null)) as
      | { policy?: string | null }
      | null;
    if (!body || !("policy" in body)) {
      return c.json({ error: "body must include { policy: <mode|null> }" }, 400);
    }
    const raw = body.policy;
    if (raw !== null && !VALID_POLICIES.has(raw as GlobalHitlMode)) {
      return c.json(
        {
          error: `policy must be null or one of ${[...VALID_POLICIES].join(", ")}`,
        },
        400,
      );
    }
    // Full access also skips local-only prompts, so a remote operator can't be the one to enable it.
    if (raw === "full_access" && principal !== LOCAL_PRINCIPAL) {
      return c.json(
        { error: "local_only", message: "Full access can only be turned on by the local user." },
        403,
      );
    }
    const previous = server.policy.getGlobalPolicy();
    const next = (raw ?? null) as GlobalHitlMode | null;
    server.policy.setGlobalPolicy(next);
    onChange?.(next, principal.id, previous);
    return c.json({ policy: server.policy.getGlobalPolicy() });
  });

  return app;
}
