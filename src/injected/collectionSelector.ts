/**
 * A selector for a list: the picked item and its look-alikes (the same element in the other rows), nothing else.
 * The opposite of the unique selector: what makes the item unique (its text, id, exact link) is left out.
 */

import type { CollectionPick } from '../types';
import { joinShadow, splitShadow } from '../lib/shadowHosts';
import { composedContains, isUtilityClass, queryScoped, rootOf, SHADOW_TOP, shadowScope, visibleText } from './selectorGenerator';

const TEST_ATTRS = ['data-testid', 'data-test-id', 'data-test', 'data-cy', 'data-qa'];
const MAX_LEVELS = 6;          // how far up a repeating row is looked for
const MAX_ITEM_TEXTS = 20;     // texts kept as a sample of what the items showed
const MAX_ITEM_TEXT = 120;
const CELL_TAGS = new Set(['TD', 'TH']); // a cell's look-alikes are its column, not the other cells of its row

const semanticClass = (el: Element) => Array.from(el.classList).find(c => !isUtilityClass(c));
const quoted = (value: string) => `"${value.replace(/["\\]/g, '\\$&')}"`;

/** Tag, plus a test id or class the look-alikes can share. Test ids with digits are per item ("row-17"), so not shared. */
function kindCss(el: Element): string {
  const tag = el.tagName.toLowerCase();
  for (const attr of TEST_ATTRS) {
    const value = el.getAttribute(attr);
    if (value && !/\d/.test(value)) return `${tag}[${attr}=${quoted(value)}]`;
  }
  const cls = semanticClass(el);
  return cls ? `${tag}.${CSS.escape(cls)}` : tag;
}

/** kindCss, with its position when the parent holds other children of the same kind (the title link, not the other link). */
function positionedCss(el: Element): string {
  const kind = kindCss(el);
  const siblings = Array.from(el.parentNode?.children ?? []);
  if (siblings.filter(c => c.matches(kind)).length < 2) return kind;
  return `${kind}:nth-of-type(${siblings.filter(c => c.tagName === el.tagName).indexOf(el) + 1})`;
}

/** A selector that matches only `el` in its own tree: its id when stable, else a path up to the first ancestor that singles it out. */
export function uniqueCss(el: Element): string {
  const root = rootOf(el);
  const parts: string[] = [];
  for (let node: Element | null = el; node && node !== document.documentElement; node = node.parentElement) {
    if (node.id && !/\d{3,}|[:]/.test(node.id)) {
      parts.unshift(`#${CSS.escape(node.id)}`);
      break;
    }
    parts.unshift(positionedCss(node));
    const matched = root.querySelectorAll(parts.join(' > '));
    if (matched.length === 1 && matched[0] === el) break;
    if (node.parentNode instanceof ShadowRoot) parts[0] += SHADOW_TOP;
  }
  return parts.join(' > ');
}

function query(el: Element, selector: string): Element[] {
  try {
    return Array.from(rootOf(el).querySelectorAll(selector));
  } catch {
    return [];
  }
}

/** "/docs/hb-product/335061" → "/docs/hb-product/": item links share the path, not the id at its end. */
function hrefPrefix(href: string): string | null {
  const path = href.split(/[?#]/)[0];
  const cut = path.lastIndexOf('/');
  return cut > 0 && cut < path.length - 1 ? path.slice(0, cut + 1) : null;
}

/** Text of one item, child elements included, whitespace collapsed: what a test reads from it. */
export function itemText(el: Element): string {
  const text = el instanceof HTMLElement ? visibleText(el) : el.textContent ?? '';
  return text.replace(/\s+/g, ' ').trim().slice(0, MAX_ITEM_TEXT);
}

const sameItems = (a: Element[], b: Element[]) => a.length === b.length && a.every((el, i) => el === b[i]);

/** Items a selector matches inside `within` (its descendants, in the tree `el` is in), or on the whole page. */
function queryIn(el: Element, selector: string, within?: Element | null): Element[] {
  if (!within) return query(el, selector);
  if (rootOf(within) !== rootOf(el)) return query(el, selector).filter(item => composedContains(within, item));
  try {
    return Array.from(within.querySelectorAll(selector));
  } catch {
    return [];
  }
}

/**
 * The shortest selector that matches exactly the same items, on the page or inside `within`: the last parts
 * of the path ("h3.title", "#results a.hit"), or the full path when nothing shorter does. A bare tag ("td") is too easy to break,
 * a custom element's ("user-card") is not.
 */
function shortestEquivalent(el: Element, selector: string, items: Element[], within?: Element | null): string {
  const parts = selector.split(' > ');
  const anchor = parts[0].startsWith('#') ? parts[0] : null;
  const candidates: string[] = [];
  for (let k = 1; k < parts.length; k++) {
    const tail = parts.slice(-k);
    candidates.push(tail.join(' '), tail.join(' > '));
    if (anchor) candidates.push(`${anchor} ${tail.join(' ')}`);
  }
  if (selector.includes(SHADOW_TOP)) candidates.push(selector.replace(SHADOW_TOP, ''));
  for (const candidate of candidates) {
    if (!/[.#[]|(^| )[a-z]\w*-/.test(candidate)) continue;
    if (sameItems(queryIn(el, candidate, within), items)) return candidate;
  }
  return selector;
}

function pickOf(selector: string, items: Element[]): CollectionPick {
  return { selector, count: items.length, itemTexts: items.slice(0, MAX_ITEM_TEXTS).map(itemText) };
}

/** A list scoped by a container: the items inside it count; how many the selector finds on the whole page is kept too. */
function scopedPick(selector: string, items: Element[], pageItems: Element[], pickedOutside = false): CollectionPick {
  return { ...pickOf(selector, items), pageCount: pageItems.length, ...(pickedOutside ? { pickedOutside } : {}) };
}

/**
 * The list `el` is one item of. Each level up is tried as the repeating row ("the same element in every row");
 * the level that finds the most items wins, the lower one on a tie. The tester sees the matches and can edit the selector.
 */
export function collectionFor(el: Element, within?: Element | null): CollectionPick {
  return matchCollection(el, within).pick;
}

/** collectionFor, with the matched elements: the items in scope, and those the selector finds outside the container. */
export function matchCollection(el: Element, within?: Element | null): { pick: CollectionPick; items: Element[]; outside: Element[] } {
  let best: { selector: string; items: Element[] } | null = null;
  const inner: Element[] = []; // from the row's child down to el
  let row: Element = el;
  for (let level = 0; level < MAX_LEVELS; level++) {
    const parent = row.parentNode;
    if (!parent || parent instanceof Document || parent === document.documentElement) break;
    const rowKind = kindCss(row);
    const hasPeers = Array.from(parent.children).some(c => c !== row && c.matches(rowKind));
    if (hasPeers && !(level === 0 && CELL_TAGS.has(el.tagName))) {
      const rowCss = parent instanceof Element ? `${uniqueCss(parent)} > ${rowKind}` : rowKind + SHADOW_TOP;
      const selector = [rowCss, ...inner.map(positionedCss)].join(' > ');
      const items = query(el, selector);
      if (items.length >= 2 && items.includes(el) && items.length > (best?.items.length ?? 0)) best = { selector, items };
    }
    if (!(parent instanceof Element)) break;
    inner.unshift(row);
    row = parent;
  }
  if (!best) best = { selector: uniqueCss(el), items: [el] };

  // Flat lists hold other links of the same kind (a category link after each title): item links share a path prefix
  const href = el.getAttribute('href');
  const prefix = href && hrefPrefix(href);
  if (prefix) {
    const selector = `${best.selector}[href^=${quoted(prefix)}]`;
    const items = query(el, selector);
    if (items.length >= 2 && items.length < best.items.length && items.includes(el)) best = { selector, items };
  }
  // One item per component: the price in the shadow root of every <product-card>
  const root = rootOf(el);
  if (best.items.length < 2 && root instanceof ShadowRoot) {
    const selector = joinShadow([matchCollection(root.host).pick.selector], uniqueCss(el));
    const items = queryScoped(selector);
    if (items.length >= 2 && items.includes(el)) {
      if (!within) return { pick: pickOf(selector, items), items, outside: [] };
      const inside = items.filter(item => composedContains(within, item));
      return {
        pick: scopedPick(selector, inside, items, !composedContains(within, el)),
        items: inside,
        outside: items.filter(item => !composedContains(within, item)),
      };
    }
  }

  const scope = shadowScope(el);
  if (!within) return { pick: pickOf(scope + shortestEquivalent(el, best.selector, best.items), best.items), items: best.items, outside: [] };

  // Inside a container: only its items count, and the selector only has to be right inside it ("h3.name").
  // The page count is for that same selector, so it shows what the container leaves out.
  const pickedOutside = !composedContains(within, el);
  const selector = pickedOutside
    ? best.selector
    : shortestEquivalent(el, best.selector, best.items.filter(item => composedContains(within, item)), within);
  const pageItems = query(el, selector);
  const inside = pageItems.filter(item => composedContains(within, item));
  return {
    pick: scopedPick(scope + selector, inside, pageItems, pickedOutside),
    items: inside,
    outside: pageItems.filter(item => !composedContains(within, item)),
  };
}

/**
 * What a selector matches now, inside `within` when the list has a container; null when it is not valid CSS.
 * `shorten`: also look for a shorter selector with the same items (when the container changed, not for a typed one).
 */
export function checkCollection(selector: string, within?: Element | null, shorten = false): { items: Element[]; pageItems: Element[]; pick: CollectionPick } | null {
  let pageItems: Element[];
  try {
    pageItems = queryScoped(selector);
  } catch {
    return null;
  }
  const inScope = (all: Element[]) => (within ? all.filter(item => composedContains(within, item)) : all);
  let items = inScope(pageItems);
  // Nothing in scope: any selector "matches the same nothing", so keep the one given
  const { hosts, css } = splitShadow(selector);
  const shortened = shorten && items.length ? joinShadow(hosts, shortestEquivalent(items[0], css, items, within)) : selector;
  if (shortened !== selector) {
    pageItems = queryScoped(shortened);
    items = inScope(pageItems);
  }
  return { items, pageItems, pick: within ? scopedPick(shortened, items, pageItems) : pickOf(shortened, items) };
}
