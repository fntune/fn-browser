/**
 * DOM-domain CDP helpers used by multiple primitives.
 *
 * querySelectorNodeId resolves a CSS selector down to a CDP nodeId by calling
 * DOM.getDocument (piercing shadow roots) + DOM.querySelector. Returns undefined
 * when the element doesn't exist so callers can surface element_not_found.
 *
 * resolveNodeId does the same for a selector or an observe() ref and throws
 * element_not_found itself.
 */

import { refToBackendNodeId } from "./observe.js";
import { send } from "./send.js";
import { browserError, type TabId } from "./types.js";

/** An element addressed by CSS selector or by a ref from observe(). */
export interface ElementTarget {
  selector?: string;
  ref?: string;
}

interface GetDocumentResult {
  root: { nodeId: number };
}

interface QuerySelectorResult {
  nodeId: number; // 0 if not found
}

export async function querySelectorNodeId(
  tabId: TabId,
  selector: string,
): Promise<number | undefined> {
  const { root } = await send<GetDocumentResult>(tabId, "DOM.getDocument", {
    depth: -1,
    pierce: true,
  });
  const { nodeId } = await send<QuerySelectorResult>(tabId, "DOM.querySelector", {
    nodeId: root.nodeId,
    selector,
  });
  return nodeId === 0 ? undefined : nodeId;
}

interface DescribeNodeResult {
  node: {
    nodeName: string;
    attributes?: string[];
  };
}

export async function describeNode(
  tabId: TabId,
  nodeId: number,
): Promise<DescribeNodeResult["node"]> {
  const { node } = await send<DescribeNodeResult>(tabId, "DOM.describeNode", {
    nodeId,
  });
  return node;
}

export async function focusNode(tabId: TabId, nodeId: number): Promise<void> {
  await send(tabId, "DOM.focus", { nodeId });
}

/**
 * Resolve a selector or observe() ref to a CDP nodeId; a ref wins when both are
 * given. Throws element_not_found when nothing matches. `label` names the
 * caller in the error thrown when neither is given.
 */
export async function resolveNodeId(
  tabId: TabId,
  target: ElementTarget,
  label = "element target",
): Promise<number> {
  if (target.ref) {
    const backendNodeId = refToBackendNodeId(target.ref);
    if (backendNodeId === undefined) throwNotFound(target.ref);
    // Convert backendNodeId -> nodeId via DOM.pushNodesByBackendIdsToFrontend.
    const { nodeIds } = await send<{ nodeIds: number[] }>(
      tabId,
      "DOM.pushNodesByBackendIdsToFrontend",
      { backendNodeIds: [backendNodeId] },
    );
    const [nodeId] = nodeIds;
    if (!nodeId) throwNotFound(target.ref);
    return nodeId;
  }
  if (target.selector) {
    const nodeId = await querySelectorNodeId(tabId, target.selector);
    if (nodeId === undefined) throwNotFound(target.selector);
    return nodeId;
  }
  throw new Error(`${label} requires selector or ref`);
}

function throwNotFound(selector: string): never {
  const err = browserError("element_not_found", {
    selector,
    message: `element ${selector} not found`,
  });
  const e = new Error(err.message);
  (e as Error & { browserError: typeof err }).browserError = err;
  throw e;
}
