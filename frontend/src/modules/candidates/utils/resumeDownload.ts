import { candidateService } from '@/modules/candidates/services/candidateService';
import { downloadBlob } from '@/shared/download/downloadBlob';

export function resumeZipFilename(date = new Date()): string {
    return `Resumes_${date.toISOString().slice(0, 10)}.zip`;
}

export async function downloadCandidateResumes(candidateIds: Iterable<number>): Promise<void> {
    const ids = Array.from(candidateIds);
    const blob = await candidateService.downloadResumes(ids);
    downloadBlob(blob, resumeZipFilename());
}
