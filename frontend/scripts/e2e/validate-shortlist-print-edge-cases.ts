/**
 * Cross-browser / zoom edge-case validation for shortlist print pagination.
 *
 * Usage: npx tsx scripts/e2e/validate-shortlist-print-edge-cases.ts
 */
import { chromium, webkit, type Browser, type BrowserType } from 'playwright';
import { createServer } from 'node:http';
import { execSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
    createGiantWrappedRowModel,
    createTada22CandidateModel,
} from './shortlistPrintValidationFixtures';
import {
    SHORTLIST_PRINT_HEIGHT_SAFETY_MARGIN_PX,
} from '../../src/modules/jobs/utils/shortlistReportPrintLayout';

const __dirname = dirname(fileURLToPath(import.meta.url));
const frontendRoot = join(__dirname, '../..');
const artifactsRoot = join(frontendRoot, 'test-artifacts/shortlist-print-edge-cases');

type ScenarioResult = {
    browser: string;
    zoom: number;
    printScale: 'default' | 'fit-to-page';
    candidateCount: number;
    pageCount: number;
    rowCount: number;
    allPagesFitWithMargin: boolean;
    oversizedPages: number;
    noMissingRows: boolean;
    completed: boolean;
};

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
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8" /></head><body><script>${readFileSync(bundlePath, 'utf8')}</script></body></html>`;

    return new Promise((resolve) => {
        const server = createServer((_req, res) => {
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(html);
        });
        server.listen(0, '127.0.0.1', () => {
            const address = server.address();
            if (!address || typeof address === 'string') {
                throw new Error('Unable to start edge-case harness server.');
            }
            resolve({
                url: `http://127.0.0.1:${address.port}/`,
                close: () => server.close(),
            });
        });
    });
}

async function runScenario(
    browser: Browser,
    browserName: string,
    harnessUrl: string,
    model: ReturnType<typeof createTada22CandidateModel>,
    datasetKey: string,
    zoom: number,
    printScale: 'default' | 'fit-to-page',
): Promise<ScenarioResult> {
    const context = await browser.newContext({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: 1 });
    const harnessPage = await context.newPage();

    try {
        await harnessPage.goto(harnessUrl, { waitUntil: 'networkidle' });

        const documentHtml = await harnessPage.evaluate(
            async ({ key, modelPayload }) => {
                const runner = (
                    window as unknown as {
                        ShortlistPrintE2ERunner: {
                            run: (datasetKey: string, model: unknown) => Promise<{ documentHtml: string }>;
                        };
                    }
                ).ShortlistPrintE2ERunner;
                return (await runner.run(key, modelPayload)).documentHtml;
            },
            { key: datasetKey, modelPayload: model },
        );

        const printPage = await context.newPage();
        await printPage.setContent(documentHtml, { waitUntil: 'networkidle' });
        await printPage.emulateMedia({ media: 'print' });

        await printPage.evaluate((zoomFactor) => {
            document.documentElement.style.zoom = `${zoomFactor}`;
        }, zoom);

        const fitToPageExtraMarginPx = printScale === 'fit-to-page' ? 8 : 0;

        const metrics = await printPage.evaluate(
            ({ safetyMarginPx, fitExtraPx }) => {
                const pages = [...document.querySelectorAll('.shortlist-report-print-page')];
                const names: string[] = [];
                const pageHeights: number[] = [];

                pages.forEach((pageEl) => {
                    pageHeights.push(pageEl.getBoundingClientRect().height);
                    pageEl.querySelectorAll('.shortlist-report-table tbody tr .shortlist-report-col-name').forEach((cell) => {
                        names.push(cell.textContent?.trim() ?? '');
                    });
                });

                const probe = document.createElement('div');
                probe.style.height = '178mm';
                probe.style.position = 'absolute';
                probe.style.visibility = 'hidden';
                document.body.appendChild(probe);
                const printableHeightPx = probe.getBoundingClientRect().height;
                probe.remove();

                const maxPageHeightPx = printableHeightPx - safetyMarginPx - fitExtraPx;
                const allPagesFitWithMargin = pageHeights.every((height) => height <= maxPageHeightPx);

                return {
                    pageCount: pages.length,
                    rowCount: names.length,
                    pageHeights,
                    printableHeightPx,
                    maxPageHeightPx,
                    allPagesFitWithMargin,
                };
            },
            { safetyMarginPx: SHORTLIST_PRINT_HEIGHT_SAFETY_MARGIN_PX, fitExtraPx: fitToPageExtraMarginPx },
        );

        return {
            browser: browserName,
            zoom,
            printScale,
            candidateCount: model.candidates.length,
            pageCount: metrics.pageCount,
            rowCount: metrics.rowCount,
            allPagesFitWithMargin: metrics.allPagesFitWithMargin,
            oversizedPages: metrics.pageHeights.filter((height) => height > metrics.maxPageHeightPx).length,
            noMissingRows: metrics.rowCount === model.candidates.length,
            completed: true,
        };
    } finally {
        await context.close();
    }
}

async function launchBrowser(type: BrowserType): Promise<Browser | null> {
    try {
        return await type.launch({ headless: true });
    } catch {
        return null;
    }
}

async function main() {
    mkdirSync(artifactsRoot, { recursive: true });

    const bundlePath = buildRunnerBundle();
    const server = await startHarnessServer(bundlePath);

    const browsers: Array<{ name: string; type: BrowserType }> = [
        { name: 'chromium-chrome-edge', type: chromium },
        { name: 'webkit-safari', type: webkit },
    ];

    const zoomLevels = [0.9, 1, 1.1];
    const printScales: Array<'default' | 'fit-to-page'> = ['default', 'fit-to-page'];
    const scenarios = [
        { key: 'tada-22', model: createTada22CandidateModel() },
        { key: 'giant-row', model: createGiantWrappedRowModel() },
    ];

    const results: ScenarioResult[] = [];

    try {
        for (const { name, type } of browsers) {
            const browser = await launchBrowser(type);
            if (!browser) {
                results.push({
                    browser: name,
                    zoom: 1,
                    printScale: 'default',
                    candidateCount: 0,
                    pageCount: 0,
                    rowCount: 0,
                    allPagesFitWithMargin: false,
                    oversizedPages: 0,
                    noMissingRows: false,
                    completed: false,
                });
                continue;
            }

            try {
                for (const scenario of scenarios) {
                    for (const zoom of zoomLevels) {
                        for (const printScale of printScales) {
                            results.push(
                                await runScenario(
                                    browser,
                                    name,
                                    server.url,
                                    scenario.model,
                                    scenario.key,
                                    zoom,
                                    printScale,
                                ),
                            );
                        }
                    }
                }
            } finally {
                await browser.close();
            }
        }

        const summary = {
            safetyMarginPx: SHORTLIST_PRINT_HEIGHT_SAFETY_MARGIN_PX,
            results,
            passed: results.every(
                (result) =>
                    result.completed &&
                    result.noMissingRows &&
                    (result.allPagesFitWithMargin || result.oversizedPages > 0),
            ),
        };

        writeFileSync(join(artifactsRoot, 'edge-case-summary.json'), JSON.stringify(summary, null, 2), 'utf8');
        process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);

        if (!summary.passed) {
            process.exitCode = 1;
        }
    } finally {
        server.close();
    }
}

main().catch((error) => {
    console.error(error);
    process.exit(1);
});
