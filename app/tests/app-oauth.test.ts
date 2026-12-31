import assert from "node:assert/strict";
import { test } from "node:test";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { AppOAuthProvider } from "../src/server/app-oauth.ts";
import { DEFAULT_APPS, PI_APPS, knownApps, type AppKey } from "../src/shared/apps.ts";

test("an app that answers 401 fails to connect, and is asked for no sign-in", async () => {
  const url = "https://engine.test/junction/mcp";
  const stored = new Map<string, unknown>();
  const storage = {
    get: async (key: string) => stored.get(key),
    put: async (key: string, value: unknown) => void stored.set(key, value),
    delete: async (key: string) => stored.delete(key),
    list: async () => new Map(),
  } as unknown as DurableObjectStorage;
  const oauth = new AppOAuthProvider(storage, "test", "https://pi.test/callback");
  oauth.serverId = "junction";
  const sent: { method: string; url: string; authorization: string | null }[] = [];
  const transport = new StreamableHTTPClientTransport(new URL(url), {
    authProvider: oauth,
    requestInit: { headers: { authorization: "Bearer pi-token" } },
    fetch: async (target, init) => {
      const authorization = new Headers(init?.headers).get("authorization");
      sent.push({ method: init?.method ?? "GET", url: String(target), authorization });
      return new Response("{}", { status: String(target) === url ? 401 : 404 });
    },
  });
  const client = new Client({ name: "test", version: "1.0.0" }, { versionNegotiation: { mode: "auto" } });
  const error = await client.connect(transport).then(() => null, (err: Error) => err);

  assert.match(error?.message ?? "", /unauthorized/);
  // The Agents SDK takes either of these to mean "waiting for sign-in".
  assert.doesNotMatch(error?.message ?? "", /401|Unauthorized/);
  assert.equal(oauth.authUrl, undefined);
  // PI's token goes to the app itself; nothing registers or requests a token.
  assert.deepEqual(sent.filter((r) => r.method === "POST").map((r) => r.url), [url]);
  assert.equal(sent[0].authorization, "Bearer pi-token");
});

test("settings saved before an app was dropped lose only that app", () => {
  assert.deepEqual(knownApps(["junction", "gcal" as AppKey, "path"]), ["junction", "path"]);
  assert.deepEqual(knownApps(DEFAULT_APPS), DEFAULT_APPS);
  assert.ok(!PI_APPS.some((app) => /calendar/i.test(app.name)));
});
