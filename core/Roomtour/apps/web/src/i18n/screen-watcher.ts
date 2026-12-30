import { countryText, inOrder, screenText, titleGuard } from "./screen-text";

const NAMES = ["aria-label", "title", "placeholder", "alt"];
/** What a person writes, and code. The page itself has translate="no", but that is only for the browser. */
const LEAVE = "textarea, script, style, code, [contenteditable=true]";

const isHeld = titleGuard();

function changeText(node: Node) {
  const text = node.nodeValue ?? "";
  const known = screenText(text);
  const inList = known === text && node.parentElement instanceof HTMLOptionElement;
  const other = inOrder(inList ? countryText(text) : known);
  if (other === text || node.parentElement?.closest(LEAVE)) return;
  if (node.parentElement instanceof HTMLTitleElement && isHeld(text, performance.now())) return;
  // Only the value changes. React keeps its own node, so it can update or remove it later.
  node.nodeValue = other;
}

function changeNames(element: Element) {
  for (const name of NAMES) {
    const text = element.getAttribute(name);
    if (!text) continue;
    const other = screenText(text);
    if (other !== text) element.setAttribute(name, other);
  }
}

function changeAll(root: Node) {
  if (root.nodeType === Node.TEXT_NODE) return changeText(root);
  if (!(root instanceof Element)) return;
  changeNames(root);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (node instanceof Element) changeNames(node);
    else changeText(node);
  }
}

/**
 * Many screens have their texts written directly in the code, not in a language file. This changes
 * them on the page, before the browser draws it, so those screens need no change (F16).
 * It does not run in English. It returns a function that stops it.
 */
export function watchScreen(): () => void {
  const root = document.documentElement;
  changeAll(root);
  const watcher = new MutationObserver((changes) => {
    for (const { type, target, addedNodes } of changes) {
      if (type === "characterData") changeText(target);
      else if (type === "attributes") changeNames(target as Element);
      else addedNodes.forEach(changeAll);
    }
  });
  watcher.observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: NAMES });
  return () => watcher.disconnect();
}
