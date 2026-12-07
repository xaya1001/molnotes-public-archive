import { captureEvidence, test, expect } from "./helpers/test.ts";
import { join } from "node:path";
import type { Page, TestInfo } from "@playwright/test";
const base = "/sites/fable-patent";
test.beforeEach(({ page }) => {
  page.on("pageerror", (error) => {
    throw error;
  });
});
async function checkView(
  page: Page,
  info: TestInfo,
  view: string,
  selector: string,
) {
  const directory = info.outputPath("screens");
  for (const width of [1366, 390]) {
    await page.setViewportSize({ width, height: width === 1366 ? 900 : 844 });
    await page.locator(selector).first().scrollIntoViewIfNeeded();
    await captureEvidence(page, join(directory, `${view}-${width}.png`));
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  }
  await page.setViewportSize({ width: 1366, height: 900 });
}

test("table groups and compound cells share library identity and keep local phone scrolling", async ({
  page,
}, info) => {
  await page.route("**/api/topics/table-samples", async (route) => {
    const response = await route.fetch();
    const topic = await response.json();
    const { library } = topic;
    const key = Object.keys(library.renders).find((key) =>
      key.includes("cmp_table_sample"),
    )!;
    library.renders[key].minimumScale = 0.9;
    topic.content.chapters[0].blocks.push({
      type: "table",
      caption: "Formula line height",
      columns: ["Formula"],
      rows: [["CH2"], ["SO4^{2-}"]],
    });
    await route.fulfill({ response, json: topic });
  });
  await page.goto("/sites/table-samples/start");
  const table = page.getByRole("table", {
    name: "条件优化",
    exact: true,
    includeHidden: true,
  });
  await expect(table.locator('th[scope="colgroup"]')).toHaveCount(2);
  await expect(table.locator('th[scope="colgroup"]').last()).toHaveAttribute(
    "colspan",
    "2",
  );
  await expect(table.locator('th[scope="row"]')).toHaveCount(3);
  await expect(table.locator('[data-compound="cmp_table_sample"]')).toHaveCount(
    2,
  );
  await expect(table.locator(".table-structure svg")).toHaveCount(3);
  const scales = await table
    .locator(".table-structure svg")
    .evaluateAll((elements) =>
      elements.map(
        (svg) =>
          svg.getBoundingClientRect().width / Number(svg.getAttribute("width")),
      ),
    );
  expect(Math.min(...scales)).toBeGreaterThanOrEqual(0.899);
  expect(Math.max(...scales) - Math.min(...scales)).toBeLessThan(0.001);

  const formulas = page.getByRole("table", { name: "Formula line height" });
  await expect(formulas.locator("sub")).toHaveCount(2);
  await expect(formulas.locator("sup")).toHaveCount(1);
  const differences = await formulas
    .locator("tbody td")
    .evaluateAll(async (cells) => {
      await document.fonts.ready;
      const heights = cells.map((cell) => cell.getBoundingClientRect().height);
      // Compare each cell in place so its row borders are identical.
      cells[0].textContent = "CH₂";
      cells[1].textContent = "SO4^{2-}";
      return cells.map(
        (cell, i) => cell.getBoundingClientRect().height - heights[i],
      );
    });
  for (const difference of differences) expect(difference).toBeCloseTo(0, 1);

  await expect(table.locator("thead strong")).toHaveCount(1);
  await expect(
    table.locator("thead tr:last-child th").nth(2).locator("br"),
  ).toHaveCount(1);
  await expect(table.locator('tbody th[scope="rowgroup"]')).toHaveAttribute(
    "colspan",
    "5",
  );
  await expect(table.locator('tbody th[scope="rowgroup"] strong')).toHaveCount(
    1,
  );
  expect(
    await table
      .locator(".group-label")
      .evaluateAll((groups) =>
        groups.every(
          (label) =>
            label.getBoundingClientRect().width <
            label.parentElement!.getBoundingClientRect().width,
        ),
      ),
  ).toBe(true);
  await checkView(
    page,
    info,
    "optimization",
    'table:has(caption:text-is("条件优化"))',
  );
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await table.evaluate(
      (e) => e.parentElement!.scrollWidth > e.parentElement!.clientWidth,
    ),
  ).toBeTruthy();
  const artwork = await table
    .locator(".table-structure svg")
    .first()
    .innerHTML();
  await table.getByRole("button", { name: "放大结构" }).first().click();
  await expect(
    page.getByRole("dialog").locator(".library-canvas svg"),
  ).toBeVisible();
  expect(
    await page.getByRole("dialog").locator(".library-canvas svg").innerHTML(),
  ).toBe(artwork);
  await expect(table.locator(".table-structure svg")).toHaveCount(3);
  await checkView(page, info, "structure-dialog", '[role="dialog"]');
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("record, SAR, detail and compare views render published structures", async ({
  page,
}, info) => {
  await page.goto(base + "/examples");
  await expect(
    page.locator(".record-collection .table-structure svg").first(),
  ).toBeVisible();
  await checkView(page, info, "records", ".record-collection table");
  await page.goto(base + "/sar/oxygen");
  await expect(page.locator(".case-card .table-structure svg")).toHaveCount(2);
  await page.goto(base + "/examples?source=alpha&activity=A");
  await expect(
    page.locator(".record-collection .table-structure svg"),
  ).toHaveCount(3);
  await checkView(page, info, "sar", ".record-collection table");
  await page.goto(base + "/examples/1");
  await expect(
    page.locator(".record-fields .table-structure svg"),
  ).toBeVisible();
  await checkView(page, info, "record-detail", ".record-fields");
  await page.goto(base + "/examples/compare?ids=1,2");
  await expect(
    page.locator(".compare-column .table-structure svg"),
  ).toHaveCount(2);
});

test("record tables stack values and names and paginate twelve rows", async ({
  page,
}) => {
  await page.route("**/api/topics/fable-patent", async (route) => {
    const response = await route.fetch();
    const topic = await response.json();
    const collection = topic.content.data.collections.examples;
    collection.fields = collection.fields.filter((f: { key: string }) =>
      ["name", "smiles", "amount", "activity", "binding"].includes(f.key),
    );
    collection.fields.find((f: { key: string }) => f.key === "name").placement =
      "identifier";
    collection.fields.push({
      key: "readings",
      label: "IC50\n(nM)",
      kind: "text",
    });
    collection.fields.push({
      key: "annotation",
      label: "Details",
      kind: "text",
    });
    for (const record of collection.records) {
      record.annotation = "A long experimental annotation at 25 °C for 2 h";
      record.name = record.id === 1 ? "Sample A" : "";
      record.readings = "0.7\n8.2";
    }
    const extra = { ...collection.records[0], id: "2a", name: "Sample B" };
    collection.records.push(extra);
    collection.structureFigures[extra.id] = collection.structureFigures["1"];
    await route.fulfill({ response, json: topic });
  });
  await page.goto(base + "/examples");
  const rows = page.locator(".record-collection tbody tr");
  await expect(rows).toHaveCount(12);
  const first = rows.filter({
    has: page.locator('th[scope="row"] a[href$="/1"]'),
  });
  await expect(first.locator(".record-identifier strong")).toHaveCount(1);
  await expect(first.locator(".identifier-name")).toHaveCount(1);
  await expect(first.locator("td").nth(4).locator("br")).toHaveCount(1);
  await expect(first.locator("td").nth(5).locator(".quantity")).toHaveCount(2);

  for (const table of await page.locator(".record-collection table").all()) {
    expect(
      await table.evaluate(
        (e) => e.parentElement!.scrollWidth <= e.parentElement!.clientWidth,
      ),
    ).toBeTruthy();
  }
  await page.getByRole("button", { name: "下一页 →" }).click();
  await expect(rows).toHaveCount(1);
  expect(
    await rows
      .locator("th a")
      .evaluate(
        (e) =>
          e.getBoundingClientRect().height <=
          parseFloat(getComputedStyle(e).lineHeight),
      ),
  ).toBeTruthy();
  await page
    .getByRole("combobox", { name: "浏览方式", exact: true })
    .selectOption("cards");
  await expect(page.locator(".cards article")).toHaveCount(6);
  await page
    .getByRole("combobox", { name: "浏览方式", exact: true })
    .selectOption("table");
  await page.getByRole("searchbox", { name: "记录搜索" }).fill("2a");
  await expect(rows).toHaveCount(1);
  await expect(page.getByRole("navigation", { name: "分页" })).toHaveCount(0);
});

test("columns keep shared alignment and readable short text while comparisons stay together", async ({
  page,
}) => {
  await page.route("**/api/topics/table-samples", async (route) => {
    const response = await route.fetch();
    const topic = await response.json();
    topic.content.chapters[0].blocks = [
      {
        type: "table",
        caption: "Samples",
        columns: ["ID", "Description", "Series", "Readout"],
        rowHeader: true,
        rows: [
          [
            "1",
            "A long experimental annotation under several conditions",
            "甲基取代",
            "≥ 95%",
          ],
          ["2", "Short", "n", "≤ 20%"],
          ["3", "Brief", "含氟·甲基", "<0.1"],
          ["4", "Text", "甲基取代", "> 5 nM"],
          ["5", "Word", "n", "~ 3"],
        ],
      },
    ];
    await route.fulfill({ response, json: topic });
  });
  await page.goto("/sites/table-samples/start");
  const table = page.getByRole("table");
  await table.evaluate((table) => {
    table.parentElement!.style.width = "360px";
  });
  const rows = table.locator("tbody tr");
  await expect
    .soft(rows.nth(1).locator("td").first())
    .toHaveCSS("text-align", "start");
  const series = rows.first().locator("td").nth(1);
  const width = await series.evaluate((cell) => {
    const style = getComputedStyle(cell);
    return {
      actual: cell.getBoundingClientRect().width,
      minimum:
        4 * parseFloat(style.fontSize) +
        parseFloat(style.paddingLeft) +
        parseFloat(style.paddingRight),
    };
  });
  expect.soft(width.actual).toBeGreaterThanOrEqual(width.minimum);
  await expect.soft(table.locator(".quantity")).toHaveCount(5);
  for (const quantity of await table.locator(".quantity").all())
    await expect(quantity).toHaveCSS("white-space", "nowrap");
  expect(
    await table.evaluate(
      (e) => e.parentElement!.scrollWidth > e.parentElement!.clientWidth,
    ),
  ).toBeTruthy();
});

test("wide topic tables expand on demand with focus restoration and copy only non-structure tables", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const state = { copied: [] as string[], fail: false };
    (window as unknown as { __clip: typeof state }).__clip = state;
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          if (state.fail) throw new Error("denied");
          state.copied.push(text);
        },
      },
    });
  });

  // 1. Structure table at 390px: overflows -> expand dialog preserves structures and restores focus; copy is omitted.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/sites/table-samples/start");
  const structCard = page.locator("figure.figure-card--table").first();
  await expect(structCard).toHaveAttribute("data-table-scrolling", "");
  await expect(
    structCard.getByRole("button", { name: "复制表格" }),
  ).toHaveCount(0);
  const structExpand = structCard.getByRole("button", {
    name: "放大查看：条件优化",
  });
  await expect(structExpand).toBeVisible();
  await structExpand.click();
  const structDialog = page.getByRole("dialog", { name: "条件优化" });
  await expect(structDialog).toBeVisible();
  await expect(structDialog.locator(".table-structure svg")).toHaveCount(3);
  await expect(
    structDialog.getByRole("button", { name: "复制表格" }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(structDialog).toHaveCount(0);
  await expect(structExpand).toBeFocused();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);

  // 2. Narrow and wide pure-text topic tables: narrow has no expand button; wide has expand + copy with feedback.
  await page.route("**/api/topics/table-samples", async (route) => {
    const response = await route.fetch();
    const topic = await response.json();
    topic.content.sources = [
      { id: 1, title: "中性测试来源", kind: "测试", note: "测试出处说明" },
    ];
    topic.content.chapters[0].blocks = [
      {
        type: "table",
        caption: "窄表样本",
        columns: ["编号", "读数"],
        rows: [
          ["1", "12.5"],
          ["2", "18.0"],
        ],
      },
      {
        type: "table",
        caption: "宽表样本",
        columns: [
          "条目",
          "链接",
          "说明",
          "温度\n(°C)",
          "时间\n(h)",
          "收率\n(%)",
          "选择性",
          "溶剂体系",
          "催化剂",
          "配体",
          "添加剂",
          "氛围",
          "浓度\n(M)",
          "后处理",
          "纯度\n(%)",
          "备注",
        ],
        rowHeader: true,
        note: "表注：25 °C 条件下的中性样本。",
        rows: [
          [
            "S-1",
            { text: "查看详情", href: "/sites/table-samples/start" },
            "较长的实验条件与对照说明文字用于验证长文本列左对齐与自动换行",
            "25 °C",
            "2 h",
            "88 [1]",
            "96:4",
            "溶剂甲",
            "催化甲",
            "配体甲",
            "添加剂甲",
            "氮气",
            "0.25",
            "柱层析",
            "99.2",
            "中性记录一",
          ],
          [
            "S-2",
            { text: "第二条", href: "/sites/table-samples/start" },
            "第二组对照条件描述",
            "60 °C",
            "4 h",
            "91",
            "99:1",
            "溶剂乙",
            "催化乙",
            "配体乙",
            "添加剂乙",
            "氩气",
            "0.50",
            "重结晶",
            "99.8",
            "中性记录二",
          ],
        ],
      },
    ];
    await route.fulfill({ response, json: topic });
  });

  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto("/sites/table-samples/start");
  const cards = page.locator("figure.figure-card--table");
  const narrowCard = cards.nth(0);
  const wideCard = cards.nth(1);
  await expect(
    narrowCard.getByRole("button", { name: /放大查看/ }),
  ).toHaveCount(0);
  await expect(
    narrowCard.getByRole("button", { name: "复制表格" }),
  ).toBeVisible();

  await wideCard.getByRole("button", { name: "复制表格" }).click();
  await expect(wideCard.getByRole("status")).toHaveText("已复制");
  const copied = await page.evaluate(
    () => (window as unknown as { __clip: { copied: string[] } }).__clip.copied,
  );
  expect(copied.at(-1)).toContain("温度 (°C)");
  expect(copied.at(-1)).toContain("25 °C");
  expect(copied.at(-1)).toContain("88 [1]");
  expect(copied.at(-1)).not.toContain("\u00a0");

  await page.evaluate(() => {
    (window as unknown as { __clip: { fail: boolean } }).__clip.fail = true;
  });
  await wideCard.getByRole("button", { name: "复制表格" }).click();
  await expect(wideCard.getByRole("status")).toHaveText("复制失败");
  await page.evaluate(() => {
    (window as unknown as { __clip: { fail: boolean } }).__clip.fail = false;
  });

  for (const width of [1366, 390]) {
    await page.setViewportSize({ width, height: width === 1366 ? 900 : 844 });
    const expand = wideCard.getByRole("button", { name: "放大查看：宽表样本" });
    await expect(expand).toBeVisible();
    await expand.click();
    const dialog = page.getByRole("dialog", { name: "宽表样本" });
    await expect(dialog).toBeVisible();
    await expect(
      dialog.getByRole("link", { name: "查看详情" }),
    ).toHaveAttribute("href", "/sites/table-samples/start");
    await expect(
      dialog.locator("tbody tr").first().locator("td").nth(1),
    ).toHaveCSS("text-align", "start");
    await expect(dialog.getByText("表注：", { exact: false })).toBeVisible();
    await dialog.getByRole("button", { name: "查看来源 1" }).click();
    await expect(page.getByText("测试出处说明", { exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(expand).toBeFocused();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  }
});
