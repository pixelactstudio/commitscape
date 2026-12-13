import { createFileRoute } from "@tanstack/react-router";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { bearerOf, holderOf, isPersonalToken, tokenViewer } from "#/server/api-tokens";
import { githubTokenOf } from "#/server/auth";
import { db } from "#/server/context";
import { env } from "#/server/env";
import { clientAddress, json } from "#/server/http";
import { loginOf } from "#/server/logins";
import { mcpAllowed, mcpServer } from "#/server/mcp";
import { deps, profileDeps, viewerOf } from "#/server/viewer";

const REFUSED = { "www-authenticate": 'Bearer realm="commitscape"' };

async function handle(request: Request): Promise<Response> {
  const bearer = bearerOf(request);
  if (bearer !== null && isPersonalToken(bearer)) {
    const holder = await holderOf(db(), bearer);
    if (!holder)
      return json(
        {
          error:
            "That API token is not one this Site gave, or it was revoked. Make a new one on your account page.",
          reason: "bad_token",
        },
        401,
        REFUSED,
      );
    const viewer = tokenViewer(holder, clientAddress(request, env.CLIENT_IP_HEADER), (userId) =>
      githubTokenOf(userId),
    );
    const reader = {
      token: viewer.token,
      login: () => loginOf(profileDeps(), holder.userId, viewer.token),
      member: async () => true,
    };
    return serve(request, mcpServer(deps(), viewer, reader));
  }
  if (!env.MCP_TOKEN && bearer === null)
    return json(
      {
        error: "Send a personal API token, made on your account page, as a bearer token.",
        reason: "sign_in",
      },
      401,
      REFUSED,
    );
  if (!mcpAllowed(request, env.MCP_TOKEN))
    return json(
      {
        error:
          "Send a personal API token, made on your account page, or the Site's MCP token, as a bearer token.",
        reason: "bad_token",
      },
      401,
      REFUSED,
    );
  const anonymous = {
    ...viewerOf(request),
    sameOrigin: true,
    session: async () => null,
    token: async () => null,
  };
  return serve(request, mcpServer(deps(), anonymous));
}

async function serve(request: Request, server: ReturnType<typeof mcpServer>): Promise<Response> {
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  return transport.handleRequest(request);
}

export const Route = createFileRoute("/mcp")({
  server: {
    handlers: {
      POST: ({ request }) => handle(request),
      GET: () => new Response(null, { status: 405, headers: { allow: "POST" } }),
      DELETE: () => new Response(null, { status: 405, headers: { allow: "POST" } }),
    },
  },
});
