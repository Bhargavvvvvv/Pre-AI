import { chromium } from "playwright";
const browser = await chromium.launch();
const page = await browser.newPage();
page.on("pageerror", console.log);
page.on("console", (m) => {
  if (m.type() === "error") console.log(m.text());
});
for (const [width, height] of [
  [1440, 1000],
  [390, 844],
  [1024, 840],
  [768, 980],
]) {
  await page.setViewportSize({ width, height });
  await page.goto("http://localhost:8788/" + (process.argv[2] || ""), {
    waitUntil: "networkidle",
  });
  await page.screenshot({ path: "/tmp/muhb" + width + ".png" });
  console.log(width, await page.evaluate(() => document.body.scrollWidth));
}
await browser.close();
