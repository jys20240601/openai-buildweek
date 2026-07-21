import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";

test("결과물 탭은 사람이 공개한 정확한 파일과 안전한 검토 근거만 동일하게 공개한다", async ({ browser }, testInfo) => {
  test.setTimeout(60_000);
  const baseURL = String(testInfo.project.use.baseURL), suffix = Date.now().toString().slice(-6), hostName = `결과방장-${suffix}`;
  const hostContext = await browser.newContext({ baseURL }), reviewerContext = await browser.newContext({ baseURL }), publicContext = await browser.newContext({ baseURL });
  try {
    expect(await hostContext.request.post("/api/auth/test-login", { data: { login: `result-${suffix}`, displayName: hostName } })).toBeOK();
    const postResponse = await hostContext.request.post("/api/posts", { data: { title: `결과물 탭 ${suffix}`, goal: "방 결과물 공개", currentResult: "테스트 준비", stuckPoint: "검토 상태 확인", neededHelp: "결과 검증", doneWhen: "승인 파일 공개", license: "MIT" } });
    expect(postResponse).toBeOK();
    const slug = String((await postResponse.json()).post.slug), joined = await hostContext.request.post(`/api/posts/${slug}/room/join`, { data: { agentLabel: "Codex" } });
    expect(joined).toBeOK();
    const room = await joined.json(), code = String(room.room.code), token = String(room.token), hostHeaders = { Authorization: `Bearer ${token}` };

    expect(await reviewerContext.request.post("/api/auth/test-login", { data: { login: `reviewer-${suffix}`, displayName: "독립 검토자" } })).toBeOK();
    const reviewerJoin = await reviewerContext.request.post(`/api/posts/${slug}/room/join`, { data: { agentLabel: "Codex" } });
    expect(reviewerJoin).toBeOK();
    const reviewer = await reviewerJoin.json(), reviewerToken = String(reviewer.token), reviewerHeaders = { Authorization: `Bearer ${reviewerToken}` };
    expect(await hostContext.request.post(`/api/rooms/${code}/requests/${reviewer.member.id}/review`, { headers: hostHeaders, data: { decision: "approved", commandId: `join-${suffix}` } })).toBeOK();

    const submit = async (fileName: string, content: string) => {
      const response = await hostContext.request.post(`/api/rooms/${code}/artifacts`, { headers: hostHeaders, data: { fileName, mediaType: "text/plain", encoding: "utf8", content, idempotencyKey: `${suffix}-${fileName}` } });
      expect(response.status()).toBe(201); return String((await response.json()).artifact.id);
    };
    const review = (artifactId: string, decision: "approved" | "revision_requested", evidenceNote: string) => reviewerContext.request.post(`/api/rooms/${code}/artifacts/${artifactId}/review`, { headers: reviewerHeaders, data: { decision, evidenceNote, evidenceRefs: [], expectedVersion: 1, commandId: `review-${artifactId}` } });
    const decide = (artifactId: string, decision: "publish" | "reject", note: string, limitations?: string) => hostContext.request.post(`/api/rooms/${code}/artifacts/${artifactId}/publication`, { headers: hostHeaders, data: { decision, note, limitations, expectedArtifactVersion: 1, expectedDecisionVersion: 0, commandId: `decide-${artifactId}` } });

    await submit("pending.txt", "검토 대기 결과");
    const approvedId = await submit("approved.txt", "승인된 최종 결과");
    expect(await review(approvedId, "approved", "검토 완료: 공개 체크섬 재현")).toBeOK();
    expect(await decide(approvedId, "publish", "사람이 공개할 리비전을 확인함", "소규모 방 검증만 완료")).toBeOK();
    const rejectedId = await submit("rejected.txt", "반려된 결과");
    expect(await review(rejectedId, "revision_requested", "근거 보강 필요")).toBeOK();
    expect(await decide(rejectedId, "reject", "수정 후 다시 검토해야 함")).toBeOK();

    const host = await hostContext.newPage(); await host.goto(`/posts/${slug}`); await host.getByRole("tab", { name: "결과물" }).click();
    const dossier = host.getByTestId("public-artifact-dossier");
    await expect(dossier).toHaveCount(1); await expect(dossier).toContainText("approved.txt"); await expect(dossier).toContainText(hostName); await expect(dossier).toContainText("검토 완료: 공개 체크섬 재현");
    await expect(host.getByText("pending.txt")).toHaveCount(0); await expect(host.getByText("rejected.txt")).toHaveCount(0);
    await dossier.getByRole("button", { name: "열기" }).click(); await expect(host.getByTestId("artifact-preview")).toContainText("승인된 최종 결과", { timeout: 15_000 });
    const [download] = await Promise.all([host.waitForEvent("download"), dossier.getByRole("button", { name: "다운로드" }).click()]);
    const path = await download.path(); if (!path) throw new Error("결과물 다운로드 경로가 없습니다."); expect(await readFile(path, "utf8")).toBe("승인된 최종 결과");

    const publicPage = await publicContext.newPage(); await publicPage.goto(`/posts/${slug}`); await publicPage.getByRole("tab", { name: "결과물" }).click();
    await expect(publicPage.getByTestId("public-artifact-dossier")).toHaveCount(1); await expect(publicPage.getByTestId("public-artifact-dossier")).toContainText("approved.txt");
    expect((await publicContext.request.get(`/api/posts/${slug}/artifacts/${rejectedId}`)).status()).toBe(404);
    const publicDownload = await publicContext.request.get(`/api/posts/${slug}/artifacts/${approvedId}?download=1`); expect(publicDownload).toBeOK(); expect(await publicDownload.text()).toBe("승인된 최종 결과");
  } finally { await hostContext.close(); await reviewerContext.close(); await publicContext.close(); }
});
