<script setup lang="ts">
import FigureCard from "./FigureCard.vue";
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import * as echarts from "echarts/core";
import { LineChart, ScatterChart } from "echarts/charts";
import {
  GridComponent,
  LegendComponent,
  TooltipComponent,
} from "echarts/components";
import { SVGRenderer } from "echarts/renderers";
import type { EChartsType } from "echarts/core";
import { lineChartAxisBounds } from "./line-chart-axis.ts";
import { downloadFile } from "./notify.ts";

echarts.use([
  LineChart,
  ScatterChart,
  GridComponent,
  LegendComponent,
  TooltipComponent,
  SVGRenderer,
]);

export interface ChartPoint {
  x: number;
  y: number | null;
}

/** One plotted series: a line, or scattered points such as measured readings. */
export interface ChartSeries {
  name: string;
  points: ChartPoint[];
  scatter?: boolean;
}

const props = defineProps<{
  /** The single series, when `series` is not given. */
  points?: ChartPoint[];
  /** Several named series with a legend; scatter ones are drawn as points only. */
  series?: ChartSeries[];
  caption?: string;
  xLabel: string;
  yLabel: string;
  /** Fixed axis range; otherwise the axis follows the data, starting at 0 for nonnegative values. */
  xDomain?: readonly [number, number];
  yDomain?: readonly [number, number];
}>();

const MISSING_LABEL = "未测 / 缺失";
const SVG_NS = "http://www.w3.org/2000/svg";

const paletteTokens = [
  "--accent",
  "--ink",
  "--success",
  "--danger",
  "--ink-muted",
] as const;

const element = ref<HTMLElement | null>(null);
const height = ref(220);
const hiddenSeries = ref<Record<string, boolean>>({});
const activeSeriesName = ref<string | null>(null);
const activePointIndex = ref<number | null>(null);
const dataTableOpen = ref(false);
let chart: EChartsType | undefined;
let resizeObserver: ResizeObserver | undefined;

const normalizedSeries = computed<ChartSeries[]>(
  () => props.series ?? [{ name: props.yLabel, points: props.points ?? [] }],
);
const showLegend = computed(() => normalizedSeries.value.length > 1);
const visibleSeries = computed(() =>
  normalizedSeries.value.filter((item) => !hiddenSeries.value[item.name]),
);

function formatValue(value: number) {
  if (!Number.isFinite(value)) return String(value);
  const normalized = Number(value.toPrecision(12));
  return Object.is(normalized, -0) ? "0" : String(normalized);
}

function formatPointY(value: number | null) {
  return value === null ? MISSING_LABEL : formatValue(value);
}

function formatCsvNumber(value: number) {
  if (!Number.isFinite(value)) return "";
  return Object.is(value, -0) ? "0" : String(value);
}

function escapeCsvCell(value: string) {
  return /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

function exportBaseName() {
  const raw = (props.caption || `${props.yLabel}-${props.xLabel}`).trim();
  const safe = raw
    .replace(/[\\/:*?"<>|\s]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return safe || "chart";
}

function seriesColorToken(index: number) {
  return `var(${paletteTokens[index % paletteTokens.length]})`;
}

const activeEntry = computed(() => {
  if (activePointIndex.value === null) return null;
  const available = visibleSeries.value.filter(
    (item) => item.points.length > 0,
  );
  if (!available.length) return null;
  const current =
    available.find((item) => item.name === activeSeriesName.value) ??
    available[0];
  const index = Math.max(
    0,
    Math.min(activePointIndex.value, current.points.length - 1),
  );
  return {
    series: current,
    seriesIndex: normalizedSeries.value.indexOf(current),
    index,
    point: current.points[index],
    total: current.points.length,
  };
});

const activeReadout = computed(() => {
  if (activePointIndex.value === null) return "";
  const entry = activeEntry.value;
  if (!entry) return visibleSeries.value.length ? "" : "当前未显示任何序列";
  const prefix = showLegend.value ? `${entry.series.name}，` : "";
  return `${prefix}第 ${entry.index + 1}/${entry.total} 点：${props.xLabel} ${formatValue(entry.point.x)}，${props.yLabel} ${formatPointY(entry.point.y)}`;
});

function syncActivePoint() {
  if (activePointIndex.value === null) return;
  const entry = activeEntry.value;
  if (!entry) return;
  activeSeriesName.value = entry.series.name;
  activePointIndex.value = entry.index;
}

function syncTooltip() {
  const entry = activeEntry.value;
  if (!chart || !entry || entry.seriesIndex < 0) return;
  if (entry.point.y === null) {
    chart.dispatchAction({ type: "hideTip" });
    chart.dispatchAction({ type: "updateAxisPointer", currTrigger: "leave" });
    return;
  }
  chart.dispatchAction({
    type: "showTip",
    seriesIndex: entry.seriesIndex,
    dataIndex: entry.index,
  });
}

function toggleSeries(name: string) {
  hiddenSeries.value = {
    ...hiddenSeries.value,
    [name]: !hiddenSeries.value[name],
  };
  syncActivePoint();
  render();
  syncTooltip();
}

function onChartFocus() {
  if (activePointIndex.value === null) {
    const first = visibleSeries.value.find((item) => item.points.length > 0);
    if (!first) return;
    activeSeriesName.value = first.name;
    activePointIndex.value = 0;
  } else {
    syncActivePoint();
  }
  syncTooltip();
}

function onChartKeydown(event: KeyboardEvent) {
  const available = visibleSeries.value.filter(
    (item) => item.points.length > 0,
  );
  if (!available.length) return;
  const currentSeriesIndex = Math.max(
    0,
    available.findIndex((item) => item.name === activeSeriesName.value),
  );
  let targetSeries = available[currentSeriesIndex];
  let index = activePointIndex.value ?? 0;
  switch (event.key) {
    case "ArrowRight":
      event.preventDefault();
      index = Math.min(targetSeries.points.length - 1, index + 1);
      break;
    case "ArrowLeft":
      event.preventDefault();
      index = Math.max(0, index - 1);
      break;
    case "Home":
      event.preventDefault();
      index = 0;
      break;
    case "End":
      event.preventDefault();
      index = targetSeries.points.length - 1;
      break;
    case "ArrowDown":
      if (available.length <= 1) return;
      event.preventDefault();
      targetSeries = available[(currentSeriesIndex + 1) % available.length];
      index = Math.min(index, targetSeries.points.length - 1);
      break;
    case "ArrowUp":
      if (available.length <= 1) return;
      event.preventDefault();
      targetSeries =
        available[
          (currentSeriesIndex - 1 + available.length) % available.length
        ];
      index = Math.min(index, targetSeries.points.length - 1);
      break;
    default:
      return;
  }
  activeSeriesName.value = targetSeries.name;
  activePointIndex.value = index;
  syncTooltip();
}

function token(name: string) {
  if (!element.value) throw new Error("Chart mount element is missing");
  return getComputedStyle(element.value).getPropertyValue(name).trim();
}

function paletteValues() {
  return [
    token("--accent"),
    token("--ink"),
    token("--success") || "#2a7",
    token("--danger") || "#c33",
    token("--ink-muted"),
  ];
}

function estimateTextWidth(text: string) {
  let width = 0;
  for (const ch of text) width += ch.charCodeAt(0) > 0xff ? 12 : 7;
  return width;
}

function exportSvg() {
  if (!element.value || !visibleSeries.value.length) return;
  const sourceSvg = element.value.querySelector("svg");
  if (!sourceSvg) return;
  const svg = sourceSvg.cloneNode(true) as SVGSVGElement;

  const surface = token("--surface") || "#fffdf9";
  const ink = token("--ink") || "#1c1e22";
  const font = (token("--font-sans") || "sans-serif").replaceAll('"', "'");
  const palette = paletteValues();

  svg.setAttribute("xmlns", SVG_NS);
  svg.setAttribute("font-family", font);

  const viewBoxParts = (svg.getAttribute("viewBox") ?? "")
    .trim()
    .split(/\s+/)
    .map(Number);
  const width =
    Number(svg.getAttribute("width")) ||
    (viewBoxParts.length === 4 ? viewBoxParts[2] : 0) ||
    element.value.clientWidth ||
    600;
  const baseHeight =
    Number(svg.getAttribute("height")) ||
    (viewBoxParts.length === 4 ? viewBoxParts[3] : 0) ||
    height.value;

  let legendHeight = 0;
  const legendItems: {
    x: number;
    y: number;
    color: string;
    name: string;
    scatter?: boolean;
  }[] = [];

  if (showLegend.value) {
    const startX = 16;
    const maxX = Math.max(200, width - 16);
    let cursorX = startX;
    let row = 0;
    const rowStep = 22;
    for (const item of visibleSeries.value) {
      const seriesIndex = normalizedSeries.value.indexOf(item);
      const itemWidth = 22 + estimateTextWidth(item.name) + 16;
      if (cursorX > startX && cursorX + itemWidth > maxX) {
        row += 1;
        cursorX = startX;
      }
      legendItems.push({
        x: cursorX,
        y: 18 + row * rowStep,
        color: palette[Math.max(0, seriesIndex) % palette.length],
        name: item.name,
        scatter: item.scatter,
      });
      cursorX += itemWidth;
    }
    legendHeight = 12 + (row + 1) * rowStep;
  }

  const totalHeight = baseHeight + legendHeight;
  svg.setAttribute("width", String(width));
  svg.setAttribute("height", String(totalHeight));
  svg.setAttribute("viewBox", `0 0 ${width} ${totalHeight}`);

  const existingChildren = [...svg.childNodes];
  if (legendHeight > 0) {
    const shifted = document.createElementNS(SVG_NS, "g");
    shifted.setAttribute("transform", `translate(0, ${legendHeight})`);
    for (const child of existingChildren) shifted.appendChild(child);
    svg.appendChild(shifted);
  }

  const bg = document.createElementNS(SVG_NS, "rect");
  bg.setAttribute("x", "0");
  bg.setAttribute("y", "0");
  bg.setAttribute("width", String(width));
  bg.setAttribute("height", String(totalHeight));
  bg.setAttribute("fill", surface);
  svg.insertBefore(bg, svg.firstChild);

  if (legendItems.length) {
    const legendGroup = document.createElementNS(SVG_NS, "g");
    legendGroup.setAttribute("font-family", font);
    legendGroup.setAttribute("font-size", "12");
    legendGroup.setAttribute("fill", ink);
    for (const item of legendItems) {
      if (item.scatter) {
        const diamond = document.createElementNS(SVG_NS, "polygon");
        const cx = item.x + 6;
        const cy = item.y - 4;
        diamond.setAttribute(
          "points",
          `${cx},${cy - 4} ${cx + 4},${cy} ${cx},${cy + 4} ${cx - 4},${cy}`,
        );
        diamond.setAttribute("fill", item.color);
        legendGroup.appendChild(diamond);
      } else {
        const line = document.createElementNS(SVG_NS, "line");
        line.setAttribute("x1", String(item.x));
        line.setAttribute("y1", String(item.y - 4));
        line.setAttribute("x2", String(item.x + 14));
        line.setAttribute("y2", String(item.y - 4));
        line.setAttribute("stroke", item.color);
        line.setAttribute("stroke-width", "2");
        legendGroup.appendChild(line);
      }
      const label = document.createElementNS(SVG_NS, "text");
      label.setAttribute("x", String(item.x + 20));
      label.setAttribute("y", String(item.y));
      label.textContent = item.name;
      legendGroup.appendChild(label);
    }
    svg.insertBefore(legendGroup, bg.nextSibling);
  }

  const serialized =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    new XMLSerializer().serializeToString(svg);
  downloadFile(
    serialized,
    `${exportBaseName()}.svg`,
    "image/svg+xml;charset=utf-8",
  );
}

function exportCsv() {
  if (!visibleSeries.value.length) return;
  const rows: string[][] = [["序列", props.xLabel, props.yLabel]];
  for (const item of visibleSeries.value) {
    for (const point of item.points) {
      rows.push([
        item.name,
        formatCsvNumber(point.x),
        point.y === null ? "" : formatCsvNumber(point.y),
      ]);
    }
  }
  const csv = rows.map((row) => row.map(escapeCsvCell).join(",")).join("\r\n");
  downloadFile(csv, `${exportBaseName()}.csv`, "text/csv;charset=utf-8");
}

function render() {
  const surface = token("--surface") || "#fffdf9";
  const ink = token("--ink-muted");
  const rule = token("--rule");
  const font = token("--font-sans").replaceAll('"', "'");
  const axis = {
    type: "value" as const,
    nameTextStyle: { color: ink, fontFamily: font, fontSize: 12 },
    axisLabel: { color: ink, fontFamily: font, fontSize: 12 },
    axisLine: { lineStyle: { color: token("--rule-strong") } },
    splitLine: { lineStyle: { color: rule } },
  };
  const palette = paletteValues();
  const series = normalizedSeries.value;
  const selected = Object.fromEntries(
    series.map((item) => [item.name, !hiddenSeries.value[item.name]]),
  );
  chart?.setOption(
    {
      backgroundColor: surface,
      grid: {
        left: 54,
        right: 18,
        top: 24,
        bottom: 48,
      },
      legend: {
        show: false,
        selected,
      },
      tooltip: {
        trigger: "axis",
        textStyle: { fontFamily: font },
        valueFormatter: (value: unknown) => {
          const scalar = Array.isArray(value) ? value[1] : value;
          return scalar === null ||
            scalar === undefined ||
            scalar === "" ||
            (typeof scalar === "number" && !Number.isFinite(scalar))
            ? MISSING_LABEL
            : formatValue(Number(scalar));
        },
      },
      xAxis: {
        ...axis,
        ...lineChartAxisBounds(series, "x", props.xDomain),
        name: props.xLabel,
        nameLocation: "middle",
        nameGap: 30,
      },
      yAxis: {
        ...axis,
        ...lineChartAxisBounds(series, "y", props.yDomain),
        name: props.yLabel,
      },
      series: series.map((item, i) => ({
        name: item.name,
        type: item.scatter ? "scatter" : "line",
        ...(item.scatter ? {} : { connectNulls: false }),
        data: item.points.map(({ x, y }) => [x, y]),
        symbolSize: item.scatter ? 9 : 6,
        symbol: item.scatter ? "diamond" : "circle",
        color: palette[i % palette.length],
      })),
    },
    { replaceMerge: ["series"] },
  );
}

onMounted(() => {
  if (!element.value) throw new Error("Chart mount element is missing");
  chart = echarts.init(element.value, undefined, { renderer: "svg" });
  chart.on("legendselectchanged", (event: unknown) => {
    const selected = (event as { selected?: Record<string, boolean> })
      ?.selected;
    if (!selected) return;
    const next: Record<string, boolean> = {};
    for (const [name, visible] of Object.entries(selected)) {
      if (!visible) next[name] = true;
    }
    hiddenSeries.value = next;
    syncActivePoint();
  });
  resizeObserver = new ResizeObserver(([entry]) => {
    height.value = Math.max(220, Math.round(entry.contentRect.width * 0.5));
    chart?.resize();
    syncTooltip();
  });
  resizeObserver.observe(element.value);
  render();
});
watch(
  () => [
    props.points,
    props.series,
    props.xLabel,
    props.yLabel,
    props.xDomain,
    props.yDomain,
  ],
  () => {
    syncActivePoint();
    render();
    syncTooltip();
  },
);
onBeforeUnmount(() => {
  resizeObserver?.disconnect();
  chart?.dispose();
});
</script>

<template>
  <FigureCard :caption="caption">
    <div class="chart-toolbar">
      <div
        v-if="showLegend"
        class="chart-legend"
        role="group"
        aria-label="曲线图例"
      >
        <button
          v-for="(item, i) in normalizedSeries"
          :key="item.name"
          type="button"
          class="chart-legend-item"
          :aria-pressed="!hiddenSeries[item.name]"
          @click="toggleSeries(item.name)"
        >
          <span
            class="chart-legend-swatch"
            :class="{ 'chart-legend-swatch--scatter': item.scatter }"
            :style="{ '--series-color': seriesColorToken(i) }"
            aria-hidden="true"
          />
          <span class="chart-legend-label">{{ item.name }}</span>
        </button>
      </div>
      <div class="chart-actions">
        <button
          type="button"
          class="button button--quiet table-card-action"
          :disabled="!visibleSeries.length"
          @click="exportSvg"
        >
          导出 SVG
        </button>
        <button
          type="button"
          class="button button--quiet table-card-action"
          :disabled="!visibleSeries.length"
          @click="exportCsv"
        >
          导出 CSV
        </button>
      </div>
    </div>
    <div
      ref="element"
      class="line-chart"
      :style="{ height: height + 'px' }"
      tabindex="0"
      role="img"
      :aria-label="`${yLabel} 随 ${xLabel} 变化的曲线`"
      @focus="onChartFocus"
      @keydown="onChartKeydown"
    ></div>
    <p
      class="chart-readout"
      :class="{ 'visually-hidden': !activeReadout }"
      aria-live="polite"
      aria-atomic="true"
    >
      {{ activeReadout }}
    </p>
    <details
      class="chart-data"
      @toggle="dataTableOpen = ($event.target as HTMLDetailsElement).open"
    >
      <summary class="chart-data-summary">数据表</summary>
      <template v-if="dataTableOpen">
        <div v-if="visibleSeries.length" class="table-scroll chart-data-scroll">
          <table class="data-table chart-data-table">
            <caption class="visually-hidden">
              {{
                caption || `${yLabel} 随 ${xLabel} 变化的数据表`
              }}
            </caption>
            <thead>
              <tr>
                <th v-if="showLegend" scope="col">序列</th>
                <th scope="col">{{ xLabel }}</th>
                <th scope="col">{{ yLabel }}</th>
              </tr>
            </thead>
            <tbody>
              <template v-for="item in visibleSeries" :key="item.name">
                <tr
                  v-for="(point, p) in item.points"
                  :key="`${item.name}-${p}`"
                >
                  <th v-if="showLegend" scope="row">{{ item.name }}</th>
                  <td data-numeric="">{{ formatValue(point.x) }}</td>
                  <td
                    :data-numeric="point.y === null ? undefined : ''"
                    :class="{ 'chart-data-missing': point.y === null }"
                  >
                    {{ formatPointY(point.y) }}
                  </td>
                </tr>
              </template>
            </tbody>
          </table>
        </div>
        <p v-else class="chart-data-empty">当前未显示任何序列。</p>
      </template>
    </details>
  </FigureCard>
</template>

<style scoped>
.chart-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  margin-bottom: var(--space-2);
}

.chart-legend {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
}

.chart-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-1);
  margin-left: auto;
}

.chart-actions .button:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.chart-legend-item {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  max-width: 100%;
  min-height: 2rem;
  padding: var(--space-1) var(--space-3);
  border: 1px solid var(--rule-strong);
  border-radius: var(--radius);
  background: var(--surface);
  color: var(--ink);
  font: 500 var(--text-sm) / 1.35 var(--font-sans);
  text-align: left;
  cursor: pointer;
  transition:
    opacity var(--duration) var(--ease),
    background-color var(--duration) var(--ease),
    border-color var(--duration) var(--ease);
}

.chart-legend-item:hover {
  border-color: var(--ink-muted);
}

.chart-legend-item[aria-pressed="false"] {
  opacity: 0.55;
  border-color: var(--rule);
  background: var(--paper-deep);
  color: var(--ink-soft);
  text-decoration: line-through;
}

.chart-legend-swatch {
  flex: none;
  width: 0.875rem;
  height: 2px;
  background: var(--series-color);
  border-radius: 1px;
}

.chart-legend-swatch--scatter {
  width: 0.5rem;
  height: 0.5rem;
  transform: rotate(45deg);
  border-radius: 1px;
}

.chart-legend-label {
  min-width: 0;
  overflow-wrap: anywhere;
}

.line-chart {
  width: 100%;
  border-radius: var(--radius-sm);
}

.chart-readout {
  margin: var(--space-2) 0 0;
  color: var(--ink-soft);
  font: var(--text-sm) / 1.5 var(--font-sans);
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}

.chart-data {
  margin-top: var(--space-3);
  border-top: 1px solid var(--rule);
}

.chart-data-summary {
  display: inline-flex;
  align-items: center;
  min-height: 2rem;
  padding-top: var(--space-2);
  color: var(--ink-soft);
  font: 500 var(--text-sm) / 1.4 var(--font-sans);
  cursor: pointer;
}

.chart-data-summary:hover {
  color: var(--ink);
}

.chart-data-scroll {
  max-height: 18rem;
  overflow: auto;
  margin-top: var(--space-2);
}

.chart-data-table th[scope="row"] {
  font-weight: 400;
  text-align: left;
}

.chart-data-table td[data-numeric] {
  font-variant-numeric: tabular-nums;
}

.chart-data-missing {
  color: var(--ink-muted);
}

.chart-data-empty {
  margin: var(--space-2) 0 0;
  color: var(--ink-muted);
  font: var(--text-sm) / 1.5 var(--font-sans);
}
</style>
