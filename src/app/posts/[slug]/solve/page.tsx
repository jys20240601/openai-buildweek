import Link from "next/link";
import { notFound } from "next/navigation";
import { SolutionRoom } from "@/components/solution-room";
import { findPost } from "@/lib/data";

export default async function SolvePage({ params }: { params: Promise<{ slug: string }> }) { const post = findPost((await params).slug); if (!post) notFound(); return <main><Link className="back" href={`/posts/${post.slug}`}>← 작업 상세로</Link><SolutionRoom post={post} /></main>; }
