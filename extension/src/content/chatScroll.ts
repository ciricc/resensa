// Shared scroll anchor between the widget chat and focus mode.
// The anchor is a message index plus the pixel offset of its top edge
// relative to the scroll viewport, so reflowing the chat (other width /
// height) keeps the same spot visible.

export interface ScrollAnchor {
  /** Message block index (data-resensa-msg). */
  index: number;
  /** Index of the visible block inside the message (-1 if none). */
  block: number;
  /** Offset of the visible block top relative to the scroll viewport top. */
  offset: number;
  /** Fallback: offset of the message top relative to the viewport top. */
  messageOffset: number;
  atBottom: boolean;
}

let anchor: ScrollAnchor = { index: 0, block: -1, offset: 0, messageOffset: 0, atBottom: true };
let owner: symbol | null = null;

export function resetScrollAnchor() {
  anchor = { index: 0, block: -1, offset: 0, messageOffset: 0, atBottom: true };
}

export function getScrollAnchor(): ScrollAnchor {
  return anchor;
}

export function saveScrollAnchor(next: ScrollAnchor) {
  anchor = next;
}

export function createScrollOwner(): symbol {
  return Symbol("resensa-chat-scroll");
}

export function takeScrollOwner(id: symbol) {
  owner = id;
}

export function releaseScrollOwner(id: symbol) {
  if (owner !== id) return;
  owner = null;
  window.dispatchEvent(new CustomEvent("resensa:chat-scroll-released"));
}

export function isScrollOwner(id: symbol): boolean {
  return owner === null || owner === id;
}
