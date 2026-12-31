import { getAgentByName, routeAgentRequest } from "agents";
import { getSession, handleAuth, userPrefix } from "./auth";
import { routeCourseConnector } from "./course-oauth";

export { Pi } from "./pi";

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    const connector = await routeCourseConnector(request, env, ctx);
    if (connector) return connector;

    const auth = await handleAuth(request, env);
    if (auth) return auth;

    if (url.pathname === "/api/workspaces") {
      const session = await getSession(request, env);
      if (!session) return Response.json({ error: "Sign in again to open your workspaces." }, { status: 401 });
      if (request.method !== "GET" && request.headers.get("origin") !== url.origin) {
        return new Response("Forbidden", { status: 403 });
      }
      const desk = await getAgentByName(env.Pi, `${userPrefix(session.netid)}desk`);
      return desk.workspaceRequest(request);
    }

    // Every agent route belongs to exactly one signed-in user: instance
    // names are `u-<netid>-…`, and only that netid's session may reach them.
    if (url.pathname.startsWith("/agents/")) {
      const session = await getSession(request, env);
      if (!session) {
        return new Response("Sign in first.", { status: 401 });
      }
      const name = decodeURIComponent(url.pathname.split("/")[3] ?? "");
      if (!name.startsWith(userPrefix(session.netid))) {
        return new Response("That conversation isn't yours.", { status: 403 });
      }
    }

    return (
      (await routeAgentRequest(request, env)) ??
      new Response("Not found", { status: 404 })
    );
  },
} satisfies ExportedHandler<Env>;
