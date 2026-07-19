import Link from "next/link";
import { notFound } from "next/navigation";
import { ForkForm } from "@/components/fork-form";
import { findPost } from "@/lib/data";

export default async function ForkPage({ params }: { params: Promise<{ slug: string }> }) { const post = findPost((await params).slug); if (!post) notFound(); return <main className="form-page"><Link className="back" href={`/posts/${post.slug}`}>← 작업 상세로</Link><span className="eyebrow">Fork lineage</span><h1>이 작업을 이어서 만들기</h1><ForkForm post={post} /></main>; }
