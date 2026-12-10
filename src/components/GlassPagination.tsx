type GlassPaginationProps = {
  currentPage: number
  totalItems: number
  pageSize: number
  onPageChange: (page: number) => void
  itemLabel?: string
  className?: string
}

export function GlassPagination({
  currentPage,
  totalItems,
  pageSize,
  onPageChange,
  itemLabel = "records",
  className = "",
}: GlassPaginationProps) {
  if (totalItems <= 0) return null

  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize))
  const safePage = Math.min(Math.max(1, currentPage), totalPages)
  const startItem = (safePage - 1) * pageSize + 1
  const endItem = Math.min(totalItems, safePage * pageSize)

  const pages: (number | "ellipsis-left" | "ellipsis-right")[] = []
  for (let p = 1; p <= totalPages; p++) {
    if (
      p === 1 ||
      p === totalPages ||
      (p >= safePage - 1 && p <= safePage + 1)
    ) {
      pages.push(p)
    } else if (
      p === safePage - 2 &&
      pages[pages.length - 1] !== "ellipsis-left"
    ) {
      pages.push("ellipsis-left")
    } else if (
      p === safePage + 2 &&
      pages[pages.length - 1] !== "ellipsis-right"
    ) {
      pages.push("ellipsis-right")
    }
  }

  return (
    <div
      className={`glass-pagination-bar no-print d-flex flex-wrap align-items-center justify-content-between gap-2 ${className}`}
    >
      <div className="d-flex align-items-center gap-2">
        <span className="badge rounded-pill glass-pink-badge">
          Page {safePage} of {totalPages}
        </span>
        <span className="glass-pagination-summary">
          Showing <strong>{startItem}</strong>–<strong>{endItem}</strong> of{" "}
          <strong>{totalItems}</strong> {itemLabel}
        </span>
      </div>

      <nav aria-label={`Pagination for ${itemLabel}`}>
        <ul className="pagination pagination-sm glass-pink-pagination mb-0">
          <li className={`page-item ${safePage <= 1 ? "disabled" : ""}`}>
            <button
              type="button"
              className="page-link"
              disabled={safePage <= 1}
              onClick={() => onPageChange(safePage - 1)}
            >
              ‹ Prev
            </button>
          </li>

          {pages.map((entry) =>
            typeof entry === "string" ? (
              <li key={entry} className="page-item disabled">
                <span className="page-link">…</span>
              </li>
            ) : (
              <li
                key={entry}
                className={`page-item ${entry === safePage ? "active" : ""}`}
              >
                <button
                  type="button"
                  className="page-link"
                  aria-current={entry === safePage ? "page" : undefined}
                  onClick={() => onPageChange(entry)}
                >
                  {entry}
                </button>
              </li>
            ),
          )}

          <li
            className={`page-item ${safePage >= totalPages ? "disabled" : ""}`}
          >
            <button
              type="button"
              className="page-link"
              disabled={safePage >= totalPages}
              onClick={() => onPageChange(safePage + 1)}
            >
              Next ›
            </button>
          </li>
        </ul>
      </nav>
    </div>
  )
}
