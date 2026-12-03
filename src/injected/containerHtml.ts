/**
 * Strips a container element's outerHTML of noise (styles, scripts, event handlers,
 * long attributes, SVGs) so an LLM can use the structural context for locator generation.
 */

import { isSecretInput } from './secretInputs';

const REMOVE_TAGS = new Set(['script', 'style', 'svg']);
const STRIP_ATTRS = new Set(['style', 'src', 'srcset']);
const EVENT_ATTR_RE = /^on/i;
const SVG_PATH_ATTRS = new Set(['d', 'points']);
const MAX_ATTR_LEN = 100;
const MAX_HTML_LEN = 2000;

/**
 * A clean copy of `node`; null for noise. An open shadow root is written the way HTML declares one:
 * <template shadowrootmode="open"> as the first child of its host.
 */
function cleanCopy(node: Node): Node | null {
  if (!(node instanceof Element)) return node.cloneNode(false);
  if (REMOVE_TAGS.has(node.tagName.toLowerCase())) return null;

  // A <template>'s content is not its children, so only a deep clone keeps it
  const copy = node.cloneNode(node instanceof HTMLTemplateElement) as Element;
  // A secret input's typed value can sit in its `value` attribute
  if (isSecretInput(node)) copy.removeAttribute('value');
  for (const attr of Array.from(copy.attributes)) {
    const name = attr.name.toLowerCase();
    if (STRIP_ATTRS.has(name) || EVENT_ATTR_RE.test(name) || SVG_PATH_ATTRS.has(name)) copy.removeAttribute(attr.name);
    else if (attr.value.length > MAX_ATTR_LEN) copy.setAttribute(attr.name, attr.value.slice(0, MAX_ATTR_LEN));
  }

  const append = (target: Node, children: NodeListOf<ChildNode>) => {
    for (const child of Array.from(children)) {
      const childCopy = cleanCopy(child);
      if (childCopy) target.appendChild(childCopy);
    }
  };
  if (node.shadowRoot) {
    const template = document.createElement('template');
    template.setAttribute('shadowrootmode', 'open');
    append(template.content, node.shadowRoot.childNodes);
    copy.appendChild(template);
  }
  append(copy, node.childNodes);
  return copy;
}

export function stripContainerHtml(container: Element): string {
  const copy = cleanCopy(container);
  if (!(copy instanceof Element)) return '';

  // Get outerHTML and collapse whitespace
  let html = copy.outerHTML.replace(/\s+/g, ' ').trim();

  // Truncate if needed
  if (html.length > MAX_HTML_LEN) {
    html = html.slice(0, MAX_HTML_LEN) + '<!-- truncated -->';
  }

  return html;
}
