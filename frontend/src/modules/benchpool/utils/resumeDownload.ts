import { benchpoolService } from '@/modules/benchpool/services/benchpoolService';

export function benchpoolResumeZipFilename(date = new Date()): string {
    return `BenchPool_Resumes_${date.toISOString().slice(0, 10)}.zip`;
}

export function downloadBlob(blob: Blob, filename: string): void {
    const blobUrl = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = blobUrl;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 30_000);
}

export async function downloadBenchPoolResumes(candidateIds: Iterable<number>): Promise<void> {
    const ids = Array.from(candidateIds);
    const blob = await benchpoolService.downloadResumes(ids);
    downloadBlob(blob, benchpoolResumeZipFilename());
}
