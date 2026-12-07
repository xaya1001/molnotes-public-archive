import assert from "node:assert/strict";
import { test } from "node:test";
import { lineChartAxisBounds } from "../src/ui/line-chart-axis.ts";

const automatic = { min: undefined, max: undefined };
const fromZero = { min: 0, max: undefined };

test("the default bounds consider negative coordinates on each axis across series", () => {
  const line = { points: [{ x: -2, y: 4 }] };
  const readings = { points: [{ x: 3, y: -5 }], scatter: true };

  assert.deepEqual(lineChartAxisBounds([line], "x"), automatic);
  assert.deepEqual(lineChartAxisBounds([line], "y"), fromZero);
  assert.deepEqual(lineChartAxisBounds([readings], "x"), fromZero);
  assert.deepEqual(lineChartAxisBounds([line, readings], "y"), automatic);
});

test("all-negative axes remain automatic unless the caller fixes their bounds", () => {
  const series = [
    {
      points: [
        { x: -8, y: -9 },
        { x: -2, y: -3 },
      ],
    },
  ];

  assert.deepEqual(lineChartAxisBounds(series, "x"), automatic);
  assert.deepEqual(lineChartAxisBounds(series, "y"), automatic);
  assert.deepEqual(lineChartAxisBounds(series, "x", [-4, 2]), {
    min: -4,
    max: 2,
  });
  assert.deepEqual(lineChartAxisBounds(series, "y", [0, 5]), {
    min: 0,
    max: 5,
  });
});

test("nonnegative data keeps the zero baseline and ignores null y gaps", () => {
  const series = [
    {
      points: [
        { x: 1, y: 0 },
        { x: 2, y: null },
        { x: 4, y: 5 },
      ],
    },
  ];

  assert.deepEqual(lineChartAxisBounds(series, "x"), fromZero);
  assert.deepEqual(lineChartAxisBounds(series, "y"), fromZero);
  assert.deepEqual(
    lineChartAxisBounds(
      [
        {
          points: [
            { x: 1, y: null },
            { x: 2, y: -3 },
            { x: 4, y: 5 },
          ],
        },
      ],
      "y",
    ),
    automatic,
  );
});
