import { findPost } from "@/lib/data";
import { findCommunityPost } from "@/lib/post-store";
import { readPublicRelease, validReleaseSlug } from "@/lib/release-manifest";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  const slug = new URL(request.url).searchParams.get("slug")?.normalize("NFC").trim() ?? "";
  if (!validReleaseSlug(slug)) return Response.json({ error: "Invalid request" }, { status: 400, headers: { "Cache-Control": "no-store" } });
  if (!findPost(slug) && !findCommunityPost(slug)) return Response.json({ error: "Post not found" }, { status: 404, headers: { "Cache-Control": "no-store" } });
  try {
    return Response.json(readPublicRelease(slug), { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "Release status unavailable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
