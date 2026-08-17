'use client';

import { forwardRef, useImperativeHandle, useLayoutEffect, useRef } from 'react';
import {
    AlignLeft,
    Bold,
    Heading2,
    Image as ImageIcon,
    Italic,
    Link2,
    List,
    ListOrdered,
    Quote,
    Redo2,
    Table2,
    Underline,
    Undo2,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { sanitizeRichHtml } from '@/shared/html';
import {
    getCaretTextOffset,
    setCaretTextOffset,
} from '@/modules/bulk-email/components/contentEditableSelection';

type Props = {
    value: string;
    onChange: (html: string) => void;
    fill?: boolean;
};

export type RichTextEditorHandle = {
    insertText: (text: string) => void;
};

const TOOLBAR_BUTTON =
    'rounded-md p-1.5 text-gray-600 transition hover:bg-gray-100 hover:text-gray-900';

export const RichTextEditor = forwardRef<RichTextEditorHandle, Props>(function RichTextEditor(
    { value, onChange, fill = false },
    ref,
) {
    const editorRef = useRef<HTMLDivElement>(null);
    const lastEmittedHtmlRef = useRef(sanitizeRichHtml(value));
    const hasInitializedRef = useRef(false);

    const readSanitizedHtml = () => sanitizeRichHtml(editorRef.current?.innerHTML ?? '');

    const emitChange = (sanitized: string) => {
        if (sanitized === lastEmittedHtmlRef.current) return;
        lastEmittedHtmlRef.current = sanitized;
        onChange(sanitized);
    };

    const syncFromEditor = (options?: { normalizeDom?: boolean; preserveCaret?: boolean }) => {
        if (!editorRef.current) return;
        const { normalizeDom = false, preserveCaret = true } = options ?? {};
        const caretOffset = preserveCaret ? getCaretTextOffset(editorRef.current) : null;
        const sanitized = readSanitizedHtml();

        if (normalizeDom && editorRef.current.innerHTML !== sanitized) {
            editorRef.current.innerHTML = sanitized;
            if (caretOffset != null) {
                setCaretTextOffset(editorRef.current, caretOffset);
            }
        }

        emitChange(sanitized);
    };

    useLayoutEffect(() => {
        if (!editorRef.current) return;

        const sanitized = sanitizeRichHtml(value);
        if (!hasInitializedRef.current) {
            hasInitializedRef.current = true;
            lastEmittedHtmlRef.current = sanitized;
            editorRef.current.innerHTML = sanitized;
            return;
        }

        if (sanitized === lastEmittedHtmlRef.current) return;

        lastEmittedHtmlRef.current = sanitized;
        editorRef.current.innerHTML = sanitized;
    }, [value]);

    const exec = (command: string, valueArg?: string) => {
        editorRef.current?.focus();
        document.execCommand(command, false, valueArg);
        syncFromEditor({ normalizeDom: true, preserveCaret: true });
    };

    useImperativeHandle(ref, () => ({
        insertText: (text: string) => {
            editorRef.current?.focus();
            document.execCommand('insertText', false, text);
            syncFromEditor({ normalizeDom: true, preserveCaret: true });
        },
    }));

    return (
        <div
            className={cn(
                'overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm',
                fill ? 'flex h-full min-h-[300px] flex-col' : 'min-h-[220px]',
            )}
        >
            <div className="flex shrink-0 flex-wrap items-center gap-1 border-b border-gray-100 bg-gray-50/80 px-2 py-2">
                <button type="button" className={TOOLBAR_BUTTON} onClick={() => exec('bold')} aria-label="Bold">
                    <Bold className="h-4 w-4" />
                </button>
                <button type="button" className={TOOLBAR_BUTTON} onClick={() => exec('italic')} aria-label="Italic">
                    <Italic className="h-4 w-4" />
                </button>
                <button type="button" className={TOOLBAR_BUTTON} onClick={() => exec('underline')} aria-label="Underline">
                    <Underline className="h-4 w-4" />
                </button>
                <button type="button" className={TOOLBAR_BUTTON} onClick={() => exec('formatBlock', 'h2')} aria-label="Heading">
                    <Heading2 className="h-4 w-4" />
                </button>
                <button type="button" className={TOOLBAR_BUTTON} onClick={() => exec('insertUnorderedList')} aria-label="Bullet list">
                    <List className="h-4 w-4" />
                </button>
                <button type="button" className={TOOLBAR_BUTTON} onClick={() => exec('insertOrderedList')} aria-label="Number list">
                    <ListOrdered className="h-4 w-4" />
                </button>
                <button
                    type="button"
                    className={TOOLBAR_BUTTON}
                    onClick={() => exec('createLink', 'https://example.com')}
                    aria-label="Insert link"
                >
                    <Link2 className="h-4 w-4" />
                </button>
                <button
                    type="button"
                    className={TOOLBAR_BUTTON}
                    onClick={() => exec('insertImage', 'https://placehold.co/120x40')}
                    aria-label="Insert image"
                >
                    <ImageIcon className="h-4 w-4" />
                </button>
                <button
                    type="button"
                    className={TOOLBAR_BUTTON}
                    onClick={() => exec('insertHTML', '<table border="1"><tr><td>Cell</td></tr></table>')}
                    aria-label="Insert table"
                >
                    <Table2 className="h-4 w-4" />
                </button>
                <button type="button" className={TOOLBAR_BUTTON} onClick={() => exec('formatBlock', 'blockquote')} aria-label="Quote">
                    <Quote className="h-4 w-4" />
                </button>
                <button type="button" className={TOOLBAR_BUTTON} onClick={() => exec('undo')} aria-label="Undo">
                    <Undo2 className="h-4 w-4" />
                </button>
                <button type="button" className={TOOLBAR_BUTTON} onClick={() => exec('redo')} aria-label="Redo">
                    <Redo2 className="h-4 w-4" />
                </button>
                <button type="button" className={TOOLBAR_BUTTON} onClick={() => exec('justifyLeft')} aria-label="Align left">
                    <AlignLeft className="h-4 w-4" />
                </button>
            </div>
            <div
                ref={editorRef}
                contentEditable
                suppressContentEditableWarning
                className={cn(
                    'px-4 py-3 text-sm leading-relaxed text-gray-800 outline-none transition',
                    fill ? 'min-h-[250px] flex-1 overflow-y-auto' : 'min-h-[220px]',
                    '[&_a]:text-purple-700 [&_a]:underline [&_blockquote]:border-l-4 [&_blockquote]:border-gray-200 [&_blockquote]:pl-3',
                )}
                onInput={() => syncFromEditor({ normalizeDom: false, preserveCaret: true })}
                onBlur={() => syncFromEditor({ normalizeDom: true, preserveCaret: false })}
            />
        </div>
    );
});
