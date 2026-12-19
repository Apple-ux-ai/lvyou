import { expect, test } from "./local-browser.js";

async function expectFits(page) {
  const overflow = await page.evaluate(() => {
    const limit = document.documentElement.clientWidth;
    const elements = [document.documentElement, ...document.querySelectorAll(
      ".topbar, .topbar-right, .tm-shared-mobile-nav, .planner-scroll, .review-panel, .review-form, .planner-main, " +
      ".activity-item, .activity-main, .budget-sidebar, .planner-actions"
    )];
    return elements.filter((el) => el.offsetWidth && (
      el.scrollWidth > el.clientWidth + 1 || el.getBoundingClientRect().right > limit + 1
    )).map((el) => el.className || el.nodeName);
  });
  expect(overflow).toEqual([]);
}

test("mobile menu opens below the header and does not squeeze the trip", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/pages/planner.html");
  const menu = page.getByRole("button", { name: "打开菜单" });
  const nav = page.locator(".tm-shared-mobile-nav");
  await expect(nav).toBeHidden();
  for (const width of [320, 390, 430, 768]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(page.getByRole("button", { name: /^保存(行程)?$/ })).toHaveCount(1);
    await expect(page.getByRole("button", { name: /^D7 / })).toBeInViewport({ ratio: .98 });
    await expectFits(page);
    await menu.click();
    await expect(nav).toBeVisible();
    await expect(menu).toHaveAttribute("aria-expanded", "true");
    const buttons = await page.locator(".topbar-right").boundingBox();
    const panel = await nav.boundingBox();
    const summary = await page.locator(".planner-head").boundingBox();
    expect(panel.width).toBeGreaterThan(width * .8);
    expect(panel.y).toBeGreaterThanOrEqual(buttons.y + buttons.height);
    expect(summary.y).toBeGreaterThanOrEqual(panel.y + panel.height - 1);
    await expectFits(page);
    await page.keyboard.press("Escape");
    await expect(nav).toBeHidden();
    await expect(menu).toBeFocused();
  }
  await menu.click();
  await page.setViewportSize({ width: 1280, height: 850 });
  await expect(nav).toBeHidden();
  await expect(page.locator(".tm-shared-nav")).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(nav).toBeHidden();
});

test("mobile planner keeps review, editing and saving usable with the action bar", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/pages/planner.html");
  const review = page.getByRole("button", { name: /出发前检查/ });
  await expect(review).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator(".activity-item").first()).toBeInViewport();
  await review.click();
  await page.getByLabel("出发日期").fill("2026-12-27");
  await page.getByLabel("成人数").fill("2");
  await page.getByLabel("全团门票预算（日元）").fill("2000");
  await expectFits(page);
  await page.getByRole("button", { name: "检查行程", exact: true }).click();
  await expect(page.locator(".review-results")).toContainText("已知成人门票小计");
  await review.click();
  await page.getByRole("button", { name: /D2/ }).click();
  const activities = page.locator(".activity-item");
  await activities.first().getByRole("button", { name: /更多操作/ }).click();
  await activities.first().getByRole("button", { name: /下移/ }).click();
  await expect(activities.first().getByLabel("活动名称")).toHaveValue("清水寺 + 二年坂三年坂");
  await page.getByRole("button", { name: "添加安排" }).click();
  await page.getByLabel("活动内容").fill("在祇园散步");
  await page.getByLabel("新活动到达时间").fill("20:00");
  await expectFits(page);
  await page.getByRole("button", { name: "添加", exact: true }).click();
  await expect(activities.last().getByLabel("活动名称")).toHaveValue("在祇园散步");
  await expect(page.getByRole("button", { name: "打印全部行程 / 存 PDF" })).toBeInViewport();
  await page.getByRole("button", { name: "保存行程", exact: true }).click();
  await expect(page.getByRole("button", { name: "更新行程", exact: true })).toBeInViewport();
  await expect(page.getByRole("status").filter({ hasText: "行程已保存" })).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: /D2/ }).click();
  await expect(activities.last().getByLabel("活动名称")).toHaveValue("在祇园散步");
  await expectFits(page);
});

test("long names, late days and missing or exceeded budgets fit narrow screens", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 620 });
  const text = "到达车站后步行前往入口，沿途取票并领取导览手册。".repeat(3);
  const draftId = "a".repeat(32);
  await page.addInitScript(({ text, draftId }) => {
    if (localStorage.getItem("travelmate-planner-draft:" + draftId)) return;
    localStorage.setItem("travelmate-planner-draft:" + draftId, JSON.stringify({
      title: "从海边到山间的两周家庭自驾旅行，含往返交通和户外活动",
      destination: "一座拥有很长很长名字的海滨城市",
      days: 14,
      totalBudget: 300,
      dayPlans: Array.from({ length: 14 }, (_, i) => ({
        day: i + 1,
        title: "海滨散步、参观自然博物馆并前往中央车站换乘",
        items: [{ id: "activity", text, time: "", cat: "other", budget: 80 }]
      }))
    }));
  }, { text, draftId });
  await page.goto("/pages/planner.html?draftId=" + draftId);
  await expect(page.locator(".planner-progress .over")).toContainText("超支 ¥820");
  const lastDay = page.getByRole("button", { name: /^D14 / });
  await lastDay.click();
  await expect(lastDay).toHaveAttribute("aria-pressed", "true");
  await expect(lastDay).toBeInViewport({ ratio: .95 });
  const name = page.getByLabel("活动名称");
  await expect(name).toHaveValue(text);
  expect(await name.evaluate((field) => field.scrollHeight <= field.clientHeight + 1)).toBe(true);
  await name.fill("行程".repeat(45));
  await page.getByRole("button", { name: "打开菜单" }).click();
  await page.getByRole("link", { name: "行程规划" }).click();
  await expect(page.locator(".tm-shared-mobile-nav")).toBeHidden();
  await expect(name).toHaveValue("行程".repeat(45));
  await expectFits(page);
  await page.locator(".activity-more").click();
  await page.getByRole("button", { name: "删除", exact: true }).click();
  await expect(page.locator(".empty-day")).toBeVisible();
  await expect(page.locator(".planner-progress .over")).toContainText("超支 ¥740");
  await page.getByRole("button", { name: "切换主题" }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await expectFits(page);
  await page.evaluate((id) => {
    const key = "travelmate-planner-draft:" + id;
    const trip = JSON.parse(localStorage.getItem(key));
    localStorage.setItem(key, JSON.stringify({ ...trip, totalBudget: null }));
  }, draftId);
  await page.reload();
  await expect(page.locator(".planner-progress")).toContainText("未设置");
  await expect(page.locator(".progress-track")).toHaveCount(0);
  await expectFits(page);
});

test("mobile pages keep one usable menu, single-line actions and the profile link", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  for (const path of ["home", "community", "assistant", "profile", "destination"]) {
    await page.goto("/pages/" + path + ".html");
    const toggle = page.getByRole("button", { name: "打开菜单" });
    await expect(toggle).toHaveCount(1);
    await toggle.click();
    const nav = page.getByRole("navigation", { name: "主导航" });
    await expect(nav.getByRole("link")).toHaveCount(6);
    await expect(nav.getByRole("link", { name: "行程规划" })).toHaveAttribute("href", "planner.html");
    await expect(page.locator(".topbar").getByRole("link", { name: "个人中心" })).toBeInViewport();
    await expectFits(page);
    await toggle.click();
    await expect(nav).toBeHidden();
    for (const selector of [".search-btn", ".section-header .view-all", ".profile-tab", ".tab-btn"]) {
      const buttons = page.locator(selector);
      for (const button of await buttons.all()) {
        const lines = await button.evaluate((node) => {
          const range = document.createRange();
          range.selectNodeContents([...node.childNodes].find((child) => child.textContent.trim()));
          return range.getClientRects().length;
        });
        expect(lines, path + " " + selector).toBe(1);
      }
    }
    if (path === "destination") {
      await expect(page.locator(".tab-btn").last()).toBeInViewport({ ratio: .98 });
    }
  }
});
