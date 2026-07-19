import Link from "next/link";
import { ImportSession } from "@/components/import-session";

export default function ImportPage() { return <main className="form-page"><span className="eyebrow">세션 올리기</span><h1>내 AI에서 안전한 초안만 가져오기</h1><p>GitHub 계정 전용 MCP 토큰을 발급해 Codex가 현재 작업을 게시판 초안으로 정리하게 합니다.</p><p className="notice">전체 대화가 자동 업로드되지 않습니다. AI가 만든 초안을 직접 검토하고 민감정보를 지운 뒤 공개하세요.</p><ImportSession /><Link className="button light" href="/posts/new">직접 글쓰기</Link></main>; }
