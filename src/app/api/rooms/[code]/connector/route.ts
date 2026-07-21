import { endConnectorSession, listRoomAgents, reportConnectorSession, touchConnectorSession } from "@/lib/connector-session-store";
import { authorize, body, caught, text, writeCommandId } from "../../_shared";

export const runtime = "nodejs";
type Context = { params: Promise<{ code: string }> };
const REPORT_KEYS = new Set(["connectorVersion", "runtimeName", "runtimeVersion", "codexAvailable", "nodeSupported", "loginPresent", "commandId"]);

function boolean(input: Record<string, unknown>, key: string) {
  const value = input[key];
  if (typeof value !== "boolean") throw new Error("INVALID_INPUT");
  return value;
}

export async function GET(request: Request, { params }: Context) {
  try {
    const { code } = await params, auth = authorize(request, code, "room.read");
    if (auth instanceof Response) return auth;
    return Response.json({ agents: listRoomAgents(auth) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return caught(error);
  }
}

export async function POST(request: Request, { params }: Context) {
  try {
    const { code } = await params, auth = authorize(request, code, "connector.report");
    if (auth instanceof Response) return auth;
    const input = await body(request, 4096);
    if (Object.keys(input).some((key) => !REPORT_KEYS.has(key))) throw new Error("INVALID_INPUT");
    const result = reportConnectorSession(auth, {
      connectorVersion: text(input, "connectorVersion", 40),
      runtimeName: text(input, "runtimeName", 80),
      runtimeVersion: text(input, "runtimeVersion", 40),
      codexAvailable: boolean(input, "codexAvailable"),
      nodeSupported: boolean(input, "nodeSupported"),
      loginPresent: boolean(input, "loginPresent"),
      commandId: writeCommandId(request, input, undefined, true),
    });
    return Response.json(result, { status: result.replayed ? 200 : 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return caught(error);
  }
}

export async function PATCH(request: Request, { params }: Context) {
  try {
    const { code } = await params, auth = authorize(request, code, "connector.report");
    if (auth instanceof Response) return auth;
    const input = await body(request, 2048);
    if (Object.keys(input).some((key) => key !== "ackedEventSequence")) throw new Error("INVALID_INPUT");
    const ackedEventSequence = input.ackedEventSequence;
    if (ackedEventSequence !== undefined && (!Number.isSafeInteger(ackedEventSequence) || Number(ackedEventSequence) < 0)) throw new Error("INVALID_INPUT");
    return Response.json({ session: touchConnectorSession(auth, ackedEventSequence === undefined ? {} : { ackedEventSequence: Number(ackedEventSequence) }) },
      { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return caught(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    const { code } = await params, auth = authorize(request, code, "connector.report");
    if (auth instanceof Response) return auth;
    const input = await body(request, 2048);
    if (Object.keys(input).some((key) => key !== "commandId")) throw new Error("INVALID_INPUT");
    endConnectorSession(auth, writeCommandId(request, input, undefined, true));
    return new Response(null, { status: 204 });
  } catch (error) {
    return caught(error);
  }
}
