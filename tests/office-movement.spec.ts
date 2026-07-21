import { expect, test } from "@playwright/test";

test("실제 참여 두더지를 키보드와 마우스로 움직인다", async ({ page }, testInfo) => {
  const suffix=`${testInfo.workerIndex}-${Date.now().toString(36)}`;
  expect(await page.request.post("/api/auth/test-login",{data:{login:`mover-${suffix}`,displayName:"이동 검증자"}})).toBeOK();
  const created=await page.request.post("/api/posts",{data:{title:`이동 검증 ${suffix}`,goal:"두더지 이동 검증",currentResult:"방 생성",stuckPoint:"동기화 확인",neededHelp:"이동",doneWhen:"좌표 변경",license:"MIT"}});
  expect(created).toBeOK();
  const slug=String((await created.json()).post.slug);
  await page.goto(`/posts/${slug}`);
  await page.getByRole("button",{name:"협업 참여"}).click();
  await page.getByRole("button",{name:"연결하지 않고 돌아가기"}).click();
  const office = page.locator(".pixel-office");
  const x = () => office.evaluate((element) => Number(element.getAttribute("data-player-x")));

  await expect(office.locator("canvas")).toBeVisible();
  await expect.poll(x, { timeout: 10_000 }).not.toBe(.5);
  await office.focus();
  const start = await x();
  await page.keyboard.down("d"); await page.waitForTimeout(220); await page.keyboard.up("d");
  await expect.poll(x).toBeGreaterThan(start);

  const afterKey = await x();
  await page.getByLabel("공용 채팅").focus();
  await page.keyboard.down("d"); await page.waitForTimeout(180); await page.keyboard.up("d");
  expect(await x()).toBe(afterKey);

  await office.scrollIntoViewIfNeeded();
  const box = await office.boundingBox();
  if (!box) throw new Error("office not rendered");
  await office.click({ position: { x: box.width * 0.75, y: box.height * 0.5 } });
  await expect.poll(x).toBeGreaterThan(afterKey);
});

test("데스크톱 전체화면에서 게임과 협업 패널이 한 화면에 맞는다", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  const suffix=`fullscreen-${testInfo.workerIndex}-${Date.now().toString(36)}`;
  expect(await page.request.post("/api/auth/test-login",{data:{login:suffix,displayName:"전체화면 검증자"}})).toBeOK();
  const created=await page.request.post("/api/posts",{data:{title:suffix,goal:"전체화면 검증",currentResult:"방 생성",stuckPoint:"레이아웃",neededHelp:"반응형",doneWhen:"한 화면 표시",license:"MIT"}});
  const slug=String((await created.json()).post.slug);
  await page.goto(`/posts/${slug}`);
  await page.getByRole("button",{name:"협업 참여"}).click();
  await page.getByRole("button",{name:"연결하지 않고 돌아가기"}).click();
  await page.locator(".mission-hud button").click();
  await expect.poll(()=>page.evaluate(()=>document.fullscreenElement?.id)).toBe("mission-office");
  const layout=await page.evaluate(()=>{
    const mission=document.querySelector<HTMLElement>("#mission-office")!,game=document.querySelector<HTMLElement>(".pixel-office")!,room=document.querySelector<HTMLElement>(".live-room")!;
    return {
      missionOverflow:getComputedStyle(mission).overflow,
      roomOverflow:getComputedStyle(room).overflow,
      roomScrollable:room.scrollHeight>room.clientHeight,
      game:game.getBoundingClientRect().toJSON(),
      room:room.getBoundingClientRect().toJSON(),
    };
  });
  expect(layout.missionOverflow).toBe("hidden");
  expect(layout.roomOverflow).toBe("auto");
  expect(layout.roomScrollable).toBe(true);
  expect(layout.game.right).toBeLessThan(layout.room.left);
  expect(layout.game.bottom).toBeLessThanOrEqual(1080);
  expect(layout.room.bottom).toBeLessThanOrEqual(1080);
});
