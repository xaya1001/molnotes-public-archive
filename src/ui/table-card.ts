import type { Directive } from "vue";
import { figureWidths } from "./figure-width.ts";

export function observeTableCard(
  card: HTMLElement,
  onOverflow?: (overflowing: boolean) => void,
) {
  const table = card.querySelector("table")!;
  const scroll = table.parentElement!;
  const parent = card.parentElement!;
  const main = card.closest("main");
  let frame = 0;
  let lastOverflow: boolean | undefined;
  function updateFade() {
    card.toggleAttribute(
      "data-more-columns",
      scroll.scrollLeft + scroll.clientWidth < scroll.scrollWidth - 1,
    );
  }
  function measure() {
    const { wide, desktop } = figureWidths(parent);
    card.style.removeProperty("--figure-width");
    card.classList.remove("figure-card--compact", "figure-card--scrolling");
    const overflowing = () => table.scrollWidth > scroll.clientWidth + 1;
    if (desktop && overflowing()) {
      card.style.setProperty("--figure-width", `${wide}px`);
      if (overflowing()) card.classList.add("figure-card--compact");
    }
    const isOverflowing = overflowing();
    card.classList.toggle("figure-card--scrolling", isOverflowing);
    card.toggleAttribute("data-table-overflow", desktop && isOverflowing);
    card.toggleAttribute("data-table-scrolling", isOverflowing);
    updateFade();
    if (lastOverflow !== isOverflowing) {
      lastOverflow = isOverflowing;
      onOverflow?.(isOverflowing);
    }
  }
  const observer = new ResizeObserver(() => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(measure);
  });
  scroll.addEventListener("scroll", updateFade, { passive: true });
  observer.observe(parent);
  observer.observe(scroll);
  observer.observe(table);
  if (main) observer.observe(main);
  measure();
  return () => {
    scroll.removeEventListener("scroll", updateFade);
    observer.disconnect();
    cancelAnimationFrame(frame);
  };
}

const cleanups = new WeakMap<HTMLElement, () => void>();
export const vTableCard: Directive<
  HTMLElement,
  ((overflowing: boolean) => void) | undefined
> = {
  mounted: (card, binding) =>
    cleanups.set(card, observeTableCard(card, binding.value)),
  unmounted: (card) => cleanups.get(card)?.(),
};

export function numericCell(value: string) {
  return /^[<>≤≥~≈]?\s*[+−-]?(?:\d[\d.,]*|\.\d+)(?:\s*(?:±|–|to)\s*[+−-]?\d[\d.,]*)?(?:\s*[%°\p{L}/^²³μµ·−¹⁻-]+)?$/u.test(
    value.trim(),
  );
}

export function cleanTableCellText(value: string) {
  return value.replaceAll("\u00a0", " ").replace(/\s+/g, " ").trim();
}

export function formatTableTsv(rows: readonly (readonly string[])[]) {
  return rows.map((row) => row.map(cleanTableCellText).join("\t")).join("\n");
}

const NON_TEXT_TABLE_SELECTOR =
  ".table-structure, [data-compound], .molecule, .library-canvas, img, canvas";

export function hasNonTextTableCells(table: HTMLTableElement) {
  return table.querySelector(NON_TEXT_TABLE_SELECTOR) !== null;
}

function readCellNodeText(node: Node): string {
  if (node.nodeType === 3) return node.nodeValue ?? "";
  if (node.nodeType !== 1) return "";
  const element = node as Element;
  if (element.getAttribute("aria-hidden") === "true") return "";
  if (element.tagName === "BR") return " ";
  if (element.classList.contains("katex")) {
    return (
      element.querySelector("annotation")?.textContent ??
      element.textContent ??
      ""
    );
  }
  if (element.classList.contains("refs")) {
    const ids = [...element.querySelectorAll(".ref-button")]
      .map((button) => button.textContent?.trim())
      .filter((id): id is string => Boolean(id));
    return ids.length ? ` [${ids.join(", ")}]` : "";
  }
  let text = "";
  for (const child of element.childNodes) text += readCellNodeText(child);
  return text;
}

export function extractTableRows(table: HTMLTableElement) {
  const rows: string[][] = [];
  for (const row of table.querySelectorAll("tr")) {
    const cells = [...row.children].filter(
      (child): child is HTMLTableCellElement =>
        child.tagName === "TH" || child.tagName === "TD",
    );
    if (!cells.length) continue;
    const values: string[] = [];
    for (const cell of cells) {
      values.push(cleanTableCellText(readCellNodeText(cell)));
      if (cells.length > 1 && cell.colSpan > 1) {
        for (let i = 1; i < cell.colSpan; i++) values.push("");
      }
    }
    rows.push(values);
  }
  return rows;
}

export function extractTableTsv(table: HTMLTableElement) {
  if (hasNonTextTableCells(table)) return null;
  return formatTableTsv(extractTableRows(table));
}

export async function copyTableText(text: string) {
  if (!navigator.clipboard?.writeText) return false;
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
