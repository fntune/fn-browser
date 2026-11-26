/**
 * Tool catalog: typed schemas + permission class per tool. Independent of the
 * MCP server transport — used both by createBrowserMcpServer (native-host) and
 * by any future test-time stub.
 *
 * Tool method names have no redundant prefixes; they're scoped by the MCP
 * server name (`fn-browser`) which already disambiguates.
 */

export type PermissionClass = "read" | "write" | "destructive" | "meta";

export interface ToolSchema {
  name: string;
  description: string;
  permission: PermissionClass;
  /** JSON schema (draft-07-ish) for inputs. Enforced by MCP client. */
  inputSchema: Record<string, unknown>;
}

const schemaObject = (
  properties: Record<string, unknown>,
  required: string[] = [],
): Record<string, unknown> => ({
  type: "object",
  additionalProperties: false,
  properties,
  required,
});

const string = { type: "string" } as const;
const number = { type: "number" } as const;
const boolean = { type: "boolean" } as const;
const sessionIdArg = {
  type: "string",
  description:
    "Session id returned by start. Programmatic clients may also send X-Session-Id.",
} as const;

// tabId is a branded number at the type-system layer; at the JSON schema layer
// it's just number.
const tabIdArg = number;

export const TOOLS: readonly ToolSchema[] = [
  // Sessions
  {
    name: "start",
    description:
      "Create a session and its Chrome tab group. Returns sessionId and tab group info. Pass sessionId on subsequent session-aware MCP calls, or send it as X-Session-Id from programmatic clients. A session drives one browser (Chrome profile): pass browser (an id or label from list_browsers) to choose; omitted, it uses the most recently focused one.",
    permission: "meta",
    inputSchema: schemaObject({
      name: string,
      color: string,
      browser: string,
    }),
  },
  {
    name: "end",
    description:
      "Release a session. on_tabs='leave' (default) keeps the tabs but dissolves the group; 'close' closes the tabs.",
    permission: "meta",
    inputSchema: schemaObject({
      sessionId: sessionIdArg,
      on_tabs: { type: "string", enum: ["leave", "close"] },
    }),
  },
  {
    name: "info",
    description: "Return current session metadata + active runs + rate counters.",
    permission: "meta",
    inputSchema: schemaObject({ sessionId: sessionIdArg }),
  },
  {
    name: "list_sessions",
    description: "List all active sessions across all callers. Consent-gated.",
    permission: "meta",
    inputSchema: schemaObject({}),
  },

  // Tabs
  {
    name: "list_tabs",
    description:
      "List tabs owned by the caller's session by default. scope='all' includes tabs from other sessions plus user tabs across every connected browser, each tagged with its browser id (consent-gated).",
    permission: "read",
    inputSchema: schemaObject({
      sessionId: sessionIdArg,
      scope: { type: "string", enum: ["session", "all"] },
    }),
  },
  {
    name: "create_tab",
    description:
      "Open a new tab auto-assigned to the caller's session tab group. Returns tab info.",
    permission: "write",
    inputSchema: schemaObject(
      {
        sessionId: sessionIdArg,
        url: string,
        active: boolean,
      },
      ["url"],
    ),
  },
  {
    name: "adopt_tab",
    description:
      "Move an existing tab (owned by 'user' or another session) into the caller's session group. Consent-gated.",
    permission: "write",
    inputSchema: schemaObject({ sessionId: sessionIdArg, tabId: tabIdArg }, ["tabId"]),
  },

  // Navigation & content
  {
    name: "navigate",
    description: "Navigate a tab to a URL and wait for load.",
    permission: "write",
    inputSchema: schemaObject(
      {
        sessionId: sessionIdArg,
        tabId: tabIdArg,
        url: string,
        waitUntil: { type: "string", enum: ["load", "domcontentloaded", "networkidle"] },
        timeoutMs: number,
      },
      ["tabId", "url"],
    ),
  },
  {
    name: "read_page",
    description: "Return the full outerHTML of the page + url + title.",
    permission: "read",
    inputSchema: schemaObject({ sessionId: sessionIdArg, tabId: tabIdArg }, ["tabId"]),
  },
  {
    name: "get_page_text",
    description:
      "Return document.body.innerText of the page. Cheaper than read_page for token budget.",
    permission: "read",
    inputSchema: schemaObject({ sessionId: sessionIdArg, tabId: tabIdArg }, ["tabId"]),
  },
  {
    name: "screenshot",
    description:
      "Capture a PNG screenshot. Saves to ~/.fn-browser/screenshots/<date>/ and returns {path, fileUrl, bytes} plus an optional inline MCP image block. Pass inline:false to skip inline vision payload; path is always returned. full_page captures beyond the viewport.",
    permission: "read",
    inputSchema: schemaObject({
      sessionId: sessionIdArg,
      tabId: tabIdArg,
      full_page: boolean,
      clip: schemaObject({ x: number, y: number, width: number, height: number }),
      inline: boolean,
    }),
  },

  // Interaction
  {
    name: "find",
    description:
      "Resolve a CSS selector to a short DOM summary (nodeName + a few attributes) without fetching outerHTML.",
    permission: "read",
    inputSchema: schemaObject(
      { sessionId: sessionIdArg, tabId: tabIdArg, selector: string },
      ["tabId", "selector"],
    ),
  },
  {
    name: "observe",
    description:
      "Return compact a11y-tree `ref` handles matching a natural-language query. scope='interactive' (default) or 'all'. Use refs in subsequent click/fill_form/upload_file calls.",
    permission: "read",
    inputSchema: schemaObject(
      {
        sessionId: sessionIdArg,
        tabId: tabIdArg,
        query: string,
        scope: { type: "string", enum: ["all", "interactive"] },
      },
      ["tabId", "query"],
    ),
  },
  {
    name: "click",
    description:
      "Click an element by selector or ref. Set destructive=true for actions that send/submit/pay/post — routes through the consent queue. human_pace=true uses Bézier-jittered paths.",
    permission: "write",
    inputSchema: schemaObject(
      {
        sessionId: sessionIdArg,
        tabId: tabIdArg,
        selector: string,
        ref: string,
        destructive: boolean,
        human_pace: boolean,
        reason: string,
      },
      ["tabId"],
    ),
  },
  {
    name: "fill_form",
    description:
      "Fill multiple fields in one call. Each field has selector|ref and value. Values are inserted with Input.insertText: the page gets input events but no key events, and a field is not cleared first. Use press_key or type_text when the page acts on keys (Enter to add a chip, say).",
    permission: "write",
    inputSchema: schemaObject(
      {
        sessionId: sessionIdArg,
        tabId: tabIdArg,
        fields: {
          type: "array",
          items: schemaObject(
            {
              selector: string,
              ref: string,
              value: {
                anyOf: [string, { type: "array", items: string }],
              },
            },
            ["value"],
          ),
        },
        destructive: boolean,
        human_pace: boolean,
      },
      ["tabId", "fields"],
    ),
  },
  {
    name: "press_key",
    description:
      "Press a key or key combo with trusted key events (keydown, keypress when the key types a character, keyup): 'Enter', 'Tab', 'Escape', 'Backspace', 'Delete', 'ArrowDown', 'Home', 'PageDown', 'Space', a single character, or a combo such as 'Shift+Tab' or 'Meta+a'. Modifiers: Shift, Control (Ctrl), Alt (Option), Meta (Cmd). Pass an array to press several in order. With selector or ref the element is focused first; otherwise keys go to the focused element. Set destructive=true when the key sends or submits (Enter on a form): routes through the consent queue.",
    permission: "write",
    inputSchema: schemaObject(
      {
        sessionId: sessionIdArg,
        tabId: tabIdArg,
        key: {
          anyOf: [string, { type: "array", items: string, minItems: 1 }],
        },
        selector: string,
        ref: string,
        destructive: boolean,
        reason: string,
      },
      ["tabId", "key"],
    ),
  },
  {
    name: "type_text",
    description:
      "Type text one character at a time with trusted key events: keydown, keypress, input and keyup for every character, where fill_form inserts text with no key events. '\\n' presses Enter and '\\t' presses Tab. With selector or ref the element is focused first; otherwise text goes to the focused element. Nothing is cleared first. human_pace=true spaces keys 80–250 ms apart (long text can then outrun the 60 s call budget). destructive=true routes through the consent queue.",
    permission: "write",
    inputSchema: schemaObject(
      {
        sessionId: sessionIdArg,
        tabId: tabIdArg,
        text: string,
        selector: string,
        ref: string,
        human_pace: boolean,
        destructive: boolean,
        reason: string,
      },
      ["tabId", "text"],
    ),
  },
  {
    name: "upload_file",
    description:
      "Upload a local file to an <input type=file> via CDP DOM.setFileInputFiles. Bypasses page CSP. Fires a trusted change event.",
    permission: "write",
    inputSchema: schemaObject(
      {
        sessionId: sessionIdArg,
        tabId: tabIdArg,
        selector: string,
        ref: string,
        path: string,
      },
      ["tabId", "path"],
    ),
  },

  {
    name: "google_signin",
    description:
      "Finish a Google sign-in in a tab that is on accounts.google.com (or about to be), with this Chrome profile's own account: the email list_browsers labels the profile with. Picks that account on the account chooser and presses Continue on the sign-in confirmation, then waits until Google sends the tab back to the site, and returns the final url and the steps taken. It never types a password or a code and never picks another account: it fails with google_signin_stopped when Google asks for a password or verification, when the account is not offered or not signed in, and on any other OAuth page (a consent screen asking for more access, an unverified-app warning, an error). timeoutMs defaults to 30000, at most 50000.",
    permission: "write",
    inputSchema: schemaObject(
      {
        sessionId: sessionIdArg,
        tabId: tabIdArg,
        timeoutMs: number,
      },
      ["tabId"],
    ),
  },

  // Scripting & monitoring
  {
    name: "evaluate_js",
    description:
      "Run a JS expression in the page context. Returns JSON result. destructive=true routes through consent.",
    permission: "destructive",
    inputSchema: schemaObject(
      {
        sessionId: sessionIdArg,
        tabId: tabIdArg,
        expression: string,
        destructive: boolean,
        await_promise: boolean,
      },
      ["tabId", "expression"],
    ),
  },
  {
    name: "read_console",
    description: "Recent Log-domain entries from the page (errors, warnings, security, deprecations).",
    permission: "read",
    inputSchema: schemaObject(
      {
        sessionId: sessionIdArg,
        tabId: tabIdArg,
        pattern: string,
        levels: { type: "array", items: string },
        limit: number,
      },
      ["tabId"],
    ),
  },
  {
    name: "read_network",
    description: "Recent Network-domain entries for the tab.",
    permission: "read",
    inputSchema: schemaObject(
      {
        sessionId: sessionIdArg,
        tabId: tabIdArg,
        pattern: string,
        methods: { type: "array", items: string },
        limit: number,
      },
      ["tabId"],
    ),
  },

  // Human-in-the-loop
  {
    name: "require_consent",
    description:
      "Block until user responds in the extension side panel. Returns {choice, at}. Caller supplies human-readable title + body.",
    permission: "meta",
    inputSchema: schemaObject(
      {
        sessionId: sessionIdArg,
        title: string,
        body: string,
        options: { type: "array", items: string },
      },
      ["title", "body"],
    ),
  },

] as const;

export function getToolByName(name: string): ToolSchema | undefined {
  return TOOLS.find((t) => t.name === name);
}

const REPLAY_SAFE_TOOL_NAMES: ReadonlySet<string> = new Set([
  "info",
  "list_tabs",
  "read_page",
  "get_page_text",
  "screenshot",
  "find",
  "observe",
  "read_console",
  "read_network",
]);

/** Whether retrying a tool call can duplicate no state-changing action. */
export function isReplaySafeTool(name: string): boolean {
  return REPLAY_SAFE_TOOL_NAMES.has(name);
}
