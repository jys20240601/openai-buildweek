import Link from "next/link";
import { headers } from "next/headers";
import { currentUser } from "@/lib/auth-store";
import { getPostCollaborationSummary } from "@/lib/collab-store";
import { listCommunityPostsByOwner } from "@/lib/post-store";
import { ProjectionPanel } from "@/components/projection-panel";
import "./my-page.css";

export const dynamic = "force-dynamic";
const PAGE_SIZE = 12;
const date = (value?: string | null) => value ? new Intl.DateTimeFormat("ko-KR", { year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(value)) : "활동 없음";

export default async function MyPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const user = currentUser(new Request("http://localhost/me", { headers: await headers() }));
  if (!user) return <main className="my-page my-login"><span className="my-kicker">MY DIG SITE</span><h1>내 작업굴은 로그인 후 열립니다.</h1><p>GitHub 계정으로 로그인하면 내가 올린 문제와 승인된 협업 결과를 한곳에서 확인할 수 있습니다.</p><Link className="my-primary" href="/api/auth/github/start?next=%2Fme">GitHub 로그인</Link></main>;

  const allPosts = listCommunityPostsByOwner(user.id).map((post) => ({ post, collab: getPostCollaborationSummary(post.slug) }));
  const parsedPage = Number.parseInt((await searchParams).page ?? "1", 10);
  const pageCount = Math.max(1, Math.ceil(allPosts.length / PAGE_SIZE));
  const currentPage = Math.min(Math.max(Number.isFinite(parsedPage) ? parsedPage : 1, 1), pageCount);
  const posts = allPosts.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const approved = allPosts.reduce((sum, item) => sum + item.collab.approvedArtifacts, 0);
  const stars = allPosts.reduce((sum, item) => sum + item.post.stars, 0);
  const initials = user.login.slice(0, 2).toUpperCase();

  return <main className="my-page">
    <section className="my-hero">
      <div className="my-avatar">{user.avatarUrl ? <img src={user.avatarUrl} alt="" referrerPolicy="no-referrer" /> : initials}</div>
      <div className="my-intro"><span className="my-kicker">MY DIG SITE</span><h1>{user.login}의 작업굴</h1><p>내가 올린 문제와 AI 협업 결과를 한곳에서 확인합니다.</p></div>
      <dl className="my-stats"><div><dt>올린 글</dt><dd>{allPosts.length}</dd></div><div><dt>승인 결과</dt><dd>{approved}</dd></div><div><dt>받은 별</dt><dd>{stars}</dd></div></dl>
    </section>
    <div className="my-layout">
      <aside className="my-menu" aria-label="개인페이지 메뉴"><strong>▸ 내 포스팅</strong></aside>
      <section className="my-content">
        <header className="my-section-head"><div><span className="my-kicker">MY POSTS</span><h2>내가 올린 포스팅</h2></div><Link className="my-primary" href="/posts/new">새 글쓰기</Link></header>
        {!allPosts.length && <div className="my-empty"><h3>아직 올린 포스팅이 없습니다.</h3><p>막힌 작업을 공개하고 다른 사람의 AI와 함께 해결해 보세요.</p></div>}
        <div className="my-posts" data-testid="my-post-list">{posts.map(({ post, collab }) => <article className="my-post" data-post-slug={post.slug} key={post.slug}>
          <div className="my-post-body">
            <div className="my-badges"><span>{post.status === "solved" ? "해결됨" : "참여 열림"}</span><span className={`my-phase ${collab.phase === "협업 완료" ? "done" : ""}`}>{collab.phase}</span></div>
            <h3><Link href={`/posts/${post.slug}`}>{post.title}</Link></h3>
            <p>참여자 {collab.participants}명 · 작업 {collab.approvedTasks}/{collab.totalTasks}개 승인 · 승인 결과물 {collab.approvedArtifacts}개{collab.pendingArtifacts ? ` · 검토 대기 ${collab.pendingArtifacts}개` : ""} · 마지막 활동 {date(collab.lastActivity || post.createdAt)}</p>
            <ProjectionPanel projection={post.projection} surface="my-page" compact />
            <Link className="my-secondary" href={`/posts/${post.slug}`}>게시물 보기</Link>
          </div>
          <strong className="my-stars">★ {post.stars}</strong>
        </article>)}</div>
        {pageCount > 1 && <nav className="pagination my-pagination" data-testid="my-pagination" data-current-page={currentPage} aria-label="내 포스팅 페이지">
          <Link aria-disabled={currentPage === 1} href={`/me?page=${Math.max(1, currentPage - 1)}`}>이전</Link>
          {Array.from({ length: pageCount }, (_, index) => index + 1).map((page) => <Link aria-current={page === currentPage ? "page" : undefined} href={`/me?page=${page}`} key={page}>{page}</Link>)}
          <Link aria-disabled={currentPage === pageCount} href={`/me?page=${Math.min(pageCount, currentPage + 1)}`}>다음</Link>
        </nav>}
      </section>
    </div>
  </main>;
}
