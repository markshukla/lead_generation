/**
 * End-to-end shortlist print validation via headless Chromium.
 * Produces print-preview screenshots and PDFs for acceptance testing.
 *
 * Usage: npx tsx scripts/e2e/validate-shortlist-print.ts
 */
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { execSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, existsSync, renameSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
    createShortlistPrintValidationModel,
    createTada22CandidateModel,
    SHORTLIST_PRINT_E2E_DATASETS,
} from './shortlistPrintValidationFixtures';

const __dirname = dirname(fileURLToPath(import.meta.url));
const frontendRoot = join(__dirname, '../..');
const artifactsRoot = join(frontendRoot, 'test-artifacts/shortlist-print');

function buildRunnerBundle(): string {
    const entry = join(frontendRoot, 'scripts/e2e/shortlistPrintValidationEntry.tsx');
    const outfile = join(frontendRoot, 'scripts/e2e/.shortlist-print-validation-bundle.js');

    execSync(
        `npx esbuild "${entry}" --bundle --outfile="${outfile}" --format=iife --global-name=ShortlistPrintE2ERunner --platform=browser --target=es2020 --jsx=automatic --alias:@="${join(frontendRoot, 'src')}" --define:process.env.NODE_ENV=\\"production\\" --log-level=error`,
        { cwd: frontendRoot, stdio: 'inherit' },
    );

    return outfile;
}

function startHarnessServer(bundlePath: string): Promise<{ url: string; close: () => void }> {
    const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /><title>Shortlist Print E2E Harness</title></head>
<body>
<script>${readFileSync(bundlePath, 'utf8')}</script>
</body>
</html>`;

    return new Promise((resolve) => {
        const server = createServer((_req, res) => {
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(html);
        });
        server.listen(0, '127.0.0.1', () => {
            const address = server.address();
            if (!address || typeof address === 'string') {
                throw new Error('Unable to start E2E harness server.');
            }
            resolve({
                url: `http://127.0.0.1:${address.port}/`,
                close: () => server.close(),
            });
        });
    });
}

function buildModelForCount(candidateCount: number) {
    return candidateCount === 22 ? createTada22CandidateModel() : createShortlistPrintValidationModel(candidateCount);
}

async function main() {
    mkdirSync(artifactsRoot, { recursive: true });

    const bundlePath = buildRunnerBundle();
    const server = await startHarnessServer(bundlePath);

    const browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: 2 });
    const harnessPage = await context.newPage();

    const summary: Record<string, unknown> = {};

    try {
        await harnessPage.goto(server.url, { waitUntil: 'networkidle' });

        for (const candidateCount of SHORTLIST_PRINT_E2E_DATASETS) {
            const datasetKey = candidateCount === 22 ? 'tada-22' : `candidates-${candidateCount}`;
            const outputDir = join(artifactsRoot, datasetKey);
            mkdirSync(outputDir, { recursive: true });

            const model = buildModelForCount(candidateCount);
            const documentHtml = await harnessPage.evaluate(
                async ({ key, modelPayload }) => {
                    const runner = (
                        window as unknown as {
                            ShortlistPrintE2ERunner: {
                                run: (datasetKey: string, model: unknown) => Promise<{ documentHtml: string }>;
                            };
                        }
                    ).ShortlistPrintE2ERunner;
                    if (!runner) {
                        throw new Error('Missing ShortlistPrintE2ERunner bundle.');
                    }
                    return (await runner.run(key, modelPayload)).documentHtml;
                },
                { key: datasetKey, modelPayload: model },
            );

            writeFileSync(join(outputDir, 'print-document.html'), documentHtml, 'utf8');

            const printPage = await context.newPage();
            await printPage.setContent(documentHtml, { waitUntil: 'networkidle' });
            await printPage.emulateMedia({ media: 'print' });
            await printPage.waitForTimeout(300);

            const checks = await printPage.evaluate((expectedCount) => {
                const pages = [...document.querySelectorAll('.shortlist-report-print-page')];
                const names: string[] = [];
                pages.forEach((pageEl) => {
                    pageEl.querySelectorAll('.shortlist-report-table tbody tr .shortlist-report-col-name').forEach((cell) => {
                        names.push(cell.textContent?.trim() ?? '');
                    });
                });

                const pageNumbers = pages.map(
                    (pageEl) => pageEl.querySelector('.shortlist-report-page-indicator')?.textContent?.trim() ?? '',
                );
                const pageRowCounts = pages.map(
                    (pageEl) => pageEl.querySelectorAll('.shortlist-report-table tbody tr').length,
                );

                return {
                    rowCount: names.length,
                    pageCount: pages.length,
                    pageNumbers,
                    pageRowCounts,
                    noMissingRows: names.length === expectedCount,
                    noDuplicatedRows: new Set(names).size === names.length,
                    allPagesHaveFooter: pages.every((pageEl) => pageEl.querySelector('.shortlist-report-footer--print-page')),
                    allPagesHaveCorrectPageNumbers: pages.every((pageEl, index) =>
                        (pageEl.querySelector('.shortlist-report-page-indicator')?.textContent ?? '').includes(
                            `Page ${index + 1} of ${pages.length}`,
                        ),
                    ),
                    firstPageHasHeader: pages[0]?.querySelector('.shortlist-report-header') != null,
                    continuationPagesRepeatTableHeader: pages.slice(1).every((pageEl) => pageEl.querySelector('.shortlist-report-table thead')),
                    noBlankPages: pages.every((pageEl) => pageEl.querySelectorAll('.shortlist-report-table tbody tr').length > 0),
                };
            }, candidateCount);

            const previewScreenshots: string[] = [];
            const printPages = printPage.locator('.shortlist-report-print-page');
            const pageCount = await printPages.count();

            for (let index = 0; index < pageCount; index += 1) {
                const screenshotPath = join(outputDir, `print-preview-page-${index + 1}.png`);
                await printPages.nth(index).screenshot({ path: screenshotPath });
                previewScreenshots.push(screenshotPath);
            }

            const pdfPath = join(outputDir, 'report.pdf');
            await printPage.pdf({
                path: pdfPath,
                format: 'A4',
                landscape: true,
                printBackground: true,
                margin: { top: '10mm', right: '12mm', bottom: '22mm', left: '12mm' },
            });

            const pdfScreenshotPaths: string[] = [];
            try {
                execSync(`npx pdf-to-img "${pdfPath}" "${join(outputDir, 'pdf-page')}"`, {
                    cwd: frontendRoot,
                    stdio: 'pipe',
                });
                for (let index = 0; index < Math.min(pageCount, 2); index += 1) {
                    const generated = join(outputDir, `pdf-page-${index + 1}.png`);
                    const legacy = join(outputDir, `report-${index + 1}.png`);
                    if (!existsSync(generated) && existsSync(legacy)) {
                        renameSync(legacy, generated);
                    }
                    if (existsSync(generated)) {
                        pdfScreenshotPaths.push(generated);
                    }
                }
            } catch {
                // Optional: print-preview screenshots are the primary visual artifact.
            }

            summary[datasetKey] = {
                candidateCount,
                checks,
                artifacts: {
                    html: join(outputDir, 'print-document.html'),
                    pdf: pdfPath,
                    previewScreenshots,
                    pdfPageScreenshots: pdfScreenshotPaths,
                },
            };

            await printPage.close();
        }

        writeFileSync(join(artifactsRoot, 'validation-summary.json'), JSON.stringify(summary, null, 2), 'utf8');
        process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
    } finally {
        await browser.close();
        server.close();
    }
}

main().catch((error) => {
    console.error(error);
    process.exit(1);
});
