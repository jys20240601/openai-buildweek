import { expect,test } from "@playwright/test";
import { readFile } from "node:fs/promises";

test("결과물 탭이 방 검토 상태와 승인 파일을 안전하게 공개한다",async({browser},testInfo)=>{
  test.setTimeout(60_000);const baseURL=String(testInfo.project.use.baseURL),suffix=Date.now().toString().slice(-6),hostName=`결과방장-${suffix}`;
  const hostContext=await browser.newContext({baseURL}),publicContext=await browser.newContext({baseURL});
  try{
    const login=await hostContext.request.post("/api/auth/test-login",{data:{login:`result-${suffix}`,displayName:hostName}});expect(login).toBeOK();const user=(await login.json()).user;
    const postResponse=await hostContext.request.post("/api/posts",{data:{title:`결과물 탭 ${suffix}`,goal:"방 결과물 공개",currentResult:"테스트 준비",stuckPoint:"검토 상태 확인",neededHelp:"결과 검증",doneWhen:"승인 파일 공개",license:"MIT"}});expect(postResponse).toBeOK();
    const slug=String((await postResponse.json()).post.slug),joined=await hostContext.request.post(`/api/posts/${slug}/room/join`,{data:{agentLabel:"Codex"}});expect(joined).toBeOK();
    const room=await joined.json(),code=String(room.room.code),token=String(room.token),headers={Authorization:`Bearer ${token}`};
    const submit=async(fileName:string,content:string)=>{const response=await hostContext.request.post(`/api/rooms/${code}/artifacts`,{headers,data:{fileName,mediaType:"text/plain",encoding:"utf8",content,idempotencyKey:`${suffix}-${fileName}`}});expect(response.status()).toBe(201);return String((await response.json()).artifact.id);};
    await submit("pending.txt","검토 대기 결과");
    const approvedId=await submit("approved.txt","승인된 최종 결과");
    expect(await hostContext.request.post(`/api/rooms/${code}/artifacts/${approvedId}/review`,{headers,data:{decision:"approved",note:"점수: 91/100. 검토 완료",expectedVersion:1,commandId:`approve-${suffix}`}})).toBeOK();
    const rejectedId=await submit("rejected.txt","반려된 결과");
    expect(await hostContext.request.post(`/api/rooms/${code}/artifacts/${rejectedId}/review`,{headers,data:{decision:"rejected",note:"근거 보강 필요",expectedVersion:1,commandId:`reject-${suffix}`}})).toBeOK();

    const host=await hostContext.newPage();await host.goto(`/posts/${slug}`);await expect(host.getByText("저장소 안전 확인")).toHaveCount(0);
    await host.evaluate(({slug,session})=>localStorage.setItem(`opencollab:live-room:${slug}`,JSON.stringify(session)),{slug,session:{code,token,userId:String(user.id),name:hostName,agentLabel:"Codex"}});
    await host.getByRole("tab",{name:"결과물"}).click();
    await expect(host.getByTestId("artifact-tab")).toContainText("내 방 권한");
    const approved=host.getByTestId("post-artifact").filter({hasText:"approved.txt"});
    await expect(approved).toContainText(`${hostName}`);await expect(approved).toContainText("승인");await expect(approved).toContainText("91점");await expect(approved).toContainText("검토 완료");
    await expect(host.getByTestId("post-artifact").filter({hasText:"pending.txt"})).toContainText("검토 대기");
    await expect(host.getByTestId("post-artifact").filter({hasText:"rejected.txt"})).toContainText("근거 보강 필요");
    await approved.getByRole("button",{name:"열기"}).click();await expect(host.getByTestId("artifact-preview")).toContainText("승인된 최종 결과",{timeout:15_000});
    const [download]=await Promise.all([host.waitForEvent("download"),approved.getByRole("button",{name:"다운로드"}).click()]);
    const path=await download.path();if(!path)throw new Error("결과물 다운로드 경로가 없습니다.");expect(await readFile(path,"utf8")).toBe("승인된 최종 결과");

    const publicPage=await publicContext.newPage();await publicPage.goto(`/posts/${slug}`);await publicPage.getByRole("tab",{name:"결과물"}).click();
    await expect(publicPage.getByTestId("artifact-tab")).toContainText("승인한 결과물만 공개");
    await expect(publicPage.getByTestId("post-artifact")).toHaveCount(1);await expect(publicPage.getByTestId("post-artifact")).toContainText("approved.txt");
    expect((await publicContext.request.get(`/api/posts/${slug}/artifacts/${rejectedId}`)).status()).toBe(404);
    const publicDownload=await publicContext.request.get(`/api/posts/${slug}/artifacts/${approvedId}?download=1`);expect(publicDownload).toBeOK();expect(await publicDownload.text()).toBe("승인된 최종 결과");
  }finally{await hostContext.close();await publicContext.close();}
});
