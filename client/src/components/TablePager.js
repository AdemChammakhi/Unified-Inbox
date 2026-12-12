import React, { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

export const PAGE_SIZE = 25;

/**
 * The previous value when a poll brought back the same data, so React keeps
 * what is on screen instead of drawing every row again.
 */
export const keepIfSame = (previous, next) =>
  JSON.stringify(previous) === JSON.stringify(next) ? previous : next;

/**
 * One page of `rows`. The dashboards receive thousands of locks and
 * dispatches at once: drawing them all froze the browser, so the tables draw
 * a page and this keeps track of which one. The page follows the list when
 * it shrinks (a lock released on the last page).
 */
export function usePagedRows(rows, pageSize = PAGE_SIZE) {
  const [page, setPage] = useState(0);
  const total = rows.length;
  const lastPage = Math.max(0, Math.ceil(total / pageSize) - 1);
  const current = Math.min(page, lastPage);
  useEffect(() => {
    if (page > lastPage) setPage(lastPage);
  }, [page, lastPage]);
  const first = current * pageSize;
  return {
    page: current,
    lastPage,
    setPage,
    first,
    last: Math.min(first + pageSize, total),
    total,
    pageRows: rows.slice(first, first + pageSize),
  };
}

const count = (n) => n.toLocaleString("fr-FR");

/** "26–50 sur 2 253" with previous / next, hidden when one page is enough. */
export default function TablePager({ paging, label }) {
  const { page, lastPage, setPage, first, last, total } = paging;
  if (lastPage === 0) return null;
  return (
    <footer className="table-pager" aria-label={label}>
      <span>
        {count(first + 1)}–{count(last)} sur {count(total)}
      </span>
      <button
        type="button"
        className="ui-icon-button"
        aria-label="Page précédente"
        disabled={page === 0}
        onClick={() => setPage(page - 1)}
      >
        <ChevronLeft size={17} />
      </button>
      <button
        type="button"
        className="ui-icon-button"
        aria-label="Page suivante"
        disabled={page >= lastPage}
        onClick={() => setPage(page + 1)}
      >
        <ChevronRight size={17} />
      </button>
    </footer>
  );
}
