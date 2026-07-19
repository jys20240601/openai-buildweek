import { ForkDetail } from "@/components/fork-detail";

export default async function ForkDetailPage({ params }: { params: Promise<{ slug: string }> }) { return <ForkDetail slug={(await params).slug} />; }
