/** Host ratification stays REST-only: no AI transport may cross this human governance boundary. */
import { decideRoleContract, proposeRoleContractTurn, readRoleContract, type RoleProposalInput } from "@/lib/role-contract-store";
import { authorize, body, caught, text, writeCommandId } from "../../_shared";

export const runtime = "nodejs";
type Context = { params: Promise<{ code: string }> };
const PROPOSE_KEYS = new Set(["expectedVersion", "commandId", "proposals", "maxTurns"]);
const PROPOSAL_KEYS = new Set(["ownerMemberId", "role", "taskTitle", "acceptanceCriteria"]);
const DECIDE_KEYS = new Set(["contractId", "decision", "expectedVersion", "commandId"]);

function integer(input: Record<string, unknown>, key: string) {
  const value = input[key];
  if (!Number.isSafeInteger(value) || Number(value) < 0) throw new Error("INVALID_INPUT");
  return Number(value);
}

function proposals(input: Record<string, unknown>) {
  if (!Array.isArray(input.proposals) || !input.proposals.length || input.proposals.length > 50) throw new Error("INVALID_INPUT");
  return input.proposals.map((value): RoleProposalInput => {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("INVALID_INPUT");
    const proposal = value as Record<string, unknown>;
    if (Object.keys(proposal).some(key => !PROPOSAL_KEYS.has(key))) throw new Error("INVALID_INPUT");
    return {
      ownerMemberId: text(proposal, "ownerMemberId", 200),
      role: text(proposal, "role", 320),
      taskTitle: text(proposal, "taskTitle", 320),
      acceptanceCriteria: text(proposal, "acceptanceCriteria", 8000),
    };
  });
}

export async function GET(request: Request, { params }: Context) {
  try {
    const { code } = await params, auth = authorize(request, code, "room.read");
    if (auth instanceof Response) return auth;
    return Response.json({ contract: readRoleContract(auth) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return caught(error);
  }
}

export async function POST(request: Request, { params }: Context) {
  try {
    const { code } = await params, auth = authorize(request, code, "contract.propose");
    if (auth instanceof Response) return auth;
    const input = await body(request, 48 * 1024);
    if (Object.keys(input).some(key => !PROPOSE_KEYS.has(key))) throw new Error("INVALID_INPUT");
    if (input.maxTurns !== undefined && (!Number.isSafeInteger(input.maxTurns) || Number(input.maxTurns) < 1)) throw new Error("INVALID_INPUT");
    const result = proposeRoleContractTurn(auth, {
      expectedVersion: integer(input, "expectedVersion"),
      commandId: writeCommandId(request, input, undefined, true),
      proposals: proposals(input),
      ...(input.maxTurns === undefined ? {} : { maxTurns: Number(input.maxTurns) }),
    });
    return Response.json(result, { status: result.replayed ? 200 : result.created ? 201 : 200, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return caught(error);
  }
}

export async function PATCH(request: Request, { params }: Context) {
  try {
    const { code } = await params, auth = authorize(request, code, "contract.ratify");
    if (auth instanceof Response) return auth;
    const input = await body(request, 4096);
    if (Object.keys(input).some(key => !DECIDE_KEYS.has(key))) throw new Error("INVALID_INPUT");
    const decision = text(input, "decision", 20);
    if (decision !== "ratify" && decision !== "reject") throw new Error("INVALID_INPUT");
    const result = decideRoleContract(auth, text(input, "contractId", 200), {
      decision,
      expectedVersion: integer(input, "expectedVersion"),
      commandId: writeCommandId(request, input, undefined, true),
    });
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return caught(error);
  }
}
