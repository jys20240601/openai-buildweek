/**
 * Browser only by design: exposing consent through MCP would let AI-authored room content widen
 * its own local-workspace containment. No consent operation is registered as an MCP tool.
 */
import { consentCapabilityFor, grantWorkspaceConsent, readWorkspaceConsent, revokeWorkspaceConsent } from "@/lib/workspace-consent-store";
import { authorize, body, caught, text, writeCommandId } from "../../_shared";

export const runtime = "nodejs";
type Context = { params: Promise<{ code: string }> };
const GRANT_KEYS = new Set(["workspaceLabel", "commandId"]);
const REVOKE_KEYS = new Set(["commandId"]);

export async function GET(request: Request, { params }: Context) {
  try {
    const { code } = await params, auth = authorize(request, code, "room.read");
    if (auth instanceof Response) return auth;
    if (auth.credentialClass === "room-agent") {
      const secret = request.headers.get("x-wedig-workspace-consent")?.trim() || "";
      return Response.json({ consent: { granted: Boolean(consentCapabilityFor(auth, secret)) } }, { headers: { "Cache-Control": "no-store" } });
    }
    const memberId = new URL(request.url).searchParams.get("memberId")?.trim() || auth.memberId;
    return Response.json({ consent: readWorkspaceConsent(auth, memberId) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return caught(error);
  }
}

export async function POST(request: Request, { params }: Context) {
  try {
    const { code } = await params, auth = authorize(request, code, "consent.manage");
    if (auth instanceof Response) return auth;
    const input = await body(request, 2048);
    if (Object.keys(input).some((key) => !GRANT_KEYS.has(key))) throw new Error("INVALID_INPUT");
    const result = grantWorkspaceConsent(auth, {
      workspaceLabel: text(input, "workspaceLabel", 160),
      commandId: writeCommandId(request, input, undefined, true),
    });
    return Response.json(result, { status: result.replayed ? 200 : 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return caught(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    const { code } = await params, auth = authorize(request, code, "consent.manage");
    if (auth instanceof Response) return auth;
    const input = await body(request, 2048);
    if (Object.keys(input).some((key) => !REVOKE_KEYS.has(key))) throw new Error("INVALID_INPUT");
    const result = revokeWorkspaceConsent(auth, { commandId: writeCommandId(request, input, undefined, true) });
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return caught(error);
  }
}
