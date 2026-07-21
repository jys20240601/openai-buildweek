import { authorize, fail } from "@/app/api/rooms/_shared";
import { readCausalTimeline } from "@/lib/collab-timeline";

export const runtime = "nodejs";

export async function GET(request: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params, auth = authorize(request, code, "room.read");
  if (auth instanceof Response) return auth;
  const query = new URL(request.url).searchParams;
  const rawAfter = query.get("afterSequence"), rawLimit = query.get("limit");
  const afterSequence = rawAfter === null || rawAfter === "" ? undefined : Number(rawAfter);
  const limit = rawLimit === null ? 100 : Number(rawLimit);
  try {
    return Response.json(readCausalTimeline(auth, { afterSequence, limit }), { headers: { "Cache-Control": "no-store" } });
  } catch {
    return fail("Invalid input", 400);
  }
}
