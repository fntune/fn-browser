import { describe, expect, it } from "vitest";
import { policyToRehydrate } from "../use-global-policy.js";

describe("policyToRehydrate", () => {
  it("doesn't replace a policy the host already has", () => {
    // A stale `act` saved in another profile's panel must not undo Full access.
    expect(policyToRehydrate("act", "full_access")).toBeNull();
    expect(policyToRehydrate("ask", "act")).toBeNull();
  });

  it("restores a saved policy to a host with none", () => {
    expect(policyToRehydrate("act", null)).toBe("act");
  });

  it("never re-sends Full access", () => {
    expect(policyToRehydrate("full_access", null)).toBeNull();
  });

  it("sends nothing when nothing is saved", () => {
    expect(policyToRehydrate(null, null)).toBeNull();
  });
});
