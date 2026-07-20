import { notFound } from "next/navigation";
import { ResultView } from "@/components/result-view";
import { findPost } from "@/lib/data";
import { findCommunityPost } from "@/lib/post-store";
import { getPostCollaborationProjection } from "@/lib/collab-store";

export const dynamic = "force-dynamic";

export default async function ResultPage({ params }: { params: Promise<{ slug: string }> }) {
  const slug = (await params).slug;
  const found = findPost(slug) ?? findCommunityPost(slug);
  if (!found) notFound();
  return <ResultView post={{ ...found, projection: getPostCollaborationProjection(slug) }} />;
}
