import { describe, expect, it } from 'vitest';
import {
    getCaretTextOffset,
    setCaretTextOffset,
} from '@/modules/bulk-email/components/contentEditableSelection';

describe('contentEditableSelection', () => {
    it('restores caret offset after html changes', () => {
        const root = document.createElement('div');
        root.innerHTML = '<p>Hello world</p>';
        document.body.appendChild(root);

        const textNode = root.querySelector('p')!.firstChild as Text;
        const selection = window.getSelection()!;
        const range = document.createRange();
        range.setStart(textNode, 6);
        range.collapse(true);
        selection.removeAllRanges();
        selection.addRange(range);

        expect(getCaretTextOffset(root)).toBe(6);

        root.innerHTML = '<p>Hello brave world</p>';
        setCaretTextOffset(root, 6);

        expect(getCaretTextOffset(root)).toBe(6);
        root.remove();
    });
});
