import { notFound } from "next/navigation";
import { PostDetail } from "@/components/post-detail";
import { findPost } from "@/lib/data";
import { findCommunityPost } from "@/lib/post-store";
import { getPostCollaborationProjection } from "@/lib/collab-store";

export const dynamic="force-dynamic";

export default async function PostPage({ params }: { params: Promise<{ slug: string }> }) {
  const slug=(await params).slug,found = findPost(slug)??findCommunityPost(slug);
  const post=found?{...found,projection:getPostCollaborationProjection(slug)}:undefined;
  if (!post) notFound();
  return <PostDetail post={post} />;
}
