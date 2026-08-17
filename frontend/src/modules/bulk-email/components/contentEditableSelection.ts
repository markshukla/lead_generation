/** Caret helpers for contentEditable — text-offset based (sufficient for rich email compose). */

export function getCaretTextOffset(root: HTMLElement): number {
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0) return 0;
    const range = selection.getRangeAt(0);
    if (!root.contains(range.endContainer)) return 0;
    const preRange = range.cloneRange();
    preRange.selectNodeContents(root);
    preRange.setEnd(range.endContainer, range.endOffset);
    return preRange.toString().length;
}

export function setCaretTextOffset(root: HTMLElement, offset: number): void {
    const selection = window.getSelection();
    if (!selection) return;

    let consumed = 0;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let textNode: Node | null = walker.nextNode();
    while (textNode) {
        const length = textNode.textContent?.length ?? 0;
        if (consumed + length >= offset) {
            const range = document.createRange();
            range.setStart(textNode, Math.max(0, offset - consumed));
            range.collapse(true);
            selection.removeAllRanges();
            selection.addRange(range);
            return;
        }
        consumed += length;
        textNode = walker.nextNode();
    }

    const range = document.createRange();
    range.selectNodeContents(root);
    range.collapse(false);
    selection.removeAllRanges();
    selection.addRange(range);
}
