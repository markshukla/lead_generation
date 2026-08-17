import { createRef } from 'react';
import { fireEvent, render } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RichTextEditor } from '@/modules/bulk-email/components/RichTextEditor';

describe('RichTextEditor', () => {
    beforeEach(() => {
        document.execCommand = vi.fn(() => true) as typeof document.execCommand;
    });
    it('sanitizes the initial HTML value before rendering', () => {
        const { container } = render(
            <RichTextEditor
                value={`<p>Draft</p><img src="x" onerror="alert('xss')" /><script>alert('boom')</script>`}
                onChange={vi.fn()}
            />,
        );

        expect(container.querySelector('script')).toBeNull();
        const editor = container.querySelector('[contenteditable="true"]');
        expect(editor?.innerHTML).toContain('<p>Draft</p>');
        expect(editor?.innerHTML).not.toContain('onerror=');
        expect(editor?.innerHTML).not.toContain('alert(');
    });

    it('sanitizes edited HTML before propagating it', () => {
        const onChange = vi.fn();
        const { container } = render(<RichTextEditor value="<p>Start</p>" onChange={onChange} />);
        const editor = container.querySelector('[contenteditable="true"]') as HTMLDivElement;

        editor.innerHTML = `<p>Edited</p><script>alert('xss')</script>`;
        fireEvent.input(editor);

        expect(onChange).toHaveBeenCalled();
        expect(onChange).toHaveBeenLastCalledWith('<p>Edited</p>');
        expect(editor.innerHTML).toContain('<script>');

        fireEvent.blur(editor);
        expect(editor.innerHTML).toBe('<p>Edited</p>');
    });

    it('inserts merge variables through the imperative handle', () => {
        const onChange = vi.fn();
        const ref = createRef<import('@/modules/bulk-email/components/RichTextEditor').RichTextEditorHandle>();
        render(<RichTextEditor ref={ref} value="<p>Hi</p>" onChange={onChange} />);

        ref.current?.insertText('{{joining_date}}');

        expect(document.execCommand).toHaveBeenCalledWith('insertText', false, '{{joining_date}}');
    });

    it('keeps edited content when parent re-renders after delete', () => {
        const onChange = vi.fn();
        const { container, rerender } = render(
            <RichTextEditor value="<p>444Hi {{candidate_name}}</p>" onChange={onChange} />,
        );
        const editor = container.querySelector('[contenteditable="true"]') as HTMLDivElement;

        editor.innerHTML = '<p>Hi {{candidate_name}}</p>';
        fireEvent.input(editor);

        expect(onChange).toHaveBeenLastCalledWith('<p>Hi {{candidate_name}}</p>');
        expect(editor.innerHTML).toBe('<p>Hi {{candidate_name}}</p>');

        rerender(<RichTextEditor value="<p>Hi {{candidate_name}}</p>" onChange={onChange} />);

        expect(editor.innerHTML).toBe('<p>Hi {{candidate_name}}</p>');
    });

    it('does not reset the editor while typing locally', () => {
        const onChange = vi.fn();
        const { container, rerender } = render(<RichTextEditor value="<p>Hi</p>" onChange={onChange} />);
        const editor = container.querySelector('[contenteditable="true"]') as HTMLDivElement;

        editor.innerHTML = '<p>444Hi</p>';
        fireEvent.input(editor);

        rerender(<RichTextEditor value="<p>444Hi</p>" onChange={onChange} />);

        expect(editor.innerHTML).toBe('<p>444Hi</p>');
    });
});
