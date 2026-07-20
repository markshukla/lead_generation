/**
 * Production acceptance check for TADA 22-candidate shortlist print.
 * Mirrors Chrome Print → Save as PDF with Default scale, no browser headers/footers,
 * background graphics ON.
 *
 * Usage: npx tsx scripts/e2e/validate-shortlist-print-production.ts
 */
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createTada22CandidateModel } from './shortlistPrintValidationFixtures';
import { SHORTLIST_PRINT_HEIGHT_SAFETY_MARGIN_PX } from '../../src/modules/jobs/utils/shortlistReportPrintLayout';

const frontendRoot = join(import.meta.dirname, '../..');
const outDir = join(frontendRoot, 'test-artifacts/shortlist-print/tada-22-production-check');

function buildRunnerBundle(): string {
    const entry = join(frontendRoot, 'scripts/e2e/shortlistPrintValidationEntry.tsx');
    const outfile = join(frontendRoot, 'scripts/e2e/.shortlist-print-validation-bundle.js');
    execSync(
        `npx esbuild "${entry}" --bundle --outfile="${outfile}" --format=iife --global-name=ShortlistPrintE2ERunner --platform=browser --target=es2020 --jsx=automatic --alias:@="${join(frontendRoot, 'src')}" --define:process.env.NODE_ENV=\\"production\\" --log-level=error`,
        { cwd: frontendRoot, stdio: 'pipe' },
    );
    return outfile;
}

async function main() {
    mkdirSync(outDir, { recursive: true });

    const bundlePath = buildRunnerBundle();
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"/></head><body><script>${readFileSync(bundlePath, 'utf8')}</script></body></html>`;

    const server = await new Promise<ReturnType<typeof createServer>>((resolve) => {
        const s = createServer((_req, res) => {
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(html);
        });
        s.listen(0, '127.0.0.1', () => resolve(s));
    });

    const address = server.address();
    if (!address || typeof address === 'string') {
        throw new Error('Unable to start production validation harness.');
    }

    const model = createTada22CandidateModel();
    const browser = await chromium
        .launch({ headless: true, channel: 'chrome' })
        .catch(() => chromium.launch({ headless: true }));

    try {
        const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
        const harness = await context.newPage();
        await harness.goto(`http://127.0.0.1:${address.port}/`, { waitUntil: 'networkidle' });

        const documentHtml = await harness.evaluate(async ({ modelPayload }) => {
            const runner = (
                window as unknown as {
                    ShortlistPrintE2ERunner: {
                        run: (key: string, model: unknown) => Promise<{ documentHtml: string }>;
                    };
                }
            ).ShortlistPrintE2ERunner;
            return (await runner.run('tada-22-prod', modelPayload)).documentHtml;
        }, { modelPayload: model });

        const printPage = await context.newPage();
        await printPage.setContent(documentHtml, { waitUntil: 'networkidle' });
        await printPage.emulateMedia({ media: 'print' });

        const domChecks = await printPage.evaluate(
            ({ uiCount, safetyMarginPx }) => {
                const pages = [...document.querySelectorAll('.shortlist-report-print-page')];
                const names: string[] = [];
                const pageMetrics = pages.map((pageEl, idx) => {
                    const rect = pageEl.getBoundingClientRect();
                    const footer = pageEl.querySelector('.shortlist-report-footer--print-page');
                    const footerRect = footer?.getBoundingClientRect();
                    const rows = [...pageEl.querySelectorAll('.shortlist-report-table tbody tr')];
                    const rowNames = rows.map(
                        (row) => row.querySelector('.shortlist-report-col-name')?.textContent?.trim() ?? '',
                    );
                    names.push(...rowNames);
                    const lastRow = rows[rows.length - 1];
                    const lastRowRect = lastRow?.getBoundingClientRect();

                    return {
                        page: idx + 1,
                        pageHeightPx: rect.height,
                        rowCount: rows.length,
                        pageNumber: pageEl.querySelector('.shortlist-report-page-indicator')?.textContent?.trim() ?? '',
                        hasFullHeader: !!pageEl.querySelector('.shortlist-report-header'),
                        hasTableHeader: !!pageEl.querySelector('.shortlist-report-table thead'),
                        hasFooter: !!footer,
                        footerVisible: footerRect ? footerRect.height > 0 && footerRect.width > 0 : false,
                        footerBelowContent: footerRect && lastRowRect ? footerRect.top >= lastRowRect.bottom - 1 : true,
                        rowNames,
                    };
                });

                const probe = document.createElement('div');
                probe.style.height = '178mm';
                probe.style.position = 'absolute';
                probe.style.visibility = 'hidden';
                document.body.appendChild(probe);
                const printableHeightPx = probe.getBoundingClientRect().height;
                probe.remove();
                const maxPageHeightPx = printableHeightPx - safetyMarginPx;

                const clippedPages = pageMetrics.filter((page) => page.pageHeightPx > maxPageHeightPx + 0.5);
                const uniqueNames = new Set(names);

                return {
                    uiCandidateCount: uiCount,
                    pdfRowCount: names.length,
                    printableHeightPx,
                    maxPageHeightPx,
                    pageCount: pages.length,
                    pageMetrics,
                    clippedPages: clippedPages.map((page) => ({
                        page: page.page,
                        height: page.pageHeightPx,
                        limit: maxPageHeightPx,
                    })),
                    noMissingRows: names.length === uiCount,
                    noDuplicatedRows: uniqueNames.size === names.length,
                    allPagesHaveFooter: pageMetrics.every((page) => page.hasFooter && page.footerVisible),
                    footerNotOverlappingRows: pageMetrics.every((page) => page.footerBelowContent),
                    firstPageHasHeader: pageMetrics[0]?.hasFullHeader === true,
                    continuationPagesHaveTableHeader: pageMetrics.slice(1).every((page) => page.hasTableHeader),
                    correctPageNumbers: pageMetrics.every(
                        (page, index) => page.pageNumber === `Page ${index + 1} of ${pages.length}`,
                    ),
                    lastPageOk:
                        pageMetrics.length > 0 &&
                        (pageMetrics[pageMetrics.length - 1]?.rowCount ?? 0) > 0 &&
                        pageMetrics[pageMetrics.length - 1]?.hasFooter === true,
                    allNames: names,
                };
            },
            { uiCount: model.totalCandidates, safetyMarginPx: SHORTLIST_PRINT_HEIGHT_SAFETY_MARGIN_PX },
        );

        const pdfPath = join(outDir, 'report.pdf');
        await printPage.pdf({
            path: pdfPath,
            format: 'A4',
            landscape: true,
            printBackground: true,
            displayHeaderFooter: false,
            scale: 1,
            margin: { top: '10mm', right: '12mm', bottom: '22mm', left: '12mm' },
        });

        for (let index = 0; index < domChecks.pageCount; index += 1) {
            await printPage
                .locator('.shortlist-report-print-page')
                .nth(index)
                .screenshot({ path: join(outDir, `page-${index + 1}.png`) });
        }

        const result = {
            printSettings: {
                browser: 'Chrome (Chromium engine)',
                scale: 'Default (1)',
                headersAndFooters: 'OFF',
                backgroundGraphics: 'ON',
                margins: '10/12/22/12 mm',
            },
            dataset: 'TADA 22-candidate production-modeled fixture (real candidate names from prod testing)',
            ...domChecks,
            noClippedPages: domChecks.clippedPages.length === 0,
            passed:
                domChecks.noMissingRows &&
                domChecks.noDuplicatedRows &&
                domChecks.allPagesHaveFooter &&
                domChecks.footerNotOverlappingRows &&
                domChecks.firstPageHasHeader &&
                domChecks.continuationPagesHaveTableHeader &&
                domChecks.correctPageNumbers &&
                domChecks.lastPageOk &&
                domChecks.clippedPages.length === 0,
        };

        writeFileSync(join(outDir, 'production-validation.json'), JSON.stringify(result, null, 2), 'utf8');
        process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);

        if (!result.passed) {
            process.exitCode = 1;
        }
    } finally {
        await browser.close();
        server.close();
    }
}

main().catch((error) => {
    console.error(error);
    process.exit(1);
});
