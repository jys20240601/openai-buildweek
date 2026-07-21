import { expect,test } from "@playwright/test";

test("회전된 방 토큰을 로그인 세션으로 자동 복구한다",async({page})=>{
  const suffix=Date.now().toString().slice(-6),login=`recover-${suffix}`;
  expect(await page.request.post("/api/auth/test-login",{data:{login,displayName:"복구 두더지"}})).toBeOK();
  const created=await page.request.post("/api/posts",{data:{title:`자동 복구 ${suffix}`,goal:"세션 복구",currentResult:"로그인 완료",stuckPoint:"방 토큰 회전",neededHelp:"자동 재참가",doneWhen:"채팅 유지",license:"MIT"}});expect(created).toBeOK();
  const slug=String((await created.json()).post.slug);await page.goto(`/posts/${slug}#live-room`);await page.getByRole("button",{name:"협업 참여"}).click();
  const stored=()=>page.evaluate((value)=>String(JSON.parse(localStorage.getItem(`opencollab:live-room:${value}`)||"{}").token||""),slug);
  await expect.poll(stored,{timeout:10_000}).toMatch(/^oc_/);const oldToken=await stored();
  const rejoined=await page.request.post(`/api/posts/${slug}/room/join`,{data:{agentLabel:"Codex"}});expect(rejoined).toBeOK();
  const payload=await rejoined.json(),newToken=String(payload.token),code=String(payload.room.code);
  expect(newToken).toMatch(/^oc_/);expect(newToken).not.toBe(oldToken);expect(await stored()).toBe(oldToken);
  expect(await page.request.get(`/api/rooms/${code}`,{headers:{Authorization:`Bearer ${oldToken}`}})).toBeOK();
  expect(await page.request.get(`/api/rooms/${code}`,{headers:{Authorization:`Bearer ${newToken}`}})).toBeOK();
  const consentDialog=page.getByRole("dialog",{name:"이 방에서 작업 공간을 연결할까요?"});
  await expect(consentDialog).toBeVisible();
  await expect(consentDialog.getByTestId("consent-disclosure")).toHaveCount(2);
  await consentDialog.getByRole("button",{name:"연결하지 않고 돌아가기"}).click();
  await expect(consentDialog).toBeHidden();
  await page.getByLabel("공용 채팅").fill("복구 뒤 채팅");await page.getByRole("button",{name:"전송"}).click();await expect(page.getByTestId("live-room")).toContainText("복구 뒤 채팅",{timeout:15_000});
});
