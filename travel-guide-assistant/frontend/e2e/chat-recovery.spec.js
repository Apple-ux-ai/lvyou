import { test, expect } from "./local-browser.js";

const event = (name, payload) => `event: ${name}\ndata: ${JSON.stringify(payload)}\n\n`;

test("a truncated answer is marked incomplete and the next question works", async ({ page }) => {
  const requests = [];
  await page.route("**/api/chat", async (route) => {
    const headers = {
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "content-type",
      "access-control-allow-methods": "POST, OPTIONS"
    };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    requests.push(route.request().postDataJSON());
    const first = requests.length === 1;
    return route.fulfill({
      headers,
      contentType: "text/event-stream",
      body: first
        ? event("message", { text: "尚未完成的回答" })
        : event("message", { text: "第二次回答成功" }) + event("done", {})
    });
  });

  await page.goto("/pages/assistant.html");
  const input = page.locator(".chat-input");
  const send = page.getByRole("button", { name: "发送" });
  const stop = page.getByRole("button", { name: "停止生成" });
  await input.fill("大阪交通怎么安排？");
  await send.click();

  await expect(input).toBeEnabled({ timeout: 3000 });
  await expect(stop).toBeHidden();
  await expect(page.getByText("尚未完成的回答", { exact: false })).toBeVisible();
  await expect(page.getByText("回答中断，以上内容不完整。你可以重新提问。", { exact: false })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("travelmate-sessions"))).toBeNull();

  await input.fill("京都交通怎么安排？");
  await send.click();
  await expect(page.getByText("第二次回答成功", { exact: true })).toBeVisible();
  await expect(input).toBeEnabled();
  expect(requests).toHaveLength(2);
  expect(requests[1].history).not.toContainEqual(expect.objectContaining({ role: "assistant" }));
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("travelmate-sessions")).map(({ question }) => question)))
    .toEqual(["京都交通怎么安排？"]);
});
