import { notFound } from "next/navigation";
import { ResultView } from "@/components/result-view";
import { findPost } from "@/lib/data";

export default async function ResultPage({ params }: { params: Promise<{ slug: string }> }) { const post = findPost((await params).slug); if (!post) notFound(); return <ResultView post={post} />; }
