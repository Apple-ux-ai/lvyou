import { expect, test } from "./local-browser.js";

test("checks a dated visit, edits one day, and reopens the same plan on mobile", async ({ page, request }) => {
  const response = await request.post("http://127.0.0.1:8000/api/trips", { data: {
    destination: "关西", days: 2, start_date: "2026-12-27", adult_count: 2, attraction_cap_jpy: 2000,
    day_plans: [
      { day: 1, title: "大阪", transport: "搭地铁", activities: ["大阪城天守阁"],
        stops: [{ name: "大阪城天守阁", visit_time: "17:45", category: "ticket" }] },
      { day: 2, title: "京都", activities: ["金阁寺", "待定小展馆"],
        stops: [{ name: "金阁寺", visit_time: "10:00", category: "ticket" },
          { name: "待定小展馆", visit_time: "15:00", category: "other" }] }
    ]
  } });
  expect(response.ok()).toBeTruthy();
  const { id } = await response.json();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/pages/planner.html?tripId=" + id);
  const print = page.locator(".print-trip");
  const osaka = print.locator(".print-stop").filter({ hasText: "大阪城天守阁" });
  await page.emulateMedia({ media: "print" });
  await expect(print.getByText("此版本尚未核验。")).toBeVisible();
  await page.emulateMedia({ media: "screen" });
  await page.getByRole("button", { name: "检查行程", exact: true }).click();
  await expect(page.locator(".review-results").getByText(/不在公布的入场时段/)).toBeVisible();
  await expect(page.locator(".review-results").getByText(/3,400 日元/)).toBeVisible();
  await page.emulateMedia({ media: "print" });
  await expect(osaka).toContainText("17:45");
  await expect(osaka).toContainText("不在公布的入场时段");
  await expect(osaka).toContainText("最晚入场 17:30");
  await expect(osaka.getByRole("link", { name: /官方资料（2026-11-27）/ })).toHaveAttribute("href", "https://www.osakacastle.net/guide/");
  await expect(print.locator(".print-stop").filter({ hasText: "待定小展馆" })).toContainText("待核实");
  await expect(print.getByText(/3,400 日元/)).toBeVisible();
  await expect(print.getByText("已知门票小计超过门票预算。")).toBeVisible();
  if (process.env.TRAVELMATE_TEST_SCREENSHOTS) {
    await page.pdf({ path: test.info().outputPath("verified-conflict.pdf"), format: "A4" });
  }
  await page.emulateMedia({ media: "screen" });
  await page.getByLabel("大阪城天守阁 到达时间").fill("11:00");
  await expect(page.getByText("行程已改动，请重新检查。")).toBeVisible();
  await page.emulateMedia({ media: "print" });
  await expect(print.getByText("行程已修改，待重新核验。")).toBeVisible();
  await expect(osaka).not.toContainText("最晚入场");
  await expect(print.getByText(/3,400 日元/)).toHaveCount(0);
  await page.emulateMedia({ media: "screen" });
  await page.getByRole("button", { name: "更新行程", exact: true }).click();
  await expect(page.getByText("行程已保存到个人中心")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("大阪城天守阁 到达时间")).toHaveValue("11:00");
  await expect(page.getByLabel("出发日期")).toHaveValue("2026-12-27");
  await page.getByRole("button", { name: /D2/ }).click();
  await expect(page.getByLabel("金阁寺 到达时间")).toHaveValue("10:00");
  await page.getByRole("button", { name: "检查行程", exact: true }).click();
  await expect(page.locator(".review-results").getByText(/3,400 日元/)).toBeVisible();
  await page.emulateMedia({ media: "print" });
  await expect(osaka).toContainText("在公布时段内");
  await expect(osaka).not.toContainText("不在公布的入场时段");
  await expect(page.locator(".print-trip").getByText(/11:00.*大阪城天守阁/)).toBeVisible();
  await expect(page.locator(".print-trip").getByText(/10:00.*金阁寺/)).toBeVisible();
});

test("does not show an editable sample when a saved plan could not load", async ({ page }) => {
  await page.goto("/pages/planner.html?tripId=missing-trip");
  await expect(page.getByRole("alert")).toContainText("读取行程失败");
  await expect(page.getByRole("button", { name: "更新行程" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "返回个人中心" })).toBeVisible();
});

test("marks a newer edit unsaved when an earlier save finishes", async ({ page, request }) => {
  await page.addInitScript(() => {
    if (location.search) return;
    localStorage.setItem("travelmate-planner-draft", JSON.stringify({
      title: "大阪", destination: "大阪", days: 1,
      dayPlans: [{ day: 1, title: "大阪", items: [
        { id: "osaka", text: "大阪城天守阁", time: "17:45", cat: "ticket" }
      ] }]
    }));
  });
  let release;
  let firstResponse;
  const held = new Promise((resolve) => { release = resolve; });
  const submitted = new Promise((resolve) => { firstResponse = resolve; });
  await page.route("**/api/trips", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    const response = await route.fetch();
    firstResponse(await response.json());
    await held;
    await route.fulfill({ response });
  });

  await page.goto("/pages/planner.html");
  const arrival = page.getByLabel("大阪城天守阁 到达时间");
  await expect(arrival).toHaveValue("17:45");
  await page.getByRole("button", { name: "保存行程", exact: true }).click();
  let id;
  try {
    ({ id } = await submitted);
    expect(id).toBeTruthy();
    await arrival.fill("11:00");
    await expect(arrival).toHaveValue("11:00");
  } finally {
    release();
  }

  await expect(page).toHaveURL(new RegExp("tripId=" + id + "$"));
  await expect(page.getByText("当前修改尚未保存，请再次保存。")).toBeVisible();
  await expect(page.getByText("行程已保存到个人中心")).toHaveCount(0);
  const previous = await request.get("http://127.0.0.1:8000/api/trips/" + id);
  expect((await previous.json()).day_plans[0].stops[0].visit_time).toBe("17:45");

  await page.getByRole("button", { name: "更新行程", exact: true }).click();
  await expect(page.getByText("行程已保存到个人中心")).toBeVisible();
  await expect(page.getByText("当前修改尚未保存，请再次保存。")).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp("tripId=" + id + "$"));
  await page.reload();
  await expect(arrival).toHaveValue("11:00");
});

test("offers an outdoor alternative without changing a trip until accepted, then rechecks it", async ({ page, request }) => {
  const response = await request.post("http://127.0.0.1:8000/api/trips", { data: {
    destination: "大阪", days: 1, start_date: "2026-12-27", adult_count: 2, attraction_cap_jpy: 2000,
    day_plans: [{ day: 1, title: "大阪", stops: [
      { name: "大阪城天守阁", visit_time: "17:45", category: "ticket", budget: 100 },
      { name: "晚饭", visit_time: "19:00", category: "food", budget: 75 }
    ] }]
  } });
  expect(response.ok()).toBeTruthy();
  const { id } = await response.json();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/pages/planner.html?tripId=" + id);
  const results = page.locator(".review-results");
  const check = page.getByRole("button", { name: "检查行程", exact: true });
  const apply = page.getByRole("button", { name: "换成户外备选", exact: true });
  await check.click();
  await expect(apply).toBeVisible();
  await expect(page.locator(".review-alternative").getByRole("link", { name: "大手门地图" })).toHaveAttribute("href", /google\.com\/maps\/search/);
  await expect(page.getByLabel("大阪城天守阁 到达时间")).toHaveValue("17:45");
  if (process.env.TRAVELMATE_TEST_SCREENSHOTS) {
    await page.locator(".review-alternative").screenshot({ path: test.info().outputPath("outdoor-option.png") });
  }
  await page.getByLabel("大阪城天守阁 到达时间").fill("17:50");
  await expect(apply).toHaveCount(0);
  await check.click();
  await apply.click();
  await expect(page.getByLabel("大阪城公园（天守阁外观） 到达时间")).toHaveValue("17:50");
  await expect(page.getByLabel("晚饭 到达时间")).toHaveValue("19:00");
  await expect(results.getByText(/已知成人门票小计：0 日元/)).toBeVisible();
  await expect(results.getByText(/超过门票预算/)).toHaveCount(0);
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".print-trip").getByText(/17:50.*大阪城公园/)).toBeVisible();
  await expect(page.locator(".print-trip").getByRole("link", { name: "大手门地图" })).toBeVisible();
  if (process.env.TRAVELMATE_TEST_SCREENSHOTS) {
    await page.pdf({ path: test.info().outputPath("outdoor-plan.pdf"), format: "A4" });
  }
  await page.emulateMedia({ media: "screen" });
  await page.getByRole("button", { name: "更新行程", exact: true }).click();
  await expect(page.getByText("行程已保存到个人中心")).toBeVisible();
  const saved = await request.get("http://127.0.0.1:8000/api/trips/" + id);
  expect((await saved.json()).day_plans[0].stops).toEqual([
    { name: "大阪城公园（天守阁外观）", visit_time: "17:50", category: "other", budget: null },
    { name: "晚饭", visit_time: "19:00", category: "food", budget: 75 }
  ]);
  await page.reload();
  await expect(page.getByLabel("大阪城公园（天守阁外观） 到达时间")).toHaveValue("17:50");
});

test("an older tab cannot overwrite a newer save or lose its own edits", async ({ page, context, request }) => {
  const response = await request.post("http://127.0.0.1:8000/api/trips", { data: {
    destination: "大阪", days: 1, day_plans: [{ day: 1, title: "大阪",
      stops: [{ name: "大阪城天守阁", visit_time: "17:45", category: "ticket" }]
    }]
  } });
  expect(response.ok()).toBeTruthy();
  const { id } = await response.json();
  const oldTab = await context.newPage();
  const url = "/pages/planner.html?tripId=" + id;
  await Promise.all([page.goto(url), oldTab.goto(url)]);
  const arrival = (tab) => tab.getByLabel("大阪城天守阁 到达时间");
  const save = (tab) => tab.getByRole("button", { name: "更新行程", exact: true });
  await expect(arrival(oldTab)).toHaveValue("17:45");
  await arrival(page).fill("11:00");
  await save(page).click();
  await expect(page.getByText("行程已保存到个人中心")).toBeVisible();

  await arrival(oldTab).fill("15:00");
  await save(oldTab).click();
  const alert = oldTab.getByRole("alert");
  await expect(alert).toContainText("这份行程已在别处更新");
  await expect(oldTab.getByText("当前修改尚未保存，请再次保存。")).toHaveCount(0);
  await expect(arrival(oldTab)).toHaveValue("15:00");
  const [latestTab] = await Promise.all([
    context.waitForEvent("page"),
    alert.getByRole("link", { name: "在新标签页查看最新版" }).click()
  ]);
  await expect(arrival(latestTab)).toHaveValue("11:00");
  await expect(arrival(oldTab)).toHaveValue("15:00");
});
