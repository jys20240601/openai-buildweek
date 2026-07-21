import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { database } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
  const row = database().prepare("SELECT MAX(version) schemaVersion FROM schema_migrations").get() as { schemaVersion?: number } | undefined;
  const distDir = process.env.NEXT_DIST_DIR || ".next";
  let buildId = "unknown";
  try {
    buildId = readFileSync(resolve(process.cwd(), distDir, "BUILD_ID"), "utf8").trim();
  } catch {}
  return Response.json(
    { service: "wedig", schemaVersion: Number(row?.schemaVersion || 0), buildId },
    { headers: { "Cache-Control": "no-store" } },
  );
}
