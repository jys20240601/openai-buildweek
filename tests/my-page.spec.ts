import { expect,test } from "@playwright/test";

test("비로그인 개인페이지는 GitHub 로그인을 안내한다",async({page})=>{
  await page.goto("/me");await expect(page.getByRole("heading",{name:"내 작업굴은 로그인 후 열립니다."})).toBeVisible();
  await expect(page.getByRole("link",{name:"GitHub 로그인"}).last()).toHaveAttribute("href","/api/auth/github/start?next=%2Fme");
});

test("로그인 사용자는 본인 포스팅과 승인 결과 요약만 본다",async({browser},testInfo)=>{
  const baseURL=String(testInfo.project.use.baseURL),suffix=Date.now().toString().slice(-6),login=`digger-${suffix}`,ownTitle=`내 작업 ${suffix}`,otherTitle=`남의 작업 ${suffix}`;
  const context=await browser.newContext({baseURL}),other=await browser.newContext({baseURL});
  try{
    expect(await context.request.post("/api/auth/test-login",{data:{login,displayName:"테스트 두더지"}})).toBeOK();
    const created=await context.request.post("/api/posts",{data:{title:ownTitle,goal:"개인페이지 검증",currentResult:"게시물 작성",stuckPoint:"요약 확인",neededHelp:"협업",doneWhen:"승인 결과 표시",license:"MIT"}});expect(created).toBeOK();const slug=String((await created.json()).post.slug);
    const joined=await context.request.post(`/api/posts/${slug}/room/join`,{data:{agentLabel:"Codex"}});expect(joined).toBeOK();const room=await joined.json(),code=String(room.room.code),headers={Authorization:`Bearer ${room.token}`};
    const submitted=await context.request.post(`/api/rooms/${code}/artifacts`,{headers,data:{fileName:"approved.md",mediaType:"text/markdown",encoding:"utf8",content:"승인 결과",idempotencyKey:`me-${suffix}`}});expect(submitted.status()).toBe(201);const artifactId=String((await submitted.json()).artifact.id);
    expect(await context.request.post(`/api/rooms/${code}/artifacts/${artifactId}/review`,{headers,data:{decision:"approved",note:"개인페이지 반영",expectedVersion:1,commandId:`review-${suffix}`}})).toBeOK();
    expect(await other.request.post("/api/auth/test-login",{data:{login:`other-${suffix}`,displayName:"다른 사용자"}})).toBeOK();
    expect(await other.request.post("/api/posts",{data:{title:otherTitle,goal:"다른 목표",currentResult:"다른 결과",stuckPoint:"다른 문제",neededHelp:"다른 도움",doneWhen:"다른 완료",license:"MIT"}})).toBeOK();

    const page=await context.newPage();await page.goto("/me");
    await expect(page.getByRole("heading",{name:`${login}의 작업굴`})).toBeVisible();await expect(page.locator(".my-stats")).toContainText("승인 결과1");
    const card=page.locator(".my-post").filter({hasText:ownTitle});await expect(card).toBeVisible();await expect(card).toContainText("승인 결과물 1개");await expect(card).toContainText("협업 진행");await expect(card).not.toContainText("협업 완료");await expect(card).toContainText("★ 0");
    await expect(card.getByRole("link",{name:"게시물 보기"})).toHaveAttribute("href",`/posts/${slug}`);await expect(page.getByText(otherTitle)).toHaveCount(0);
    await expect(page.locator(".auth-profile")).toHaveAttribute("href","/me");expect(await page.locator("body").innerText()).not.toMatch(/(?:oc|oca|ocu|oas)_[A-Za-z0-9_-]{20,}/);
  }finally{await context.close();await other.close();}
});
