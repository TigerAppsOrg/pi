import { DurableObjectOAuthClientProvider } from "agents/mcp/do-oauth-client-provider";

/**
 * Google's hosted Calendar MCP server (remote, streamable HTTP, OAuth 2.0
 * with a pre-registered client — Google does no dynamic registration).
 * https://developers.google.com/workspace/calendar/api/guides/configure-mcp-server
 */
export const GCAL_MCP_URL = "https://calendarmcp.googleapis.com/mcp/v1";

/** Read-only scopes — PI looks at calendars, never touches them. */
export const GCAL_SCOPES = [
  "https://www.googleapis.com/auth/calendar.calendarlist.readonly",
  "https://www.googleapis.com/auth/calendar.events.freebusy",
  "https://www.googleapis.com/auth/calendar.events.readonly",
];

/** The Google Calendar connection's id, which is also its key in PI_APPS. */
export const GCAL_SERVER_ID = "gcal";

export const GCAL_CALLBACK_PATH = "/oauth/google/callback";

/** Where a user's Google tokens live — the desk DO, shared by their chats. */
export type GcalTokenStore = {
  get(): Promise<unknown>;
  set(tokens: unknown): Promise<void>;
};

/**
 * OAuth provider for Google's Calendar MCP server. Differs from the stock
 * dynamic-registration provider in three ways: a pre-registered client, a
 * fixed redirect URI (Google requires exact matches), and token persistence
 * delegated to the user's desk DO so consent happens once, not per chat.
 *
 * The Agents SDK attaches one of these to every app connection, not only
 * Google's. The transport would send its token to whichever server it talks
 * to, and answer a 401 by posting the refresh token and client secret to that
 * server's own token endpoint. So for any other app it holds no credentials.
 */
export class GoogleOAuthProvider extends DurableObjectOAuthClientProvider {
  constructor(
    storage: DurableObjectStorage,
    clientName: string,
    private readonly fixedRedirectUrl: string,
    private readonly client: { client_id: string; client_secret: string },
    private readonly tokenStore: GcalTokenStore
  ) {
    super(storage, clientName, fixedRedirectUrl);
    // The stock provider only learns its clientId from dynamic registration,
    // which Google doesn't do — and its clientId getter THROWS when unset,
    // killing the auth leg inside saveCodeVerifier. Pin it up front.
    this.clientId = client.client_id;
  }

  private isGoogle(): boolean {
    return this.serverId === GCAL_SERVER_ID;
  }

  override get redirectUrl(): string {
    return this.fixedRedirectUrl;
  }

  override get clientMetadata() {
    return {
      ...super.clientMetadata,
      redirect_uris: [this.fixedRedirectUrl],
      scope: GCAL_SCOPES.join(" "),
      token_endpoint_auth_method: "client_secret_post",
    };
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  override async clientInformation(): Promise<any> {
    if (!this.isGoogle()) {
      // Reached only after a 401. These apps take PI's own token in a header, so
      // there is no sign-in to start: fail the connection instead. The wording
      // matters. The SDK reads "401" or "Unauthorized" in a message as "waiting
      // for sign-in" and drops it; connectFailure looks for "unauthorized".
      throw new Error(`unauthorized: ${this.serverId} rejected PI's credentials`);
    }
    return { ...this.client };
  }

  override async saveClientInformation(): Promise<void> {
    // Pre-registered in Google Cloud — nothing to persist, never overwrite.
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  override async tokens(): Promise<any> {
    if (!this.isGoogle()) return undefined;
    return (await this.tokenStore.get()) ?? undefined;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  override async saveTokens(tokens: any): Promise<void> {
    await this.tokenStore.set(tokens);
  }

  override async redirectToAuthorization(authUrl: URL): Promise<void> {
    // The SDK derives scopes from the server's resource metadata, which
    // advertises WRITE scopes too — pin the request to our read-only trio.
    authUrl.searchParams.set("scope", GCAL_SCOPES.join(" "));
    // Without offline access Google issues no refresh token and the
    // connection would die within the hour; prompt=consent guarantees a
    // refresh token on re-grants too.
    authUrl.searchParams.set("access_type", "offline");
    authUrl.searchParams.set("prompt", "consent");
    await super.redirectToAuthorization(authUrl);
  }
}
