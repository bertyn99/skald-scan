import { describe, it, expect } from 'vitest'
import { load, wrap, textOf, attrOf, textList, absolutize, Query } from '../html'

// ─── Fixtures ──────────────────────────────────────────────────────────────

const HTML = `
<div class="container">
  <h1 id="title">Hello World</h1>
  <ul class="items">
    <li class="item active"><a href="/link1">First</a><span class="label">Alpha</span></li>
    <li class="item"><a href="/link2">Second</a><span class="label">Beta</span></li>
    <li class="item"><a href="https://example.com/link3">Third</a><span class="label">Gamma</span></li>
  </ul>
  <div class="meta">
    <strong>Description</strong>
    <p>Some description text</p>
    <strong>Author(s)</strong>
    <a href="/author/1">Author Name</a>
  </div>
  <img src="/cover.jpg" alt="cover" data-id="42" />
  <input type="hidden" name="csrf" value="token123" />
  <p class="empty"></p>
  <script id="embedded" type="application/json">{"key":"value","num":42}</script>
</div>`

// ─── load() ───────────────────────────────────────────────────────────────

describe('load()', () => {
  it('parses HTML and returns a Query', () => {
    const $ = load(HTML)
    expect($).toBeInstanceOf(Query)
    expect($.length).toBeGreaterThan(0)
  })

  it('handles empty HTML', () => {
    const $ = load('')
    expect($.find('div').length).toBe(0)
  })
})

// ─── find() ───────────────────────────────────────────────────────────────

describe('Query.find()', () => {
  const $ = load(HTML)

  it('finds elements by class', () => {
    expect($.find('.item').length).toBe(3)
  })

  it('finds elements by tag', () => {
    expect($.find('li').length).toBe(3)
  })

  it('finds by complex selector', () => {
    expect($.find('ul.items > li.item.active').length).toBe(1)
  })

  it('finds nested elements', () => {
    const ul = $.find('ul.items')
    expect(ul.find('a').length).toBe(3)
  })

  it('returns empty Query for no matches', () => {
    expect($.find('.nonexistent').length).toBe(0)
  })

  it('supports nth-child selectors', () => {
    expect($.find('li:nth-child(2)').length).toBe(1)
    expect($.find('li:nth-child(2) a').attr('href')).toBe('/link2')
  })

  it('supports attribute selectors', () => {
    expect($.find('a[href^="https"]').length).toBe(1)
    expect($.find('[data-id]').attr('data-id')).toBe('42')
  })
})

// ─── text() ───────────────────────────────────────────────────────────────

describe('Query.text()', () => {
  const $ = load(HTML)

  it('extracts text from first match', () => {
    expect($.find('#title').text().trim()).toBe('Hello World')
  })

  it('extracts nested text', () => {
    const text = $.find('li.active').text()
    expect(text).toContain('First')
    expect(text).toContain('Alpha')
  })

  it('returns empty string for no matches', () => {
    expect($.find('.nonexistent').text()).toBe('')
  })

  it('returns empty for empty element', () => {
    expect($.find('.empty').text()).toBe('')
  })
})

// ─── attr() ───────────────────────────────────────────────────────────────

describe('Query.attr()', () => {
  const $ = load(HTML)

  it('gets attribute of first match', () => {
    expect($.find('a').attr('href')).toBe('/link1')
  })

  it('returns undefined for missing attribute', () => {
    expect($.find('a').attr('nonexistent')).toBeUndefined()
  })

  it('returns undefined for no matches', () => {
    expect($.find('.nonexistent').attr('href')).toBeUndefined()
  })

  it('gets data attributes', () => {
    expect($.find('img').attr('data-id')).toBe('42')
  })
})

// ─── first(), last(), eq() ────────────────────────────────────────────────

describe('Query.first(), last(), eq()', () => {
  const $ = load(HTML)

  it('first() returns first match', () => {
    expect($.find('li').first().text()).toContain('First')
  })

  it('last() returns last match', () => {
    expect($.find('li').last().text()).toContain('Gamma')
  })

  it('eq(n) returns nth match', () => {
    expect($.find('li').eq(1).text()).toContain('Second')
  })

  it('eq out of bounds returns empty Query', () => {
    expect($.find('li').eq(99).length).toBe(0)
  })
})

// ─── next(), prev(), parent() ─────────────────────────────────────────────

describe('Query.next(), prev(), parent()', () => {
  const $ = load(HTML)

  it('next() returns next sibling', () => {
    const strong = $.find('strong').first()
    expect(strong.next().text()).toContain('Some description')
  })

  it('parent() returns parent element', () => {
    const link = $.find('a').first()
    const parent = link.parent()
    expect(parent.attr('class')).toContain('item')
  })
})

// ─── children() ───────────────────────────────────────────────────────────

describe('Query.children()', () => {
  const $ = load(HTML)

  it('returns element children', () => {
    const ul = $.find('ul.items')
    expect(ul.children().length).toBe(3)
  })

  it('filters children by selector', () => {
    const ul = $.find('ul.items')
    expect(ul.children('.active').length).toBe(1)
  })
})

// ─── each(), map() ────────────────────────────────────────────────────────

describe('Query.each(), map()', () => {
  const $ = load(HTML)

  it('each iterates all elements', () => {
    const texts: string[] = []
    $.find('li').each((_, el) => {
      texts.push(el.text.trim())
    })
    expect(texts).toHaveLength(3)
    expect(texts[0]).toContain('First')
  })

  it('map transforms to array', () => {
    const hrefs = $.find('a').map((_, el) => el.getAttribute('href'))
    expect(hrefs).toEqual(['/link1', '/link2', 'https://example.com/link3', '/author/1'])
  })
})

// ─── contains() ───────────────────────────────────────────────────────────

describe('Query.contains()', () => {
  const $ = load(HTML)

  it('filters elements containing text', () => {
    const matching = $.find('strong').contains('Description')
    expect(matching.length).toBe(1)
  })

  it('returns empty when no match', () => {
    expect($.find('strong').contains('Nonexistent').length).toBe(0)
  })
})

// ─── filter() ─────────────────────────────────────────────────────────────

describe('Query.filter()', () => {
  const $ = load(HTML)

  it('filters by selector string', () => {
    expect($.find('li').filter('.active').length).toBe(1)
  })

  it('filters by predicate', () => {
    const hasLink = $.find('li').filter(el => el.querySelector('a') !== null)
    expect(hasLink.length).toBe(3)
  })
})

// ─── html(), outerHTML() ──────────────────────────────────────────────────

describe('Query.html(), outerHTML()', () => {
  const $ = load(HTML)

  it('html() returns innerHTML', () => {
    const inner = $.find('#title').html()
    expect(inner).toBe('Hello World')
  })

  it('outerHTML() returns outerHTML', () => {
    const outer = $.find('#title').outerHTML()
    expect(outer).toContain('<h1')
    expect(outer).toContain('Hello World')
  })

  it('extracts embedded JSON from script tag', () => {
    const json = $.find('#embedded').text()
    const parsed = JSON.parse(json)
    expect(parsed.key).toBe('value')
    expect(parsed.num).toBe(42)
  })
})

// ─── wrap() ───────────────────────────────────────────────────────────────

describe('wrap()', () => {
  const $ = load(HTML)

  it('wraps a raw HTMLElement', () => {
    const els = $.find('li').toArray()
    const wrapped = wrap(els[0]!)
    expect(wrapped.text()).toContain('First')
  })

  it('wraps null to empty Query', () => {
    expect(wrap(null).length).toBe(0)
  })
})

// ─── toArray(), get() ─────────────────────────────────────────────────────

describe('Query.toArray(), get()', () => {
  const $ = load(HTML)

  it('toArray() returns raw HTMLElement array', () => {
    const arr = $.find('li').toArray()
    expect(arr).toHaveLength(3)
    expect(arr[0]?.tagName).toBe('LI')
  })

  it('get(n) returns raw element', () => {
    const el = $.find('a').get(0)
    expect(el?.getAttribute('href')).toBe('/link1')
  })

  it('get out of bounds returns undefined', () => {
    expect($.find('a').get(99)).toBeUndefined()
  })
})

// ─── Helper functions ─────────────────────────────────────────────────────

describe('textOf()', () => {
  const $ = load(HTML)
  it('finds and returns trimmed text', () => {
    expect(textOf($, '#title')).toBe('Hello World')
  })
  it('returns empty string for no match', () => {
    expect(textOf($, '.nonexistent')).toBe('')
  })
})

describe('attrOf()', () => {
  const $ = load(HTML)
  it('finds and returns attribute', () => {
    expect(attrOf($, 'img', 'src')).toBe('/cover.jpg')
  })
  it('returns null for no match', () => {
    expect(attrOf($, '.nonexistent', 'src')).toBeNull()
  })
})

describe('textList()', () => {
  const $ = load(HTML)
  it('maps elements to text array', () => {
    expect(textList($, '.label')).toEqual(['Alpha', 'Beta', 'Gamma'])
  })
  it('filters out empty strings', () => {
    expect(textList($, '.empty')).toEqual([])
  })
})

describe('absolutize()', () => {
  it('passes through absolute URLs', () => {
    expect(absolutize('https://base.com', 'https://other.com/path')).toBe('https://other.com/path')
    expect(absolutize('https://base.com', 'http://other.com/path')).toBe('http://other.com/path')
  })
  it('resolves protocol-relative URLs', () => {
    expect(absolutize('https://base.com', '//cdn.example.com/img.jpg')).toBe('https://cdn.example.com/img.jpg')
  })
  it('resolves absolute paths', () => {
    expect(absolutize('https://base.com', '/path/to/page')).toBe('https://base.com/path/to/page')
  })
  it('resolves relative paths', () => {
    expect(absolutize('https://base.com', 'relative/path')).toBe('https://base.com/relative/path')
  })
  it('strips trailing slash from base', () => {
    expect(absolutize('https://base.com/', '/path')).toBe('https://base.com/path')
  })
})
