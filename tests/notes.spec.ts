import { putRecords } from "./helpers/records.ts";
import { test, expect, type Page } from "./helpers/test.ts";
import { figureViewKey } from "../shared/chemical-library/views.ts";
import type { PageLibrary } from "../shared/chemical-library/types.ts";
import { publishedCardPlans } from "../shared/chemical-library/published-card-plans.ts";
import {
  wideFigure,
  wideRender,
  wideSvg,
} from "./helpers/responsive-figure.ts";

async function readToEnd(page: Page) {
  // The current section is set after the reader restores its scroll position.
  await expect(
    page.locator('.section-toc [aria-current="location"]'),
  ).toHaveCount(1);
  await page.evaluate(() =>
    window.scrollTo({
      top: document.documentElement.scrollHeight,
      behavior: "instant",
    }),
  );
}

test("read, inspect a term and retain reading state across browser contexts", async ({
  page,
  browser,
}) => {
  await page.goto("/notes/reader-test/first");
  await expect(
    page.getByRole("heading", { name: "第一篇观察", exact: true }),
  ).toBeVisible();
  await expect(page.locator("figcaption", { hasText: "乙醇" })).toHaveCount(1);
  await page.getByRole("button", { name: "术语：样品" }).click();
  await expect(page.getByText("供观察的对象。", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await readToEnd(page);
  await expect
    .poll(
      async () =>
        (await (await page.request.get("/api/records/notes")).json())[
          "/notes/reader-test/first"
        ]?.read,
    )
    .toBe(true);
  await page.reload();
  const context = await browser.newContext();
  try {
    const other = await context.newPage();
    await other.goto(new URL("/notes/reader-test/", page.url()).href);
    await expect(
      other.getByText("写于 2026-10-16 · 读过", { exact: true }),
    ).toBeVisible();
  } finally {
    await context.close();
  }
});
test("mobile reading keeps sources collapsed, supports search and avoids horizontal overflow", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/notes/reader-test/first?q=ethanol");
  await expect(
    page.getByRole("heading", { name: "第一篇观察", exact: true }),
  ).toBeVisible();
  await expect(page.locator("details.note-sources")).not.toHaveAttribute(
    "open",
  );
  await expect(
    page.getByText("中性测试样本。", { exact: true }),
  ).not.toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    )
    .toBe(true);
  await page.getByText("资料来源", { exact: true }).first().click();
  await expect(page.getByText("中性测试样本。", { exact: true })).toBeVisible();
});
test("the notebook shelf switches sets while the entry filter stays within the current set", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto("/notes/reader-test/second");
  const sidebar = page.getByRole("navigation", { name: "笔记目录" });
  const shelf = page.getByRole("navigation", { name: "笔记书架" });
  const books = shelf.getByRole("link");
  await expect(books).toHaveCount(1);
  await shelf.getByRole("button").click();
  await expect(books).toHaveCount(2);
  await expect(shelf.locator('[aria-current="true"]')).toHaveAttribute(
    "href",
    "/notes/reader-test/",
  );
  const second = sidebar.locator('[aria-current="page"]');
  await expect(second).toHaveAttribute("href", "/notes/reader-test/second");
  await expect(second.locator(".sidebar-number")).toHaveText("02");
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(second.locator('[data-state="read"]')).toHaveCount(1);
  const filter = page.getByRole("searchbox", { name: "筛选篇目" });
  await filter.fill("第一");
  await expect(sidebar.locator(".sidebar-item")).toHaveCount(1);
  await expect(sidebar.locator(".sidebar-item")).toHaveAttribute(
    "href",
    "/notes/reader-test/first",
  );
  await filter.fill("ethanol");
  await sidebar.locator('.notes-hits a[href*="/reader-test/first"]').click();
  await expect(page).toHaveURL(/\/notes\/reader-test\/first\?q=ethanol$/);
  await filter.press("Escape");
  await expect(page).toHaveURL(/\/notes\/reader-test\/first$/);
  await filter.fill("有出处");
  await expect(sidebar.getByRole("link")).toHaveCount(0);
  await expect(books).toHaveCount(2);
  await books.nth(1).click();
  await expect(page).toHaveURL(/\/notes\/cited-reading\/$/);
  await expect(filter).toHaveValue("");
  await expect(books).toHaveCount(1);
  await expect(shelf.locator('[aria-current="true"]')).toHaveAttribute(
    "href",
    "/notes/cited-reading/",
  );
  await expect(sidebar.getByRole("link")).toHaveCount(2);
  await expect(sidebar.getByRole("link").last()).toHaveAttribute(
    "href",
    "/notes/cited-reading/sources",
  );
});

test("author addresses use the unknown-page path without creating reading records", async ({
  page,
}) => {
  await page.goto("/notes/reader-test/author/plan");
  await expect(page.locator(".note-article")).toHaveCount(0);
  await expect(page.locator("main article > p a")).toHaveAttribute(
    "href",
    "/notes/",
  );
  expect(
    Object.keys(await (await page.request.get("/api/records/notes")).json()),
  ).not.toContain("/notes/reader-test/author/plan");
  expect(
    (await page.request.get("/api/notes/reader-test/author/plan")).status(),
  ).toBe(404);
});

for (const viewport of [
  { width: 1366, height: 900 },
  { width: 390, height: 844 },
]) {
  test(`shelf and current entries remain accessible at ${viewport.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.route("**/api/records/notes", (route) =>
      route.fulfill({
        json: {
          "/notes/reader-test/first": { opened: 200, read: true },
          "/notes/cited-reading/sources": { opened: 100, read: true },
        },
      }),
    );
    await page.goto("/notes/cited-reading/sources");
    if (viewport.width < 960)
      await page
        .locator('.notes-subbar button[aria-haspopup="dialog"]')
        .click();
    const shelf = page.locator(".sidebar-shelf");
    await expect(shelf.getByRole("link")).toHaveCount(1);
    await shelf.getByRole("button").click();
    await expect(shelf.getByRole("link")).toHaveCount(2);
    await expect(shelf.locator('[aria-current="true"]')).toHaveAttribute(
      "href",
      "/notes/cited-reading/",
    );
    await expect(shelf.locator(".shelf-progress")).toHaveText(["1/1", "1/2"]);
    await expect(
      page.locator('.section-sidebar-scroll [aria-current="page"]'),
    ).toBeInViewport({ ratio: 1 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    if (viewport.width < 960) {
      await shelf.locator('a[href="/notes/reader-test/"]').click();
      await expect(page.getByRole("dialog", { name: "笔记目录" })).toBeHidden();
      await expect(page).toHaveURL(/\/notes\/reader-test\/$/);
    }
  });
}

test("a long current notebook scrolls its entries without moving the shelf or filter", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/api/notes", async (route) => {
    const response = await route.fetch();
    const notebook = await response.json();
    const sample = notebook.notes.find(
      (note: { path: string }) => note.path === "/notes/reader-test/second",
    );
    for (let order = 3; order <= 30; order++)
      notebook.notes.push({
        ...sample,
        slug: `entry-${order}`,
        path: `/notes/reader-test/entry-${order}`,
        title: `观察记录 ${order}`,
        order,
      });
    await route.fulfill({ json: notebook });
  });
  await page.goto("/notes/reader-test/entry-30");
  await page.locator('.notes-subbar button[aria-haspopup="dialog"]').click();
  await page
    .getByRole("dialog")
    .evaluate((element) =>
      Promise.all(element.getAnimations().map((motion) => motion.finished)),
    );
  const current = page.locator('.section-sidebar-scroll [aria-current="page"]');
  await expect(current).toBeInViewport({ ratio: 1 });
  const shelf = page.locator(".sidebar-shelf");
  const filter = page.getByRole("searchbox", { name: "筛选篇目" });
  const before = [await shelf.boundingBox(), await filter.boundingBox()];
  const scroller = page.locator(".section-sidebar-scroll");
  expect(
    await scroller.evaluate((element) => element.scrollTop),
  ).toBeGreaterThan(0);
  await scroller.evaluate((element) => {
    element.scrollTop = 0;
  });
  expect([await shelf.boundingBox(), await filter.boundingBox()]).toEqual(
    before,
  );
  await expect(shelf.getByRole("link").last()).toBeInViewport({ ratio: 1 });
});

test("notebook requests metadata and current body only, retries body, then lazily searches direct query links", async ({
  page,
}) => {
  const requested: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "GET")
      requested.push(new URL(request.url()).pathname);
  });
  let fail = true;
  await page.route("**/api/notes/reader-test/first", async (route) => {
    if (fail) {
      fail = false;
      await route.fulfill({ status: 503, json: { error: "offline" } });
    } else await route.continue();
  });
  await page.goto("/notes/reader-test/first");
  await expect(page.getByRole("alert")).toBeVisible();
  expect(requested).not.toContain("/api/index");
  expect(requested).not.toContain("/api/notes/reader-test/second");
  await page.getByRole("alert").getByRole("button").click();
  await expect(page.locator(".compiled-prose")).toBeVisible();

  const metadata = await (await page.request.get("/api/notes")).json();
  expect(
    metadata.notes.every(
      (note: Record<string, unknown>) => !("html" in note) && !("text" in note),
    ),
  ).toBe(true);
  await page.goto(
    `/notes/reader-test/first?q=${encodeURIComponent("观察对象")}`,
  );
  await expect(
    page.locator('.notes-hits a[href*="/reader-test/first"]'),
  ).toHaveCount(1);
  const marks = page.locator(".compiled-prose mark[data-match]");
  await expect(marks).toHaveText(["观察", "对象", "观察", "对象"]);
  await expect(marks.first()).toBeInViewport();
  const sources = page.locator("details.note-sources");
  await expect(sources).not.toHaveAttribute("open");
  await page.getByRole("button", { name: "下一处" }).click();
  await expect(sources).toHaveAttribute("open", "");
  await expect(marks.nth(2)).toBeInViewport();
  expect(requested).toContain("/api/index");
  await page.locator(".pager a").click();
  await expect(page).toHaveURL(/\/notes\/reader-test\/second$/);
  await expect(page.locator(".compiled-prose")).toBeVisible();
  expect(requested).toContain("/api/notes/reader-test/second");
});

for (const viewport of [
  { width: 1366, height: 900 },
  { width: 390, height: 844 },
]) {
  test(`offscreen chemical artwork loads on approach at ${viewport.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    const library: PageLibrary = await (
      await page.request.get("/api/library")
    ).json();
    const near = { ref: "cmp_table_sample" };
    const far = { ref: wideFigure.id, caption: "Wide sample" };
    library.entries[far.ref] = wideFigure;
    library.renders![figureViewKey(far)] = {
      ...wideRender,
      cardPlans: publishedCardPlans(wideSvg),
    };
    let requests = 0;
    await page.route(`**${wideRender.asset}`, (route) => {
      requests++;
      return route.fulfill({ contentType: "image/svg+xml", body: wideSvg });
    });
    await page.route("**/api/notes/reader-test/first", async (route) => {
      const body = await (await route.fetch()).json();
      await route.fulfill({
        json: {
          ...body,
          library,
          molecules: [],
          html:
            '<div id="near"></div>' +
            "<p>Reading sample.</p>".repeat(100) +
            '<h2 id="section-far">Details</h2><div id="far"></div><p>End of sample.</p>',
          sections: [{ id: "section-far", level: 2, title: "Details" }],
          diagrams: [
            { id: "near", kind: "library", reference: near },
            { id: "far", kind: "library", reference: far },
          ],
        },
      });
    });
    await page.goto("/notes/reader-test/first");
    await expect(page.locator("#near svg")).toBeInViewport();
    const figure = page.locator("#far figure");
    const canvas = figure.getByRole("group", { name: wideFigure.title });
    const caption = figure.locator("figcaption");
    await expect(caption).toHaveText(far.caption);
    expect(
      await figure.evaluate((el) => el.getBoundingClientRect().top),
    ).toBeGreaterThan(2 * viewport.height);
    expect(requests).toBe(0);
    await expect(canvas.locator("svg")).toHaveCount(0);
    const reserved = await canvas.evaluate((el) => el.clientHeight);
    expect(reserved).toBe(viewport.width === 390 ? 240 : 160);
    if (viewport.width === 1366)
      await page.locator('nav.section-toc a[href="#section-far"]').click();
    else await canvas.scrollIntoViewIfNeeded();
    await expect(canvas.locator("svg")).toBeInViewport();
    expect(requests).toBe(1);
    expect(await canvas.evaluate((el) => el.clientHeight)).toBe(reserved);
    if (viewport.width === 390) {
      await canvas.focus();
      await page.keyboard.press("ArrowRight");
      await expect
        .poll(() => canvas.evaluate((el) => el.scrollLeft))
        .toBeGreaterThan(0);
    }
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(viewport.width);
    if (viewport.width === 1366) {
      await page.goto("/notes/reader-test/first#section-far");
      await expect(canvas.locator("svg")).toBeInViewport();
    } else {
      await page.reload();
      await expect(canvas.locator("svg")).toBeInViewport();
      await page.goto("/notes/reader-test/first?q=Details");
      await expect(page.locator("#section-far mark")).toBeInViewport();
      await expect(canvas.locator("svg")).toBeInViewport();
    }
  });
}

test("async body restores a direct hash and device reading position", async ({
  page,
}) => {
  const response = await page.request.get("/api/notes/reader-test/first");
  const body = await response.json();
  const section = body.sections.at(-1).id;
  const bodyURL = "**/api/notes/reader-test/first";
  const openWithPendingBody = async (path: string) => {
    const requested = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    await page.route(bodyURL, async (route) => {
      requested.resolve();
      await release.promise;
      await route.fulfill({
        body: JSON.stringify(body),
        contentType: "application/json",
      });
    });
    try {
      await page.goto(path);
      await requested.promise;
      await expect(page.locator(".compiled-prose")).toHaveCount(0);
      const loaded = page.waitForResponse((result) =>
        result.url().endsWith("/api/notes/reader-test/first"),
      );
      release.resolve();
      await loaded;
    } finally {
      release.resolve();
      await page.unroute(bodyURL);
    }
  };
  await openWithPendingBody(
    `/notes/reader-test/first#${encodeURIComponent(section)}`,
  );
  await expect(page.locator(`details:has(#${section})`)).toHaveAttribute(
    "open",
    "",
  );
  await expect(page.locator(`#${section}`)).toBeInViewport();
  await page.addInitScript(() =>
    localStorage.setItem("notes/scroll:/notes/reader-test/first", "160"),
  );
  await openWithPendingBody("/notes/reader-test/first");
  await expect(page.locator(".compiled-prose")).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => window.scrollY))
    .toBeGreaterThan(100);
});

test("two notebook tabs preserve opened and read entries for different notes", async ({
  page,
  context,
}) => {
  const endpoint = "/api/records/notes";
  await putRecords(page.request, endpoint, { data: {} });
  await page.goto("/notes/reader-test/first");
  await expect(page.locator(".compiled-prose")).toBeVisible();
  await expect
    .poll(
      async () =>
        (await (await page.request.get(endpoint)).json())[
          "/notes/reader-test/first"
        ]?.opened ?? 0,
    )
    .toBeGreaterThan(0);
  const other = await context.newPage();
  try {
    await other.goto("/notes/reader-test/second");
    await expect(other.locator(".compiled-prose")).toBeVisible();
    await expect
      .poll(
        async () =>
          (await (await page.request.get(endpoint)).json())[
            "/notes/reader-test/second"
          ]?.opened ?? 0,
      )
      .toBeGreaterThan(0);
    await readToEnd(page);
    await expect
      .poll(
        async () =>
          (await (await page.request.get(endpoint)).json())[
            "/notes/reader-test/first"
          ]?.read,
      )
      .toBe(true);
    await readToEnd(other);
    await expect
      .poll(
        async () =>
          (await (await page.request.get(endpoint)).json())[
            "/notes/reader-test/second"
          ]?.read,
      )
      .toBe(true);
    const saved = await (await page.request.get(endpoint)).json();
    for (const slug of ["first", "second"]) {
      expect(saved[`/notes/reader-test/${slug}`].opened).toBeGreaterThan(0);
      expect(saved[`/notes/reader-test/${slug}`].read).toBe(true);
    }
  } finally {
    await other.close();
  }
});

test("note markdown wide tables expand in dialog with terms, citations, copy feedback and original order", async ({
  page,
}) => {
  page.on("pageerror", (error) => {
    throw error;
  });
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

  await page.route("**/api/notes/reader-test/first", async (route) => {
    const body = await (await route.fetch()).json();
    await route.fulfill({
      json: {
        ...body,
        molecules: [],
        diagrams: [],
        citations: {
          "c-1": {
            type: "pdf",
            title: "样本手册",
            kind: "手册",
            first: 1,
            last: 1,
            pages: [
              {
                page: 1,
                size: [160, 80],
                image: "/sites/instruments/static/sample.svg",
              },
            ],
          },
        },
        html: [
          '<h2 id="narrow">窄表</h2>',
          "<p>前文段落。</p>",
          '<div class="table-scroll"><table><thead><tr><th>编号</th><th style="text-align: right">值</th></tr></thead><tbody><tr><td>1</td><td style="text-align: right">10</td></tr></tbody></table></div>',
          '<h2 id="wide">宽表对照</h2>',
          "<p>宽表前段落。</p>",
          '<div class="table-scroll"><table><thead><tr>' +
            '<th>编号</th><th>术语</th><th>出处</th><th>链接</th><th style="text-align: right">温度</th>' +
            "<th>时间</th><th>收率</th><th>指标A</th><th>指标B</th><th>批次号</th>" +
            "<th>浓度</th><th>纯度</th><th>转化率</th><th>副产物</th><th>选择性</th><th>常数K</th><th>半衰期</th><th>备注编码</th>" +
            "</tr></thead><tbody><tr>" +
            '<td>A-1</td><td><button type="button" class="term" data-term="样品">样品</button></td>' +
            '<td><button type="button" class="cite" data-cite="c-1">手册 p.1</button></td>' +
            '<td><a href="/notes/reader-test/second">第二篇</a></td>' +
            '<td style="text-align: right">25 °C</td><td>2 h</td><td>88%</td><td>12.50 ± 0.15 nM</td><td>48.20 ± 0.30 nM</td>' +
            "<td>CAT-2026-0001</td><td>0.25 M</td><td>99.10%</td><td>95.00%</td><td>2.40%</td><td>98.50%</td><td>14.20 µM</td><td>6.80 h</td>" +
            "<td>BATCH-2026-SAMPLE-WIDE-01</td>" +
            "</tr></tbody></table></div>",
          "<p>宽表后段落。</p>",
        ].join(""),
      },
    });
  });

  for (const width of [1366, 390]) {
    await page.setViewportSize({ width, height: width === 1366 ? 900 : 844 });
    await page.goto("/notes/reader-test/first");
    const cards = page.locator(".compiled-prose figure.figure-card--table");
    const narrowCard = cards.nth(0);
    const wideCard = cards.nth(1);

    await expect(
      narrowCard.getByRole("button", { name: /放大查看/ }),
    ).toBeHidden();
    await expect(
      narrowCard.getByRole("button", { name: "复制表格" }),
    ).toBeVisible();

    const expand = wideCard.getByRole("button", { name: "放大查看：宽表对照" });
    await expect(expand).toBeVisible();

    await wideCard.getByRole("button", { name: "复制表格" }).click();
    await expect(wideCard.getByRole("status")).toHaveText("已复制");
    const copied = await page.evaluate(
      () =>
        (window as unknown as { __clip: { copied: string[] } }).__clip.copied,
    );
    expect(copied.at(-1)).toContain("A-1\t样品\t手册 p.1\t第二篇\t25 °C");

    const orderBefore = await page
      .locator(".compiled-prose")
      .evaluate((el) =>
        [...el.children].map(
          (child) =>
            child.tagName + ":" + (child.textContent?.slice(0, 5) ?? ""),
        ),
      );

    await expand.click();
    const dialog = page.getByRole("dialog", { name: "宽表对照" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("link", { name: "第二篇" })).toHaveAttribute(
      "href",
      "/notes/reader-test/second",
    );
    await expect(dialog.locator("thead th").nth(4)).toHaveCSS(
      "text-align",
      "right",
    );

    await dialog.getByRole("button", { name: "样品" }).click();
    await expect(
      page.getByText("供观察的对象。", { exact: true }),
    ).toBeVisible();
    await page.keyboard.press("Escape");

    await dialog.getByRole("button", { name: "手册 p.1" }).click();
    await expect(page.getByRole("dialog", { name: "样本手册" })).toBeVisible();
    await page.keyboard.press("Escape");

    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(expand).toBeFocused();

    const orderAfter = await page
      .locator(".compiled-prose")
      .evaluate((el) =>
        [...el.children].map(
          (child) =>
            child.tagName + ":" + (child.textContent?.slice(0, 5) ?? ""),
        ),
      );
    expect(orderAfter).toEqual(orderBefore);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  }
});
