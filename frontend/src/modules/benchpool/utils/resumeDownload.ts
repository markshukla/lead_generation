import { benchpoolService } from '@/modules/benchpool/services/benchpoolService';
import { downloadBlob } from '@/modules/candidates/utils/resumeDownload';

export function benchpoolResumeZipFilename(date = new Date()): string {
    return `BenchPool_Resumes_${date.toISOString().slice(0, 10)}.zip`;
}

export async function downloadBenchPoolResumes(candidateIds: Iterable<number>): Promise<void> {
    const ids = Array.from(candidateIds);
    const blob = await benchpoolService.downloadResumes(ids);
    downloadBlob(blob, benchpoolResumeZipFilename());
}
