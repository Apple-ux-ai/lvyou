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
