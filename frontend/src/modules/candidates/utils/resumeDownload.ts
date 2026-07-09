import { candidateService } from '@/modules/candidates/services/candidateService';

export function resumeZipFilename(date = new Date()): string {
    return `Resumes_${date.toISOString().slice(0, 10)}.zip`;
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

export async function downloadCandidateResumes(candidateIds: Iterable<number>): Promise<void> {
    const ids = Array.from(candidateIds);
    const blob = await candidateService.downloadResumes(ids);
    downloadBlob(blob, resumeZipFilename());
}
