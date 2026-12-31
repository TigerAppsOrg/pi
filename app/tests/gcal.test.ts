import assert from "node:assert/strict";
import { test } from "node:test";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { GCAL_MCP_URL, GCAL_SERVER_ID, GoogleOAuthProvider } from "../src/server/gcal.ts";

const SECRETS = /google-access|google-refresh|google-secret/;

function provider(serverId: string) {
  const stored = new Map<string, unknown>();
  const storage = {
    get: async (key: string) => stored.get(key),
    put: async (key: string, value: unknown) => void stored.set(key, value),
    delete: async (key: string) => stored.delete(key),
    list: async () => new Map(),
  } as unknown as DurableObjectStorage;
  const oauth = new GoogleOAuthProvider(
    storage,
    "test",
    "https://pi.test/oauth/google/callback",
    { client_id: "google-client", client_secret: "google-secret" },
    {
      get: async () => ({ access_token: "google-access", refresh_token: "google-refresh", token_type: "bearer" }),
      set: async () => {},
    }
  );
  oauth.serverId = serverId;
  return oauth;
}

/** Connects to a server that answers 401, recording everything sent to it. */
async function connectAndRecord(serverId: string, url: string, headers: Record<string, string>) {
  const sent: string[] = [];
  const oauth = provider(serverId);
  const transport = new StreamableHTTPClientTransport(new URL(url), {
    authProvider: oauth,
    requestInit: { headers },
    fetch: async (target, init) => {
      const all = [...new Headers(init?.headers)].map(([k, v]) =>
        v.startsWith("Basic ") ? `${k}: ${atob(v.slice(6))}` : `${k}: ${v}`
      );
      sent.push([init?.method ?? "GET", String(target), ...all, String(init?.body ?? "")].join("\n"));
      return new Response("{}", { status: String(target) === url ? 401 : 404 });
    },
  });
  const client = new Client({ name: "test", version: "1.0.0" }, { versionNegotiation: { mode: "auto" } });
  const error = await client.connect(transport).then(() => null, (err: Error) => err);
  return { sent, error, oauth };
}

for (const headers of [{}, { authorization: "Bearer pi-token" }] as Record<string, string>[]) {
  const kind = headers.authorization ? "with" : "without";
  test(`an app connected ${kind} its own token never sees Google credentials`, async () => {
    const { sent, error, oauth } = await connectAndRecord("junction", "https://engine.test/junction/mcp", headers);
    assert.ok(sent.length > 0);
    for (const request of sent) assert.doesNotMatch(request, SECRETS);
    // Fails as a refused connection, not as a sign-in the student should finish.
    assert.match(error?.message ?? "", /unauthorized/);
    // The Agents SDK takes either of these to mean "waiting for sign-in".
    assert.doesNotMatch(error?.message ?? "", /401|Unauthorized/);
    assert.equal(oauth.authUrl, undefined);
  });
}

test("Google still gets the student's token, and a 401 there starts consent", async () => {
  const { sent, oauth } = await connectAndRecord(GCAL_SERVER_ID, GCAL_MCP_URL, {});
  assert.match(sent[0], /authorization: Bearer google-access/);
  assert.match(oauth.authUrl ?? "", /client_id=google-client/);
});
