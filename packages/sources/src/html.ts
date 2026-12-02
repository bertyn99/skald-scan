// Thin cheerio-like wrapper around node-html-parser.
//
// node-html-parser is ~3× faster than cheerio and ships fewer deps, but its
// API is DOM-like (querySelector, properties) rather than jQuery-like
// (chaining, methods). This wrapper bridges that gap so the 7 HTML-scraping
// providers can migrate from cheerio with minimal selector rewrites.
//
// Design goals:
// - Mirror the cheerio methods we actually use: load, find, text, attr, each,
//   map, first, last, eq, next, prev, parent, children, closest, html, filter,
//   contains, length, toArray.
// - Add helpers for patterns repeated across providers: textOf, attrOf,
//   textList, allText, absolutize.
// - Stay thin — no full jQuery reimplementation, just enough for 7 providers.

import { parse, type HTMLElement } from 'node-html-parser'

// ─── Core Query class ────────────────────────────────────────────────────

/**
 * A cheerio-compatible wrapper around one or more `HTMLElement`s from
 * `node-html-parser`. Every method that would return a cheerio collection
 * returns a new `Query`, enabling the same chaining style.
 *
 * Terminal methods (`text`, `attr`, `html`, `length`, `toArray`, `get`)
 * return primitives or raw arrays.
 */
export class Query {
  private readonly _els: HTMLElement[]

  constructor(elements: HTMLElement | HTMLElement[] | null | undefined) {
    if (elements == null) {
      this._els = []
    } else if (Array.isArray(elements)) {
      this._els = elements.filter((el): el is HTMLElement => el != null)
    } else {
      this._els = [elements]
    }
  }

  // ── Counting & access ──────────────────────────────────────────────────

  get length(): number {
    return this._els.length
  }

  /** Get the raw element at `index`, or `undefined`. */
  get(index: number): HTMLElement | undefined {
    return this._els[index]
  }

  /** Return all backing elements as a plain array. */
  toArray(): HTMLElement[] {
    return [...this._els]
  }

  // ── Traversal (return Query → chainable) ────────────────────────────────

  /**
   * Find all descendants of every element in this set that match `selector`.
   * Equivalent to cheerio's `.find()`.
   */
  find(selector: string): Query {
    const found: HTMLElement[] = []
    for (const el of this._els) {
      found.push(...el.querySelectorAll(selector))
    }
    return new Query(found)
  }

  /** First element, or an empty Query. */
  first(): Query {
    return new Query(this._els[0])
  }

  /** Last element, or an empty Query. */
  last(): Query {
    return new Query(this._els[this._els.length - 1])
  }

  /** Element at `index`, or an empty Query. */
  eq(index: number): Query {
    return new Query(this._els[index])
  }

  /** Next element sibling of the first element. */
  next(): Query {
    return new Query(this._els[0]?.nextElementSibling ?? null)
  }

  /** Previous element sibling of the first element. */
  prev(): Query {
    return new Query(this._els[0]?.previousElementSibling ?? null)
  }

  /** Parent element of the first element. */
  parent(): Query {
    return new Query(this._els[0]?.parentNode ?? null)
  }

  /**
   * Element children of the first element, optionally filtered by `selector`.
   * Unlike cheerio, this operates on the first element only (consistent with
   * `.parent()`, `.next()`).
   */
  children(selector?: string): Query {
    const kids = this._els[0]?.children ?? []
    if (!selector) return new Query(kids)
    return new Query(kids.filter(el => el.matches(selector)))
  }

  /** Closest ancestor (including self) matching `selector`. */
  closest(selector: string): Query {
    return new Query(this._els[0]?.closest(selector) ?? null)
  }

  // ── Terminal methods (return primitives) ───────────────────────────────

  /**
   * Concatenated decoded text of all elements and their descendants.
   * Equivalent to cheerio's `.text()`.
   */
  text(): string {
    return this._els.map(el => el.text).join('')
  }

  /**
   * Attribute of the first element. Returns `undefined` if not found.
   * Equivalent to cheerio's `.attr(name)`.
   */
  attr(name: string): string | undefined {
    return this._els[0]?.getAttribute(name)
  }

  /** `innerHTML` of the first element. Equivalent to cheerio's `.html()`. */
  html(): string {
    return this._els[0]?.innerHTML ?? ''
  }

  /** `outerHTML` of the first element. */
  outerHTML(): string {
    return this._els[0]?.outerHTML ?? ''
  }

  // ── Iteration ──────────────────────────────────────────────────────────

  /**
   * Iterate each element. Callback receives `(index, rawElement)` — use
   * {@link wrap} to get a `Query` for the element inside the callback.
   * Returns `this` for chaining.
   */
  each(fn: (index: number, el: HTMLElement) => void): this {
    this._els.forEach((el, i) => fn(i, el))
    return this
  }

  /**
   * Map each element to a value. Returns a plain array (no `.get()` needed).
   * Callback receives `(index, rawElement)`.
   */
  map<T>(fn: (index: number, el: HTMLElement) => T): T[] {
    return this._els.map((el, i) => fn(i, el))
  }

  // ── Filtering ──────────────────────────────────────────────────────────

  /**
   * Filter elements. Accepts a CSS selector string or a predicate function.
   */
  filter(selector: string): Query
  filter(predicate: (el: HTMLElement, index: number) => boolean): Query
  filter(selectorOrFn: string | ((el: HTMLElement, index: number) => boolean)): Query {
    if (typeof selectorOrFn === 'string') {
      return new Query(this._els.filter(el => el.matches(selectorOrFn)))
    }
    return new Query(this._els.filter((el, i) => selectorOrFn(el, i)))
  }

  /**
   * Keep only elements whose text content includes `text`.
   * Replaces cheerio's `:contains("text")` pseudo-selector.
   */
  contains(text: string): Query {
    return new Query(this._els.filter(el => el.text.includes(text)))
  }

  /** Remove elements that match `selector`. */
  not(selector: string): Query {
    return new Query(this._els.filter(el => !el.matches(selector)))
  }

  /** Does any element match `selector`? */
  is(selector: string): boolean {
    return this._els.some(el => el.matches(selector))
  }
}

// ─── Factory functions ───────────────────────────────────────────────────

/**
 * Parse an HTML string and return a `Query` wrapping the root node.
 * Drop-in replacement for `cheerio.load(html)` — returns an object with the
 * same selector API.
 *
 * @example
 * ```ts
 * import { load } from '../../html'
 * const $ = load(html)
 * $('.title').text().trim()
 * ```
 */
export function load(html: string): Query {
  return new Query(parse(html))
}

/**
 * Wrap one or more raw `HTMLElement`s into a `Query`.
 * Drop-in replacement for cheerio's `$(element)` re-wrapping pattern.
 *
 * @example
 * ```ts
 * import { load, wrap } from '../../html'
 * const $ = load(html)
 * $('.items').each((_, el) => {
 *   const $el = wrap(el)
 *   $el.find('.title').text()
 * })
 * ```
 */
export function wrap(el: HTMLElement | HTMLElement[] | null | undefined): Query {
  return new Query(el)
}

// ─── Extraction helpers (reduce repeated boilerplate) ────────────────────

/**
 * Find the first match for `selector` within `query` and return its trimmed
 * text. Returns empty string if no match.
 *
 * Common pattern across providers:
 * ```ts
 * // Before (cheerio):
 * $('.title').text().trim()
 *
 * // With helper:
 * textOf($, '.title')
 * ```
 */
export function textOf(query: Query, selector: string): string {
  return query.find(selector).first().text().trim()
}

/**
 * Find the first match for `selector` within `query` and return the named
 * attribute. Returns `null` if no match or attribute missing.
 */
export function attrOf(query: Query, selector: string, name: string): string | null {
  const el = query.find(selector).first()
  if (el.length === 0) return null
  return el.attr(name) ?? null
}

/**
 * Find all matches for `selector` within `query`, extract each element's
 * trimmed text, and filter out empty strings.
 */
export function textList(query: Query, selector: string): string[] {
  return query
    .find(selector)
    .map((_, el) => el.text.trim())
    .filter(t => t.length > 0)
}

/**
 * Resolve a possibly-relative URL against a base URL.
 * Handles `http://`, `https://`, `//` (protocol-relative), and absolute paths.
 *
 * @param base - Base URL (e.g. `https://example.com`).
 * @param href - URL to resolve (may be relative).
 * @returns Absolute URL.
 */
export function absolutize(base: string, href: string): string {
  const trimmed = href.trim()
  if (/^https?:\/\//i.test(trimmed)) return trimmed
  if (trimmed.startsWith('//')) return `https:${trimmed}`
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return ''
  try {
    const resolved = new URL(trimmed, base.endsWith('/') ? base : `${base}/`)
    return resolved.protocol === 'http:' || resolved.protocol === 'https:' ? resolved.href : ''
  } catch {
    const cleanBase = base.replace(/\/+$/, '')
    return `${cleanBase}/${trimmed.replace(/^\//, '')}`
  }
}
