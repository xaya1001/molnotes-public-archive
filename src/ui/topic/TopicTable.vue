<script setup lang="ts">
import FigureCard from "../FigureCard.vue";
import UiDialog from "../UiDialog.vue";
import {
  vTableCard,
  numericCell,
  extractTableTsv,
  copyTableText,
} from "../table-card.ts";
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { tableTextAlign, tableColumnStyle } from "./table-text.ts";
import { provideTableStructureScales } from "./table-structure-scale.ts";
import TableText from "./TableText.vue";
import TableStructure from "./TableStructure.vue";
import type { TableCell, TableRow, TableSpan } from "./blocks.ts";
import { paragraphPieces, sourceIdsOf } from "./chapter-text.ts";
import { useTopic } from "./context.ts";
import TopicRefs from "./TopicRefs.vue";

/**
 * A captioned three-line table. A cell is text (where `[1,2]` becomes source
 * buttons), a link or a compound drawing; data columns are centered; with `rowHeader` the first
 * cell of each row is a row header.
 */
provideTableStructureScales();
const props = defineProps<{
  caption: string;
  columns: string[];
  spans?: TableSpan[];
  rows: TableRow[];
  note?: string;
  rowHeader?: boolean;
  sortable?: boolean;
}>();

type SortDirection = "asc" | "desc";
interface IndexedRow {
  row: TableRow;
  key: number;
}

const EMPTY_CELL_PATTERN = /^(?:|-+|--+|—|–|−|n\/?a|未测|无|缺失)$/i;
const SORTABLE_NUMBER_PATTERN =
  /^(?:[<>≤≥~≈]\s*)?([+-]?(?:\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)(?:\s*(?:%|°[CF]|mol%|wt%|v\/v|kJ\/mol|kcal\/mol|[pnuµμmk]?M|[pnuµμmk]?g(?:\/(?:mL|kg|L))?|[pnuµμm]?L(?:\/(?:min|h))?|ms|min|[hsd]|equiv|eq\.?|kDa|Da|Å|nm|ppm|MHz|kHz|Hz|mbar|bar|atm|MPa|kPa|Pa|[hsm]⁻¹|K))?$/i;
const naturalCollator = new Intl.Collator("zh-CN", {
  numeric: true,
  sensitivity: "base",
});
const groups = computed(() => {
  const result: { label: string; colspan: number }[] = [];
  for (let column = 1; column <= props.columns.length;) {
    const span = props.spans?.find((s) => s.from === column);
    const colspan = span ? span.to - span.from + 1 : 1;
    result.push({ label: span?.label ?? "", colspan });
    column += colspan;
  }
  return result;
});
const columnStyles = computed(() =>
  props.columns.map((_, column) =>
    tableColumnStyle(
      props.rows.flatMap((row) => {
        if (typeof row === "string") return [];
        const cell = row[column];
        return [
          typeof cell === "string" ? cell : "text" in cell ? cell.text : "",
        ];
      }),
    ),
  ),
);
const canCopy = computed(
  () =>
    !props.rows.some(
      (row) =>
        typeof row !== "string" &&
        row.some((cell) => typeof cell !== "string" && "figure" in cell),
    ),
);
const overflowing = ref(false);
const wideOpen = ref(false);
const tableElement = ref<HTMLTableElement>();
const expandButton = ref<HTMLButtonElement>();
const copyFeedback = ref("");
const copyFailed = ref(false);
let triggerButton: HTMLElement | null = null;
let copyTimer: ReturnType<typeof setTimeout> | undefined;

function onOverflow(value: boolean) {
  overflowing.value = value;
}

function openWide(event: MouseEvent) {
  triggerButton =
    (event.currentTarget as HTMLElement | null) ?? expandButton.value ?? null;
  wideOpen.value = true;
}

function restoreFocus(event: Event) {
  if (triggerButton?.isConnected) {
    event.preventDefault();
    triggerButton.focus();
  }
}

async function copyTable() {
  if (!tableElement.value || !canCopy.value) return;
  const tsv = extractTableTsv(tableElement.value);
  if (tsv === null) return;
  const ok = await copyTableText(tsv);
  copyFailed.value = !ok;
  copyFeedback.value = ok ? "已复制" : "复制失败";
  clearTimeout(copyTimer);
  copyTimer = setTimeout(() => {
    copyFeedback.value = "";
  }, 2400);
}

onBeforeUnmount(() => {
  clearTimeout(copyTimer);
});

const { content } = useTopic();
const sourceIds = sourceIdsOf(content.sources);
const pieces = (cell: string) =>
  paragraphPieces(cell, [], new Set(), sourceIds);

const dataRowCount = computed(
  () => props.rows.filter((row) => typeof row !== "string").length,
);
const canSort = computed(
  () =>
    Boolean(props.sortable) && !props.spans?.length && dataRowCount.value >= 2,
);
const sortColumn = ref<number | null>(null);
const sortDirection = ref<SortDirection>("asc");

watch(
  () => [canSort.value, props.columns.length] as const,
  ([enabled, colCount]) => {
    if (
      !enabled ||
      (sortColumn.value !== null && sortColumn.value >= colCount)
    ) {
      sortColumn.value = null;
      sortDirection.value = "asc";
    }
  },
);

function toggleSort(columnIndex: number) {
  if (!canSort.value) return;
  if (sortColumn.value !== columnIndex) {
    sortColumn.value = columnIndex;
    sortDirection.value = "asc";
  } else if (sortDirection.value === "asc") {
    sortDirection.value = "desc";
  } else {
    sortColumn.value = null;
    sortDirection.value = "asc";
  }
}

function ariaSort(columnIndex: number) {
  if (!canSort.value) return undefined;
  if (sortColumn.value !== columnIndex) return "none";
  return sortDirection.value === "asc" ? "ascending" : "descending";
}

function cellSortKey(cell: TableCell) {
  let raw = "";
  if (typeof cell === "string") {
    raw = pieces(cell)
      .filter((piece) => piece.kind === "text")
      .map((piece) => piece.text)
      .join(" ");
  } else if ("text" in cell) {
    raw = cell.text;
  }
  const normalized = raw
    .replaceAll("**", "")
    .replaceAll("\u00a0", " ")
    .replace(/\s+/g, " ")
    .trim();
  if (EMPTY_CELL_PATTERN.test(normalized)) {
    return { empty: true as const, number: null, text: "" };
  }
  const asciiMinus = normalized.replaceAll("−", "-");
  const match = SORTABLE_NUMBER_PATTERN.exec(asciiMinus);
  if (match) {
    const parsed = Number(match[1].replaceAll(",", ""));
    if (Number.isFinite(parsed)) {
      return { empty: false as const, number: parsed, text: normalized };
    }
  }
  return { empty: false as const, number: null, text: normalized };
}

function sortDataSection(
  section: { row: TableCell[]; key: number }[],
  columnIndex: number,
  direction: SortDirection,
) {
  const factor = direction === "asc" ? 1 : -1;
  return section
    .map((entry) => ({
      ...entry,
      sort: cellSortKey(entry.row[columnIndex]),
    }))
    .sort((a, b) => {
      if (a.sort.empty && b.sort.empty) return a.key - b.key;
      if (a.sort.empty) return 1;
      if (b.sort.empty) return -1;
      let order = 0;
      if (a.sort.number !== null && b.sort.number !== null) {
        order = a.sort.number - b.sort.number;
      } else if (a.sort.number !== null) {
        order = -1;
      } else if (b.sort.number !== null) {
        order = 1;
      } else {
        order = naturalCollator.compare(a.sort.text, b.sort.text);
      }
      if (order !== 0) return order * factor;
      return a.key - b.key;
    })
    .map(({ row, key }) => ({ row, key }));
}

const displayedRows = computed<IndexedRow[]>(() => {
  const indexed = props.rows.map((row, key) => ({ row, key }));
  if (!canSort.value || sortColumn.value === null) return indexed;
  const columnIndex = sortColumn.value;
  const direction = sortDirection.value;
  const result: IndexedRow[] = [];
  let section: { row: TableCell[]; key: number }[] = [];
  const flush = () => {
    if (!section.length) return;
    result.push(...sortDataSection(section, columnIndex, direction));
    section = [];
  };
  for (const entry of indexed) {
    if (typeof entry.row === "string") {
      flush();
      result.push(entry);
    } else {
      section.push({ row: entry.row, key: entry.key });
    }
  }
  flush();
  return result;
});
</script>

<template>
  <FigureCard v-table-card="onOverflow" table :caption="caption">
    <div v-if="overflowing || canCopy" class="table-card-actions">
      <span
        v-if="copyFeedback && !wideOpen"
        class="table-card-feedback"
        :class="{ 'table-card-feedback--error': copyFailed }"
        role="status"
      >
        {{ copyFeedback }}
      </span>
      <button
        v-if="canCopy"
        type="button"
        class="button button--quiet table-card-action"
        @click="copyTable"
      >
        复制表格
      </button>
      <button
        v-if="overflowing"
        ref="expandButton"
        type="button"
        class="button button--quiet table-card-action"
        :aria-label="`放大查看：${caption}`"
        @click="openWide"
      >
        放大查看
      </button>
    </div>
    <div class="table-scroll">
      <table ref="tableElement" class="data-table">
        <caption class="visually-hidden">
          {{
            caption
          }}
        </caption>
        <thead>
          <tr v-if="spans?.length" class="column-groups">
            <th
              v-for="(group, i) in groups"
              :key="i"
              :colspan="group.colspan"
              :scope="group.label ? 'colgroup' : undefined"
            >
              <span v-if="group.label" class="group-label"
                ><TableText :text="group.label"
              /></span>
            </th>
          </tr>
          <tr>
            <th
              v-for="(column, i) in columns"
              :key="column"
              scope="col"
              :aria-sort="ariaSort(i)"
              :class="{ 'short-heading': tableTextAlign(column) === 'center' }"
              :style="{ textAlign: columnStyles[i].textAlign }"
            >
              <button
                v-if="canSort"
                type="button"
                class="table-sort-button"
                :class="{
                  'table-sort-button--start':
                    columnStyles[i].textAlign === 'start',
                  'table-sort-button--active': sortColumn === i,
                }"
                @click="toggleSort(i)"
              >
                <span class="table-sort-label"
                  ><TableText :text="column"
                /></span>
                <svg
                  class="table-sort-icon"
                  width="12"
                  height="12"
                  viewBox="0 0 12 12"
                  aria-hidden="true"
                  focusable="false"
                >
                  <path
                    d="M6 1.75L9 5H3L6 1.75Z"
                    :class="{
                      'table-sort-arrow--active':
                        sortColumn === i && sortDirection === 'asc',
                    }"
                  />
                  <path
                    d="M6 10.25L3 7H9L6 10.25Z"
                    :class="{
                      'table-sort-arrow--active':
                        sortColumn === i && sortDirection === 'desc',
                    }"
                  />
                </svg>
              </button>
              <TableText v-else :text="column" />
            </th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="{ row, key } in displayedRows"
            :key="key"
            :class="{ 'group-row': typeof row === 'string' }"
          >
            <th
              v-if="typeof row === 'string'"
              :colspan="columns.length"
              scope="rowgroup"
            >
              <TableText :text="row" />
            </th>
            <template v-else>
              <component
                :is="rowHeader && i === 0 ? 'th' : 'td'"
                v-for="(cell, i) in row"
                :key="i"
                :scope="rowHeader && i === 0 ? 'row' : undefined"
                :data-numeric="
                  typeof cell === 'string' && numericCell(cell) ? '' : undefined
                "
                :style="
                  typeof cell === 'string' && numericCell(cell)
                    ? undefined
                    : columnStyles[i]
                "
              >
                <TableStructure
                  v-if="typeof cell !== 'string' && 'figure' in cell"
                  :reference="cell.figure"
                />
                <a
                  v-else-if="typeof cell !== 'string'"
                  :href="cell.href"
                  :target="
                    cell.href.startsWith('/') && !cell.href.startsWith('//')
                      ? undefined
                      : '_blank'
                  "
                  rel="noreferrer"
                  ><TableText :text="cell.text"
                /></a>
                <template v-for="(piece, j) in pieces(cell)" v-else :key="j">
                  <TopicRefs v-if="piece.kind === 'refs'" :ids="piece.ids" />
                  <TableText
                    v-else-if="piece.kind === 'text'"
                    :text="piece.text"
                  />
                </template>
              </component>
            </template>
          </tr>
        </tbody>
      </table>
    </div>
    <template v-if="note" #caption><TableText :text="note" /></template>
  </FigureCard>
  <UiDialog
    v-model:open="wideOpen"
    :title="caption"
    size="full"
    close-label="关闭表格"
    @close-auto-focus="restoreFocus"
  >
    <template #toolbar>
      <template v-if="canCopy">
        <span
          v-if="copyFeedback && wideOpen"
          class="table-card-feedback"
          :class="{ 'table-card-feedback--error': copyFailed }"
          role="status"
        >
          {{ copyFeedback }}
        </span>
        <button
          type="button"
          class="button button--quiet table-card-action"
          @click="copyTable"
        >
          复制表格
        </button>
      </template>
    </template>
    <div v-if="wideOpen" class="table-dialog-body">
      <div class="table-dialog-scroll">
        <table class="data-table">
          <caption class="visually-hidden">
            {{
              caption
            }}
          </caption>
          <thead>
            <tr v-if="spans?.length" class="column-groups">
              <th
                v-for="(group, i) in groups"
                :key="i"
                :colspan="group.colspan"
                :scope="group.label ? 'colgroup' : undefined"
              >
                <span v-if="group.label" class="group-label"
                  ><TableText :text="group.label"
                /></span>
              </th>
            </tr>
            <tr>
              <th
                v-for="(column, i) in columns"
                :key="column"
                scope="col"
                :aria-sort="ariaSort(i)"
                :class="{
                  'short-heading': tableTextAlign(column) === 'center',
                }"
                :style="{ textAlign: columnStyles[i].textAlign }"
              >
                <button
                  v-if="canSort"
                  type="button"
                  class="table-sort-button"
                  :class="{
                    'table-sort-button--start':
                      columnStyles[i].textAlign === 'start',
                    'table-sort-button--active': sortColumn === i,
                  }"
                  @click="toggleSort(i)"
                >
                  <span class="table-sort-label"
                    ><TableText :text="column"
                  /></span>
                  <svg
                    class="table-sort-icon"
                    width="12"
                    height="12"
                    viewBox="0 0 12 12"
                    aria-hidden="true"
                    focusable="false"
                  >
                    <path
                      d="M6 1.75L9 5H3L6 1.75Z"
                      :class="{
                        'table-sort-arrow--active':
                          sortColumn === i && sortDirection === 'asc',
                      }"
                    />
                    <path
                      d="M6 10.25L3 7H9L6 10.25Z"
                      :class="{
                        'table-sort-arrow--active':
                          sortColumn === i && sortDirection === 'desc',
                      }"
                    />
                  </svg>
                </button>
                <TableText v-else :text="column" />
              </th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="{ row, key } in displayedRows"
              :key="key"
              :class="{ 'group-row': typeof row === 'string' }"
            >
              <th
                v-if="typeof row === 'string'"
                :colspan="columns.length"
                scope="rowgroup"
              >
                <TableText :text="row" />
              </th>
              <template v-else>
                <component
                  :is="rowHeader && i === 0 ? 'th' : 'td'"
                  v-for="(cell, i) in row"
                  :key="i"
                  :scope="rowHeader && i === 0 ? 'row' : undefined"
                  :data-numeric="
                    typeof cell === 'string' && numericCell(cell)
                      ? ''
                      : undefined
                  "
                  :style="
                    typeof cell === 'string' && numericCell(cell)
                      ? undefined
                      : columnStyles[i]
                  "
                >
                  <TableStructure
                    v-if="typeof cell !== 'string' && 'figure' in cell"
                    :reference="cell.figure"
                  />
                  <a
                    v-else-if="typeof cell !== 'string'"
                    :href="cell.href"
                    :target="
                      cell.href.startsWith('/') && !cell.href.startsWith('//')
                        ? undefined
                        : '_blank'
                    "
                    rel="noreferrer"
                    ><TableText :text="cell.text"
                  /></a>
                  <template v-for="(piece, j) in pieces(cell)" v-else :key="j">
                    <TopicRefs v-if="piece.kind === 'refs'" :ids="piece.ids" />
                    <TableText
                      v-else-if="piece.kind === 'text'"
                      :text="piece.text"
                    />
                  </template>
                </component>
              </template>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-if="note" class="figure-card-caption table-dialog-note">
        <TableText :text="note" />
      </p>
    </div>
  </UiDialog>
</template>

<style scoped>
.data-table th,
.data-table td {
  text-align: center;
  vertical-align: middle;
  font-weight: 400;
}
.short-heading {
  min-width: var(--table-heading-width);
}
.column-groups th {
  border-bottom: none;
  padding-inline: var(--space-1);
}
.group-label {
  display: block;
  border-bottom: 1px solid var(--ink);
  padding-bottom: var(--space-2);
}
.group-row th {
  text-align: left;
  padding-block: var(--space-3) var(--space-1);
}
.table-sort-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-1);
  width: 100%;
  min-height: 2rem;
  padding: var(--space-1);
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: inherit;
  cursor: pointer;
  transition:
    color var(--duration) var(--ease),
    background-color var(--duration) var(--ease);
}
.short-heading .table-sort-label {
  white-space: nowrap;
}
.table-sort-button--start {
  justify-content: flex-start;
}
.table-sort-button:hover {
  background: var(--paper-deep);
  color: var(--ink);
}
.table-sort-button--active {
  color: var(--ink);
  font-weight: 500;
}
.table-sort-label {
  min-width: 0;
}
.table-sort-icon {
  flex: none;
  fill: currentColor;
  opacity: 0.45;
  transition: opacity var(--duration) var(--ease);
}
.table-sort-button:hover .table-sort-icon,
.table-sort-button--active .table-sort-icon {
  opacity: 1;
}
.table-sort-button--active .table-sort-icon path {
  opacity: 0.25;
}
.table-sort-icon path.table-sort-arrow--active {
  fill: var(--accent);
  opacity: 1;
}
</style>
