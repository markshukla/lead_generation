/** Default list page size — matches Candidates table pagination. */
export const DEFAULT_TABLE_PAGE_SIZE = 10;

export function getTotalPages(totalCount: number, pageSize: number): number {
    return Math.max(1, Math.ceil(totalCount / pageSize));
}

export function getPaginationRange(
    currentPage: number,
    pageSize: number,
    totalCount: number,
): { rangeStart: number; rangeEnd: number; totalPages: number } {
    const totalPages = getTotalPages(totalCount, pageSize);
    const rangeStart = totalCount === 0 ? 0 : (currentPage - 1) * pageSize + 1;
    const rangeEnd = Math.min(currentPage * pageSize, totalCount);
    return { rangeStart, rangeEnd, totalPages };
}

/** Sliding window of page numbers — same algorithm as Candidates page. */
export function getVisiblePageNumbers(
    currentPage: number,
    totalPages: number,
    maxButtons = 7,
): number[] {
    let start = Math.max(1, currentPage - Math.floor(maxButtons / 2));
    const end = Math.min(totalPages, start + maxButtons - 1);
    if (end - start < maxButtons - 1) {
        start = Math.max(1, end - maxButtons + 1);
    }
    const pages: number[] = [];
    for (let page = start; page <= end; page += 1) {
        pages.push(page);
    }
    return pages;
}
