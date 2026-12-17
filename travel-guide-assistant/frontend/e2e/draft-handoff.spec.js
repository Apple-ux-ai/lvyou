import { expect, test } from "./local-browser.js";

const heading = (page, name) => page.getByRole("heading", { name, exact: true });
const save = (page, label) => page.getByRole("button", { name: label, exact: true });
const notice = (page) => page.getByText("行程已保存到个人中心", { exact: true });

async function openAssistantDraft(page, query, title) {
  await page.goto("/pages/assistant.html?query=" + encodeURIComponent(query));
  await page.getByRole("button", { name: "编辑行程", exact: true }).click();
  await expect(heading(page, title)).toBeVisible();
}

test("updating a saved trip does not discard a second tab's draft", async ({ page, context, request }) => {
  const response = await request.post("http://127.0.0.1:8000/api/trips", { data: {
    destination: "旧行程", days: 1, day_plans: [{ day: 1, title: "当天", activities: ["测试安排"] }]
  } });
  expect(response.ok()).toBeTruthy();
  await page.goto("/pages/planner.html?tripId=" + (await response.json()).id);
  await expect(heading(page, "旧行程 1 天行程")).toBeVisible();

  const draft = await context.newPage();
  await openAssistantDraft(draft, "去京都旅行3天，预算5000元", "京都 3 天行程");
  await save(page, "更新行程").click();
  await expect(notice(page)).toBeVisible();

  await draft.reload();
  await expect(heading(draft, "京都 3 天行程")).toBeVisible({ timeout: 3000 });
  await expect(draft.getByRole("button", { name: /D1/ })).toBeVisible();
});

test("a late first save retires its own draft but not a newer one", async ({ page, context }) => {
  await openAssistantDraft(page, "去京都旅行3天，预算5000元", "京都 3 天行程");
  const originalDraftUrl = page.url();
  let release;
  let acknowledge;
  const hold = new Promise((resolve) => { release = resolve; });
  const submitted = new Promise((resolve) => { acknowledge = resolve; });
  await page.route("**/api/trips", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    const response = await route.fetch();
    acknowledge(response.ok());
    await hold;
    await route.fulfill({ response });
  });
  await save(page, "保存行程").click();
  const secondDraft = await context.newPage();
  try {
    expect(await submitted).toBeTruthy();
    await openAssistantDraft(secondDraft, "我想去贵州玩", "贵州 5 天行程");
  } finally {
    release();
  }
  await expect(notice(page)).toBeVisible();
  await expect(page).toHaveURL(/\?tripId=[^&]+$/);

  await secondDraft.reload();
  await expect(heading(secondDraft, "贵州 5 天行程")).toBeVisible({ timeout: 3000 });
  await page.reload();
  await expect(heading(page, "京都 3 天行程")).toBeVisible();
  await page.goto(originalDraftUrl);
  await expect(page.getByRole("alert")).toContainText("找不到这份行程草稿");
  await expect(save(page, "保存行程")).toHaveCount(0);
});

test("a failed first save leaves the draft available to reload", async ({ page }) => {
  await openAssistantDraft(page, "去京都旅行3天，预算5000元", "京都 3 天行程");
  await page.route("**/api/trips", (route) => route.request().method() === "POST" ? route.abort() : route.continue());
  await save(page, "保存行程").click();
  await expect(page.getByRole("alert")).toContainText("保存失败");
  await page.reload();
  await expect(heading(page, "京都 3 天行程")).toBeVisible();
});

test("retry after a lost save response reopens the original saved itinerary", async ({ page }) => {
  await openAssistantDraft(page, "去京都旅行3天，预算5000元", "京都 3 天行程");
  let firstSavedId;
  await page.route("**/api/trips", async (route) => {
    if (route.request().method() !== "POST" || firstSavedId) return route.continue();
    const response = await route.fetch();
    firstSavedId = (await response.json()).id;
    await route.abort();
  });
  await save(page, "保存行程").click();
  await expect(page.getByRole("alert")).toContainText("保存失败");
  await page.reload();
  await save(page, "保存行程").click();
  await expect(page).toHaveURL(/\?tripId=[^&]+$/);
  expect(new URL(page.url()).searchParams.get("tripId")).toBe(firstSavedId);
});

test("assistant save retry links to the trip already written by the first request", async ({ page }) => {
  let firstSavedId;
  await page.route("**/api/trips", async (route) => {
    if (route.request().method() !== "POST" || firstSavedId) return route.continue();
    const response = await route.fetch();
    firstSavedId = (await response.json()).id;
    await route.abort();
  });
  await page.goto("/pages/assistant.html?query=" + encodeURIComponent("去京都旅行3天，预算5000元"));
  await save(page, "保存行程").click();
  await expect(page.getByRole("alert")).toContainText("保存失败");
  await save(page, "重试保存").click();
  await save(page, "打开已保存行程").click();
  await expect(page).toHaveURL(/\?tripId=[^&]+$/);
  expect(new URL(page.url()).searchParams.get("tripId")).toBe(firstSavedId);
});

for (const otherTabUpdates of [false, true]) {
  test(`retries a lost first save ${otherTabUpdates ? "after another tab saves" : "without an intervening save"}`, async ({ page, context, request }) => {
    const destination = otherTabUpdates ? "双标签保存测试" : "重试保存测试";
    const key = otherTabUpdates ? "349abe83bec8411bac9c0a6184bd6472" : "677ff8a341aa423283327839860dce73";
    await page.addInitScript(({ destination, key }) => {
      localStorage.setItem("travelmate-planner-draft:" + key, JSON.stringify({
        title: destination, destination, days: 1, dayPlans: [{
          day: 1, title: "大阪", items: [
            { id: "castle", text: "大阪城天守阁", time: "17:45", cat: "ticket" },
            { id: "dinner", text: "晚饭", time: "19:00", cat: "food" }
          ]
        }]
      }));
    }, { destination, key });

    let firstSavedId;
    await page.route("**/api/trips", async (route) => {
      if (route.request().method() !== "POST" || firstSavedId) return route.continue();
      const response = await route.fetch();
      firstSavedId = (await response.json()).id;
      await route.abort();
    });
    await page.goto("/pages/planner.html?draftId=" + key);
    await save(page, "保存行程").click();
    await expect(page.getByRole("alert")).toContainText("保存失败");
    expect(firstSavedId).toBeTruthy();

    if (otherTabUpdates) {
      const otherTab = await context.newPage();
      await otherTab.goto("/pages/planner.html?tripId=" + firstSavedId);
      await otherTab.getByLabel("大阪城天守阁 到达时间").fill("11:00");
      await save(otherTab, "更新行程").click();
      await expect(notice(otherTab)).toBeVisible();
    }
    const dinner = page.getByLabel("晚饭 到达时间");
    await dinner.fill("20:00");
    await save(page, "保存行程").click();
    await expect(page).toHaveURL(new RegExp("tripId=" + firstSavedId + "$"));
    if (otherTabUpdates) {
      await expect(page.getByRole("alert")).toContainText("这份行程已在别处更新");
      await expect(page.getByRole("link", { name: "在新标签页查看最新版" })).toBeVisible();
    }
    const updateResponse = page.waitForResponse((response) =>
      response.request().method() === "PUT" && response.url().endsWith("/api/trips/" + firstSavedId));
    await save(page, "更新行程").click();
    expect((await updateResponse).status()).toBe(otherTabUpdates ? 409 : 200);
    if (otherTabUpdates) {
      await expect(page.getByRole("alert")).toContainText("这份行程已在别处更新");
      await expect(dinner).toHaveValue("20:00");
    } else {
      await expect(notice(page)).toBeVisible();
    }

    const listed = await request.get("http://127.0.0.1:8000/api/trips");
    expect(listed.ok()).toBeTruthy();
    const matches = (await listed.json()).filter((trip) => trip.destination === destination);
    expect(matches).toHaveLength(1);
    expect(matches[0].id).toBe(firstSavedId);
    const [castle, savedDinner] = matches[0].day_plans[0].stops;
    expect(castle.visit_time).toBe(otherTabUpdates ? "11:00" : "17:45");
    expect(savedDinner.visit_time).toBe(otherTabUpdates ? "19:00" : "20:00");
  });
}
