import { notFound } from "next/navigation";
import { PostDetail } from "@/components/post-detail";
import { findPost } from "@/lib/data";
import { findCommunityPost } from "@/lib/post-store";

export const dynamic="force-dynamic";

export default async function PostPage({ params }: { params: Promise<{ slug: string }> }) {
  const slug=(await params).slug,post = findPost(slug)??findCommunityPost(slug);
  if (!post) notFound();
  return <PostDetail post={post} />;
}
