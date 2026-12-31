import { DurableObjectOAuthClientProvider } from "agents/mcp/do-oauth-client-provider";

/**
 * The Agents SDK attaches an OAuth provider to every app connection, and by
 * default a 401 makes it register a client and start a sign-in. PI's apps have
 * no sign-in: they take PI's own token in a header. So this one holds nothing,
 * and turns a 401 into a failed connection.
 */
export class AppOAuthProvider extends DurableObjectOAuthClientProvider {
  override async tokens(): Promise<undefined> {
    return undefined;
  }

  override async clientInformation(): Promise<never> {
    // Reached only after a 401. The wording matters: the SDK reads "401" or
    // "Unauthorized" in a message as "waiting for sign-in" and drops it, while
    // connectFailure in pi.ts looks for "unauthorized".
    throw new Error(`unauthorized: ${this.serverId} rejected PI's credentials`);
  }
}
