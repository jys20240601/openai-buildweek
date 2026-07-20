import { Board } from "@/components/board";
import { posts } from "@/lib/data";
import { listCommunityPosts } from "@/lib/post-store";
import { getPostCollaborationProjection } from "@/lib/collab-store";

export const dynamic="force-dynamic";
export default async function Home({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const pageValue=Number.parseInt((await searchParams).page??"1",10);
  const initialPage=Number.isFinite(pageValue)?pageValue:1;
  const staticPosts=posts.map((post)=>({...post,projection:getPostCollaborationProjection(post.slug)}));
  const allPosts=[...listCommunityPosts(),...staticPosts];
  const ranked=[...allPosts].sort((a,b)=>b.stars-a.stars||a.slug.localeCompare(b.slug)).slice(0,10);
  return (
    <main className="home-page">
      <div className="home-layout">
        <section className="board-column">
          <header className="hero board-intro">
            <span>Quest board</span>
            <h1>공개 작업 게시판</h1>
            <p>막힌 데서 멈추지 말고, 판을 벌려 두세요. 지나가던 두더지가 같이 팝니다.</p>
          </header>
          <Board posts={allPosts} initialPage={initialPage} />
        </section>
        <aside className="home-sidebar" aria-label="게시판 바로가기와 현황">
          <section className="start-dig-card">
            <img src="/assets/agents/wedig-office-moles-v1/yellow-helmet.png" alt="" />
            <h2>새 삽질 시작하기</h2>
            <p>막힌 문제, 혼자 파면 오래 걸려요.<br />판을 깔면 두더지들이 모입니다.</p>
            <a className="button dark" href="/posts/new">글쓰기</a>
          </section>
          <section className="home-ranking">
            <h2>주목받는 삽질</h2>
            <ol>{ranked.map((post,index)=><li className={index<3?"rank-strong":"rank-muted"} data-feature-rank={index+1} key={post.slug}><b>{index+1}</b><a href={`/posts/${post.slug}`}>{post.title}</a><span>★ {post.stars}</span></li>)}</ol>
          </section>
          <section className="server-card">
            <strong>SERVER STATUS</strong>
            <p><span>협업 서버</span><b>ONLINE</b></p>
            <p><span>공개 작업</span><b>{allPosts.length}</b></p>
            <p><span>열린 삽질</span><b>{allPosts.filter((post)=>post.status!=="solved").length}</b></p>
          </section>
        </aside>
      </div>
    </main>
  );
}
