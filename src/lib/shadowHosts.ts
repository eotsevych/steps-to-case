/**
 * Inside the extension a selector in an open shadow root carries the way to it: "app-shell >>> user-card >>> button.save"
 * (hosts outermost first, see queryScoped). The export has no such selectors: the hosts are a list of their own.
 */
export const SHADOW_SEPARATOR = ' >>> ';

/** "a >>> b >>> css" → the hosts ["a", "b"] and the CSS inside the last one. */
export function splitShadow(selector: string): { hosts: string[]; css: string } {
  const parts = selector.split(SHADOW_SEPARATOR);
  return { hosts: parts.slice(0, -1), css: parts[parts.length - 1] };
}

export function joinShadow(hosts: string[], css: string): string {
  return [...hosts, css].join(SHADOW_SEPARATOR);
}
