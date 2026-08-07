import { fireEvent, render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { RichTextEditor } from '@/modules/bulk-email/components/RichTextEditor';

describe('RichTextEditor', () => {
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
        expect(editor.innerHTML).toBe('<p>Edited</p>');
    });
});
