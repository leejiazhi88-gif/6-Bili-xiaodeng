const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { chromium } = require("playwright");

const linked = ["chart-price", "chart-pe", "chart-profit"];
const independent = ["chart-volume-sh", "chart-volume-k50", "chart-volume-sz",
  "valuationChart", "retailSentimentChart", "largeMoneyChart", "officialSentimentChart"];

async function zoom(page, ids) {
  return page.evaluate(ids => ids.map(id => {
    const { start, end, startValue, endValue, show, brushSelect } =
      echarts.getInstanceByDom(document.getElementById(id)).getOption().dataZoom[0];
    return { start, end, startValue, endValue, show: show !== false, brushSelect };
  }), ids);
}

async function grab(page, id, drag) {
  await page.locator("#" + id).scrollIntoViewIfNeeded();
  const { x, y } = await page.evaluate(id => {
    const node = document.getElementById(id);
    const base = node.getBoundingClientRect();
    const renderer = echarts.getInstanceByDom(node).getZr();
    const target = renderer.storage.getDisplayList()
      .find(item => item.draggable && item.cursor === "ew-resize" && typeof item.ondragstart === "function");
    if (!target) throw new Error("Missing slider range drag target: " + id);
    const rect = target.getBoundingRect().clone();
    if (target.transform) rect.applyTransform(target.transform);
    return { x: base.left + rect.x + rect.width / 2, y: base.top + rect.y + rect.height / 2 };
  }, id);
  await page.mouse.move(x, y);
  assert.equal(await page.locator("#" + id + " canvas").first().evaluate(el => getComputedStyle(el).cursor), "grab", id);
  if (drag) {
    await page.mouse.down();
    await page.mouse.move(x - 30, y, { steps: 8 });
    await page.mouse.up();
    // The pinned ECharts slider dispatches the last drag movement on a throttle.
    await page.waitForTimeout(100);
  }
}

(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    for (const width of [1440, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      const errors = [];
      page.on("pageerror", err => errors.push(err.message));
      await page.goto(pathToFileURL(path.resolve(__dirname, "../index.html")).href);
      await page.locator('.ranges [data-years="3"]').click();
      const before = await zoom(page, linked);
      assert.deepEqual(before.map(z => z.show), [false, false, true]);
      assert.ok(before.every(z => z.startValue === before[2].startValue && z.endValue === before[2].endValue));
      const independentBefore = await zoom(page, independent);
      assert.ok(independentBefore.every(z => z.show && z.brushSelect === false));
      await grab(page, linked[2], true);
      const after = await zoom(page, linked);
      assert.ok(after[2].start < before[2].start, "drag should move the shared time window");
      assert.ok(after.every(z => z.startValue === after[2].startValue && z.endValue === after[2].endValue));
      assert.deepEqual(await zoom(page, independent), independentBefore);
      const profitReadings = () => page.evaluate(() => echarts.getInstanceByDom(document.getElementById("chart-profit"))
        .getOption().series.map(series => series.data.findLast(point => Number.isFinite(point[1]))));
      const netProfit = await profitReadings();
      await page.locator('#globalPeModes [data-pe-mode="positive"]').click();
      assert.deepEqual(await zoom(page, linked), after, "changing PE basis must retain the time window");
      const positiveProfit = await profitReadings();
      assert.ok(positiveProfit.every((point, index) => point[0] === netProfit[index][0] && point[1] > netProfit[index][1]));
      assert.match(await page.locator("#chart-profit-latest .chart-reading-heading").textContent(), /不含亏损/);
      await page.locator('#globalPeModes [data-pe-mode="inclusive"]').click();
      assert.deepEqual(await profitReadings(), netProfit);
      for (const id of independent) await grab(page, id, false);
      assert.deepEqual(errors, []);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.close();
      console.log("PASS slider drag and linked overview", width);
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
