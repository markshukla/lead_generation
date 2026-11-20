'use client';

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Eraser, FileUp, ListChecks, Loader2, X } from 'lucide-react';
import { ModalBackdrop } from '@/components/ui/ModalBackdrop';
import { Button } from '@/components/ui/Button';
import {
    QUESTION_FILE_ACCEPT,
    parseScreeningQuestions,
    readQuestionFile,
} from '@/modules/jobs/utils/parseScreeningQuestions';

type Props = {
    open: boolean;
    onClose: () => void;
    /** Called with the cleaned questions when the user confirms. */
    onLoad: (questions: string[]) => void;
};

/** Mounted only while open, so the pasted text never survives a close. */
export function LoadScreeningQuestionsDialog({ open, onClose, onLoad }: Props) {
    if (!open) return null;
    return <LoadScreeningQuestionsDialogInner onClose={onClose} onLoad={onLoad} />;
}

function LoadScreeningQuestionsDialogInner({ onClose, onLoad }: Omit<Props, 'open'>) {
    const titleId = useId();
    const textareaId = useId();
    const fileInputId = useId();
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const [text, setText] = useState('');
    const [dropAnswers, setDropAnswers] = useState(true); // On by default: pasted lists usually come as "question : answer".
    const [fileName, setFileName] = useState('');
    const [reading, setReading] = useState(false);
    const [fileError, setFileError] = useState('');

    const questions = useMemo(() => parseScreeningQuestions(text, { dropAnswers }), [text, dropAnswers]);

    useEffect(() => {
        const timer = window.setTimeout(() => textareaRef.current?.focus(), 0);
        return () => window.clearTimeout(timer);
    }, []);

    const handleFile = async (file: File | undefined) => {
        if (!file) return;
        setFileError('');
        setReading(true);
        try {
            const fileText = (await readQuestionFile(file)).trim();
            // Add the file below what is already pasted, so several files/pastes build one list.
            setText((prev) => (prev.trim() ? `${prev.replace(/\s+$/, '')}\n${fileText}` : fileText));
            setFileName((prev) => (prev ? `${prev}, ${file.name}` : file.name));
        } catch (err) {
            setFileError(err instanceof Error ? err.message : 'Could not read this file.');
        } finally {
            setReading(false);
        }
    };

    /** Empties the paste box (and so the preview) and forgets loaded files. */
    const clearContent = () => {
        setText('');
        setFileName('');
        setFileError('');
        textareaRef.current?.focus();
    };

    // Escape closes only this pop-up; the screening window behind ignores it (data-escape-local).
    const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        onClose();
    };

    return (
        <ModalBackdrop onClose={onClose} className="z-[90]">
            <div
                data-escape-local="true"
                className="flex max-h-[85vh] w-[94vw] max-w-4xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl"
                onClick={(event) => event.stopPropagation()}
                onKeyDown={onKeyDown}
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
            >
                <div className="flex shrink-0 items-start justify-between gap-3 border-b border-gray-100 px-5 py-3.5">
                    <div>
                        <h2 id={titleId} className="text-base font-semibold text-gray-900">
                            Load questions
                        </h2>
                        <p className="mt-0.5 text-xs text-gray-500">
                            Upload a file or paste questions — one per line. Numbering and bullets are removed.
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="shrink-0 rounded-lg p-1.5 text-gray-400 transition hover:bg-gray-100 hover:text-gray-600"
                        aria-label="Close load questions"
                    >
                        <X className="h-5 w-5" />
                    </button>
                </div>

                <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-auto p-5 md:grid-cols-2">
                    {/* Left: file + paste box */}
                    <div className="flex min-h-0 flex-col gap-3">
                        <div>
                            <span className="mb-1.5 block text-[12px] font-semibold text-gray-700">Load from file</span>
                            <div className="flex flex-wrap items-center gap-2">
                                <label
                                    htmlFor={fileInputId}
                                    className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-[13px] font-medium text-gray-700 transition hover:border-purple-300 hover:bg-purple-50"
                                >
                                    {reading ? (
                                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                                    ) : (
                                        <FileUp className="h-4 w-4" aria-hidden />
                                    )}
                                    Choose file
                                </label>
                                <input
                                    id={fileInputId}
                                    type="file"
                                    accept={QUESTION_FILE_ACCEPT}
                                    className="sr-only"
                                    aria-label="Question file"
                                    onChange={(event) => {
                                        void handleFile(event.target.files?.[0]);
                                        event.target.value = '';
                                    }}
                                />
                                <span className="text-[12px] text-gray-500">
                                    {fileName || '.txt, .csv, .md or .docx'}
                                </span>
                            </div>
                            {fileError ? (
                                <p className="mt-1.5 text-[12px] font-medium text-red-700" role="alert">
                                    {fileError}
                                </p>
                            ) : null}
                        </div>

                        <div className="flex min-h-0 flex-1 flex-col">
                            <label htmlFor={textareaId} className="mb-1.5 block text-[12px] font-semibold text-gray-700">
                                Paste questions
                            </label>
                            <textarea
                                id={textareaId}
                                ref={textareaRef}
                                value={text}
                                onChange={(event) => setText(event.target.value)}
                                spellCheck
                                placeholder={'Telugu fluency\nHindi fluency\nExpected salary\nNotice period'}
                                className="min-h-[260px] flex-1 resize-none rounded-lg border border-gray-200 bg-white px-3 py-2 text-[13px] leading-[1.6] text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-purple-400/40"
                            />
                            <label className="mt-2 inline-flex items-center gap-2 text-[12px] text-gray-600">
                                <input
                                    type="checkbox"
                                    checked={dropAnswers}
                                    onChange={(event) => setDropAnswers(event.target.checked)}
                                    className="h-3.5 w-3.5 rounded border-gray-300 text-purple-600 focus:ring-purple-400"
                                />
                                Lines include answers after &quot;:&quot; — keep only the question
                            </label>
                        </div>
                    </div>

                    {/* Right: cleaned preview */}
                    <section aria-label="Questions preview" className="flex min-h-0 flex-col">
                        <div className="mb-1.5 flex items-center justify-between">
                            <span className="text-[12px] font-semibold text-gray-700">Questions to load</span>
                            <span className="text-[12px] text-gray-500">{questions.length} found</span>
                        </div>
                        <div className="min-h-[260px] flex-1 overflow-auto rounded-lg border border-gray-200 bg-gray-50/60 px-3 py-2">
                            {questions.length === 0 ? (
                                <p className="py-6 text-center text-[13px] text-gray-400">
                                    The trimmed questions will appear here.
                                </p>
                            ) : (
                                <ol className="list-decimal space-y-1 pl-5 text-[13px] leading-[1.55] text-gray-900">
                                    {questions.map((question) => (
                                        <li key={question} className="break-words">
                                            {question}
                                        </li>
                                    ))}
                                </ol>
                            )}
                        </div>
                    </section>
                </div>

                <div className="flex shrink-0 items-center justify-end gap-2 border-t border-gray-100 px-5 py-3">
                    <Button
                        type="button"
                        variant="outline"
                        onClick={clearContent}
                        disabled={!text && !fileName && !fileError}
                        className="mr-auto gap-2"
                    >
                        <Eraser className="h-4 w-4" aria-hidden />
                        Clear content
                    </Button>
                    <Button type="button" variant="outline" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button
                        type="button"
                        onClick={() => onLoad(questions)}
                        disabled={questions.length === 0}
                        className="gap-2"
                    >
                        <ListChecks className="h-4 w-4" aria-hidden />
                        {questions.length > 0
                            ? `Add ${questions.length} question${questions.length === 1 ? '' : 's'}`
                            : 'Add questions'}
                    </Button>
                </div>
            </div>
        </ModalBackdrop>
    );
}
