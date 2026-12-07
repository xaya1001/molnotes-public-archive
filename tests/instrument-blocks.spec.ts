import { RECORD_VERSION } from "../src/contracts/records.ts";
import { putRecords } from "./helpers/records.ts";
import { expect, test } from "./helpers/test.ts";

test("figures open in a zoomable viewer and report images that fail", async ({
  page,
}) => {
  await page.goto("/sites/instruments/instruments");
  const figure = page.getByRole("img", { name: /合成线段/ });
  await figure.scrollIntoViewIfNeeded();
  await expect
    .poll(() =>
      figure.evaluate((image: HTMLImageElement) => image.naturalWidth),
    )
    .toBeGreaterThan(0);
  // The closed viewer must not hold a second copy, which would load every
  // page image eagerly and make src-based locators ambiguous.
  await expect(page.locator('img[src$="sample.svg"]')).toHaveCount(1);
  const opener = page.getByRole("button", { name: "放大查看：合成图示" });
  await opener.focus();
  await opener.press("Enter");
  const viewer = page.getByRole("dialog", { name: "合成图示" });
  const fit = viewer.getByRole("button", { name: "适应窗口" });
  const close = viewer.getByRole("button", { name: "关闭图片" });
  await expect(fit).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(close).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(fit).toBeFocused();
  const image = viewer.getByRole("img");
  const fitted = (await image.boundingBox())!.width;
  await viewer.getByRole("button", { name: "放大图片" }).click();
  expect((await image.boundingBox())!.width).toBeGreaterThan(fitted);
  await fit.click();
  expect((await image.boundingBox())!.width).toBeCloseTo(fitted, 0);
  await page.keyboard.press("Escape");
  await expect(viewer).toBeHidden();
  await expect(opener).toBeFocused();

  await page.route("**/sample.svg", (route) => route.abort());
  await page.reload();
  await figure.scrollIntoViewIfNeeded();
  await page.getByRole("button", { name: "放大查看：合成图示" }).click();
  await expect(
    page.getByRole("dialog", { name: "合成图示" }).getByRole("alert"),
  ).toHaveText(/图片无法加载/);
  await close.click();
  await expect(opener).toBeFocused();
});

test("the data explorer sorts, keeps bounds marked and leaves missing cells out of the plot", async ({
  page,
}) => {
  await page.goto("/sites/instruments/observations");
  const explorer = page.getByRole("region", { name: "8 个样品的数据探索" });
  const rows = explorer.locator("tbody tr");
  const row = (name: string) =>
    rows.filter({ has: page.getByRole("button", { name, exact: true }) });
  await expect(rows).toHaveCount(8);
  await expect(row("苯酚")).toContainText(">10,000");
  await expect(row("乙酸")).toContainText("<50");
  await expect(row("乙醛")).toContainText("未测");
  await expect(row("丙酮")).toContainText("第二张表 110");
  await expect(row("乙醇")).not.toContainText("第二张表");

  await explorer.getByRole("button", { name: /^演示活性 A/ }).click();
  await expect(
    rows.first().getByRole("button", { name: "苯", exact: true }),
  ).toBeVisible();
  await expect(
    rows.last().getByRole("button", { name: "苯酚", exact: true }),
  ).toBeVisible();
  await explorer.getByRole("button", { name: /^演示活性 A/ }).click();
  await expect(
    rows.first().getByRole("button", { name: "苯酚", exact: true }),
  ).toBeVisible();
  await explorer.getByRole("button", { name: /^演示活性 B/ }).click();
  await expect(
    rows.first().getByRole("button", { name: "乙酸", exact: true }),
  ).toBeVisible();
  await expect(
    rows.last().getByRole("button", { name: "乙醛", exact: true }),
  ).toBeVisible();
  await explorer.getByRole("button", { name: /^演示活性 B/ }).click();
  await expect(
    rows.last().getByRole("button", { name: "乙醛", exact: true }),
  ).toBeVisible();

  const points = explorer.locator('svg g[role="button"]');
  await expect(points).toHaveCount(7);
  await expect(explorer.locator("polygon.mark.open")).toHaveCount(1);
  await expect(
    explorer.getByText("1 个样品在这两列里缺值或没有画出"),
  ).toBeVisible();
  await explorer.getByRole("combobox", { name: "纵轴" }).selectOption("b");
  await expect(points).toHaveCount(7);
  await expect(explorer.locator("polygon.mark.open")).toHaveCount(2);
  await expect(explorer.locator("circle.ring")).toHaveCount(2);
  const acetone = explorer.getByRole("button", { name: /^丙酮/ }).last();
  await expect(acetone).toHaveAccessibleName(/演示活性 B 1,100/);
  await explorer.getByRole("radio", { name: "第二张表的值" }).check();
  await expect(acetone).toHaveAccessibleName(/演示活性 B 110/);
  await expect(explorer.locator("circle.ring")).toHaveCount(2);

  await explorer
    .getByLabel("官能团")
    .selectOption({ label: "羰基与羧酸（3）" });
  await expect(rows).toHaveCount(3);
  const acetoneRowButton = row("丙酮").getByRole("button", {
    name: "丙酮",
    exact: true,
  });
  const aceticRowButton = row("乙酸").getByRole("button", {
    name: "乙酸",
    exact: true,
  });
  await expect(acetoneRowButton).toHaveAttribute("aria-pressed", "false");
  await acetoneRowButton.click();
  const detail = explorer.getByRole("region", { name: "所选样品" });
  const detailId = await detail.getAttribute("id");
  expect(detailId).toBeTruthy();
  await expect(acetoneRowButton).toHaveAttribute("aria-pressed", "true");
  await expect(acetoneRowButton).toHaveAttribute("aria-controls", detailId!);
  await expect(aceticRowButton).toHaveAttribute("aria-pressed", "false");
  await expect(acetone).toHaveAttribute("aria-pressed", "true");
  await expect(acetone).toHaveAttribute("aria-controls", detailId!);
  await expect(detail.getByRole("heading", { name: "丙酮" })).toBeVisible();
  await expect(detail).toContainText("第二张表 演示表 B，原写 110 nM");
  await expect(detail).toContainText("第一张表写 1.1 µM，第二张表写 110 nM");
  await expect(detail).toContainText("演示备注");
  await expect(detail.getByRole("img", { name: "丙酮二维结构" })).toBeVisible({
    timeout: 15_000,
  });
  await explorer.getByRole("link", { name: "查看下方详情" }).click();
  await expect(detail).toBeFocused();

  await explorer.getByLabel("官能团").selectOption("all");
  await explorer.getByRole("combobox", { name: "纵轴" }).selectOption("delta");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);

  const svg = explorer.getByRole("group", { name: /^散点图：/ });
  await svg.evaluate((el) => el.scrollIntoView({ block: "center" }));
  const benzenePoint = explorer.getByRole("button", { name: /^苯（/ });
  const benzeneMarkBox = (await benzenePoint.locator(".mark").boundingBox())!;
  const haloBoxes = await svg.locator(".hit-halo").evaluateAll((els) =>
    els.map((el) => {
      const rect = el.getBoundingClientRect();
      return { width: rect.width, height: rect.height };
    }),
  );
  expect(benzeneMarkBox.width).toBeLessThan(14);
  for (const box of haloBoxes) {
    expect(box.width).toBeGreaterThanOrEqual(40);
    expect(box.height).toBeGreaterThanOrEqual(40);
  }
  // Tapping outside the visual dot but inside the expanded hit halo selects the point.
  await page.mouse.click(
    benzeneMarkBox.x + benzeneMarkBox.width / 2 + 14,
    benzeneMarkBox.y + benzeneMarkBox.height / 2,
  );
  await expect(benzenePoint).toHaveAttribute("aria-pressed", "true");
  await expect(
    row("苯").getByRole("button", { name: "苯", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(detail.getByRole("heading", { name: "苯" })).toBeVisible();

  // Between dense neighbors (ethanol & propanol), tapping picks the nearest point.
  const ethanolPoint = explorer.getByRole("button", { name: /^乙醇：/ });
  const propanolPoint = explorer.getByRole("button", { name: /^丙醇：/ });
  const ethanolBox = (await ethanolPoint.locator(".mark").boundingBox())!;
  const propanolBox = (await propanolPoint.locator(".mark").boundingBox())!;
  const ex = ethanolBox.x + ethanolBox.width / 2;
  const ey = ethanolBox.y + ethanolBox.height / 2;
  const px = propanolBox.x + propanolBox.width / 2;
  const py = propanolBox.y + propanolBox.height / 2;
  await page.mouse.click(ex + (px - ex) * 0.25, ey + (py - ey) * 0.25);
  await expect(ethanolPoint).toHaveAttribute("aria-pressed", "true");
  await expect(detail.getByRole("heading", { name: "乙醇" })).toBeVisible();
  await page.mouse.click(ex + (px - ex) * 0.75, ey + (py - ey) * 0.75);
  await expect(propanolPoint).toHaveAttribute("aria-pressed", "true");
  await expect(detail.getByRole("heading", { name: "丙醇" })).toBeVisible();
});

test("the prediction matrix opens after every required cell and never fills an untested one", async ({
  page,
  request,
}) => {
  const endpoint = "/api/records/topics/instruments";
  await expect(
    await putRecords(request, endpoint, {
      data: {
        version: RECORD_VERSION,
        complete: [],
        bookmarks: [],
        notes: {},
        matrices: {},
      },
    }),
  ).toBeOK();
  const savedCells = async () =>
    (await (await request.get(endpoint)).json()).matrices.outcomes?.cells;
  await page.goto("/sites/instruments/observations");
  const grid = page.getByRole("region", { name: "演示矩阵" });
  async function predict(id: string, option: string) {
    const card = page.getByTestId(`matrix-${id}`);
    await card.getByRole("radio", { name: option, exact: true }).check();
    await card.getByRole("button", { name: "提交预测", exact: true }).click();
    return card;
  }
  await expect(grid).toHaveCount(0);
  await expect(page.getByText("A with X: turned blue.")).toHaveCount(0);
  const first = await predict("a:x", "变色");
  await expect(first.getByText("判断符合证据")).toBeVisible();
  await expect(first.getByText("A with X: turned blue.")).toBeVisible();
  await expect(first.getByRole("radio", { name: "变色" })).toBeDisabled();
  const second = await predict("b:y", "变色");
  await expect(second.getByText("再看证据")).toBeVisible();
  await expect(grid).toHaveCount(0);
  const third = await predict("c:z", "不变");
  await expect(third.getByText("再看证据")).toBeVisible();
  await expect(third.getByText("原文：未测")).toBeVisible();
  await expect(third.getByText("演示数据里没有做这一组。")).toBeVisible();

  await expect(grid).toBeVisible();
  await expect(grid.locator("tbody tr")).toHaveCount(3);
  await expect(grid.locator("tbody button")).toHaveCount(9);
  const cellAX = grid.getByRole("button", { name: "样品 A 对 试剂 X：变色" });
  const cellCZ = grid.getByRole("button", { name: "样品 C 对 试剂 Z：未测" });
  const cellAZ = grid.getByRole("button", { name: "样品 A 对 试剂 Z：变色" });
  await expect(cellAX).toContainText("你猜对");
  await expect(cellAX).toHaveAccessibleName("样品 A 对 试剂 X：变色（你猜对）");
  await expect(cellCZ).toContainText("你猜错");
  await expect(cellCZ).toHaveAccessibleName("样品 C 对 试剂 Z：未测（你猜错）");
  await expect(cellCZ).not.toContainText("不变");
  await expect(cellAZ).toHaveAccessibleName("样品 A 对 试剂 Z：变色");
  await expect(
    grid.getByRole("button", { name: /^样品 B 对 试剂 Z/ }),
  ).toContainText("仅见于图");
  await cellCZ.click();
  const detail = grid.getByRole("region", { name: "所选格子的证据" });
  const evidenceId = await detail.getAttribute("id");
  expect(evidenceId).toBeTruthy();
  await expect(cellCZ).toHaveAttribute("aria-pressed", "true");
  await expect(cellCZ).toHaveAttribute("aria-controls", evidenceId!);
  await expect(detail).toContainText("演示数据里没有做这一组。");
  await expect(detail).not.toContainText("turned blue");
  await cellAZ.click();
  await expect(detail).toHaveAttribute("id", evidenceId!);
  await expect(cellAZ).toHaveAttribute("aria-pressed", "true");
  await expect(cellAZ).toHaveAttribute("aria-controls", evidenceId!);
  await expect(cellCZ).toHaveAttribute("aria-pressed", "false");
  await expect(detail).toContainText("只做了一次，没有重复。");
  await expect(detail).toContainText("演示表 1，第 1 页");

  const jumpToEvidence = grid.getByRole("link", { name: "跳至证据" });
  await expect(jumpToEvidence).toHaveAttribute("href", `#${evidenceId}`);
  await jumpToEvidence.focus();
  await page.keyboard.press("Enter");
  await expect(detail).toBeFocused();
  await detail.getByRole("button", { name: "返回当前格" }).click();
  await expect(detail).toBeVisible();
  await expect(cellAZ).toBeFocused();
  await jumpToEvidence.focus();
  await page.keyboard.press("Enter");
  await expect(detail).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(detail).toHaveCount(0);
  await expect(cellAZ).toHaveAttribute("aria-pressed", "false");
  await expect(cellAZ).toBeFocused();
  await cellAZ.click();
  await jumpToEvidence.click();
  await expect(detail).toBeFocused();
  await detail.getByRole("button", { name: "关闭证据" }).click();
  await expect(detail).toHaveCount(0);
  await expect(cellAZ).toBeFocused();

  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  const stickyMetrics = await grid
    .locator(".matrix-scroll")
    .evaluate((wrap) => {
      const rowHeader = wrap.querySelector(
        'tbody th[scope="row"]',
      ) as HTMLElement;
      const style = getComputedStyle(rowHeader);
      // Ensure horizontal scrollability on 390px to verify sticky pinning behavior.
      const table = wrap.querySelector("table") as HTMLElement;
      const prevMinWidth = table.style.minWidth;
      table.style.minWidth = "560px";
      const beforeLeft = rowHeader.getBoundingClientRect().left;
      wrap.scrollLeft = 140;
      const afterLeft = rowHeader.getBoundingClientRect().left;
      const scrolled = wrap.scrollLeft;
      wrap.scrollLeft = 0;
      table.style.minWidth = prevMinWidth;
      return {
        position: style.position,
        left: style.left,
        backgroundColor: style.backgroundColor,
        beforeLeft,
        afterLeft,
        scrolled,
      };
    });
  expect(stickyMetrics.position).toBe("sticky");
  expect(stickyMetrics.left).toBe("0px");
  expect(stickyMetrics.backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
  expect(stickyMetrics.scrolled).toBeGreaterThan(0);
  expect(
    Math.abs(stickyMetrics.afterLeft - stickyMetrics.beforeLeft),
  ).toBeLessThanOrEqual(1);
  await page.setViewportSize({ width: 1280, height: 900 });

  await expect.poll(savedCells).toEqual({ "a:x": 0, "b:y": 0, "c:z": 1 });
  await first.getByRole("button", { name: "重新判断" }).click();
  await expect(grid).toHaveCount(0);
  await expect(first.getByRole("radio", { name: "变色" })).not.toBeChecked();
  await expect(first.getByRole("radio", { name: "变色" })).toBeEnabled();
  await expect.poll(savedCells).toEqual({ "b:y": 0, "c:z": 1 });
  await page.reload();
  await expect(page.getByTestId("matrix-a:x")).toBeVisible();
  await expect(
    page.getByTestId("matrix-a:x").getByRole("radio", { name: "变色" }),
  ).not.toBeChecked();
});
