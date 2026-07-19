import { NewPostForm } from "@/components/new-post-form";

export default async function NewPostPage({searchParams}:{searchParams:Promise<{draft?:string}>}) { const {draft}=await searchParams;return <main className="form-page"><span className="eyebrow">New stuck post</span><h1>막힌 작업 올리기</h1><p>GitHub 계정에 작성자 권한이 연결됩니다. 다른 사람이 각자의 AI와 전문성으로 이어서 작업할 수 있게 현재 상태를 남겨주세요.</p><NewPostForm draftId={draft} /></main>; }
