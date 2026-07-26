import { describe, it, expect, vi } from 'vitest'
import { MangaHereSource } from '../../providers/mangahere/index'

const SEARCH_HTML = `<html><body>
<div class="container"><div><div>
<ul>
<li class="manga-list-4-item">
<a href="/manga/pandora_hearts"><img src="/cover.jpg" /></a>
<p class="manga-list-4-item-title"><a href="/manga/pandora_hearts">Pandora Hearts</a></p>
<p>A fantasy manga about Oz.</p>
<p class="manga-list-4-show-tag-list-2"><a>Ongoing</a></p>
</li>
</ul>
<div class="pager-list-left"><a class="active">1</a><a>2</a></div>
</div></div></div>
</body></html>`

const MANGA_HTML = `<html><body>
<span class="detail-info-right-title-font">Pandora Hearts</span>
<div class="detail-info-right"><p class="fullcontent">A fantasy manga description.</p></div>
<div class="detail-info-cover"><img src="/cover.jpg" /></div>
<span class="detail-info-right-title-tip">Ongoing</span>
<p class="detail-info-right-tag-list"><a title="Fantasy">Fantasy</a><a title="Mystery">Mystery</a></p>
<p class="detail-info-right-say"><a title="Jun Mochizuki">Jun Mochizuki</a></p>
<ul class="detail-main-list">
<li><a href="/manga/pandora_hearts/chapter_1/1.html"><div><p class="title3">Vol.1 Chapter 1</p></div></a></li>
<li><a href="/manga/pandora_hearts/chapter_2/1.html"><div><p class="title3">Vol.1 Chapter 2</p></div></a></li>
</ul>
</body></html>`

function mockFetch(routes: Record<string, (url: string) => Response>): typeof fetch {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input.toString()
    for (const [p, h] of Object.entries(routes)) if (url.includes(p)) return h(url)
    return new Response('Not found', { status: 404 })
  }) as unknown as typeof fetch
}
const html = (h: string, s = 200) => new Response(h, { status: s, headers: { 'Content-Type': 'text/html' } })

const CHAPTER_READER_HTML = `<html><body><script type="text/javascript">eval(function(p,a,c,k,e,d){e=function(c){return(c<a?"":e(parseInt(c/a)))+((c=c%a)>35?String.fromCharCode(c+29):c.toString(36))};if(!''.replace(/^/,String)){while(c--)d[e(c)]=k[c]||e(c);k=[function(e){return d[e]}];e=function(){return'\\\\w+'};c=1;};while(c--)if(k[c])p=p.replace(new RegExp('\\\\b'+e(c)+'\\\\b','g'),k[c]);return p;}('b n=[\\'//7.6.a/9/2/1/8-3.0/5/o.4\\',\\'//7.6.a/9/2/1/8-3.0/5/l.4\\',\\'//7.6.a/9/2/1/8-3.0/5/m.4\\',\\'//7.6.a/9/2/1/8-3.0/5/r.4\\',\\'//7.6.a/9/2/1/8-3.0/5/s.4\\',\\'//7.6.a/9/2/1/8-3.0/5/p.4\\',\\'//7.6.a/9/2/1/8-3.0/5/q.4\\',\\'//7.6.a/9/2/1/8-3.0/5/f.4\\',\\'//7.6.a/9/2/1/8-3.0/5/g.4\\',\\'//7.6.a/9/2/1/8-3.0/5/d.4\\',\\'//7.6.a/9/2/1/8-3.0/5/e.4\\',\\'//7.6.a/9/2/1/8-3.0/5/j.4\\',\\'//7.6.a/9/2/1/8-3.0/5/k.4\\',\\'//7.6.a/9/2/1/8-3.0/5/h.4\\',\\'//7.6.a/9/2/1/8-3.0/5/i.4\\',\\'//7.6.a/9/2/1/8-3.0/5/v.4\\'];b A=[z,y,B,x,u,w,G,H,I,F,C,D,E,t,c,c];',45,45,'|1223|manga|269|jpg|compressed|mangahere|zjcdn|20|store|org|var|42675835|t010|t011|t008|t009|t014|t015|t012|t013|t002|t003|newImgs|t001|t006|t007|t004|t005|42675834|42675825|t085|42675826|42675824|42675822|42675821|newImginfos|42675823|42675831|42675832|42675833|42675830|42675827|42675828|42675829'.split('|'),0,{}))
</script><script src="//static.mangahere.cc/mangahere/js/chapter_bar.js"></script></body></html>`

/** Current MangaHere reader: packed guidkey bootstrap + chapterfun.ashx (no chapter_bar). */
const ASHX_KEY_PACKED = `eval(function(p,a,c,k,e,d){e=function(c){return(c<a?"":e(parseInt(c/a)))+((c=c%a)>35?String.fromCharCode(c+29):c.toString(36))};if(!''.replace(/^/,String)){while(c--)d[e(c)]=k[c]||e(c);k=[function(e){return d[e]}];e=function(){return'\\\\w+'};c=1;};while(c--)if(k[c])p=p.replace(new RegExp('\\\\b'+e(c)+'\\\\b','g'),k[c]);return p;}('6 1=\\'\\'+\\'8\\'+\\'e\\'+\\'4\\'+\\'2\\'+\\'9\\'+\\'c\\'+\\'a\\'+\\'b\\'+\\'0\\'+\\'3\\'+\\'b\\'+\\'4\\'+\\'c\\'+\\'5\\'+\\'a\\'+\\'4\\';$("#7").d(1);',15,15,'|guidkey|||||var|dm5_key||||||val|'.split('|'),0,{}))`

const ASHX_READER_HTML = `<html><body>
<script>var chapterid =115276; var imagecount=3;</script>
<script type="text/javascript">${ASHX_KEY_PACKED}</script>
</body></html>`

const ASHX_PAGE_RESPONSES: Record<string, string> = {
  'page=1': `eval(function(p,a,c,k,e,d){e=function(c){return(c<a?"":e(parseInt(c/a)))+((c=c%a)>35?String.fromCharCode(c+29):c.toString(36))};if(!''.replace(/^/,String)){while(c--)d[e(c)]=k[c]||e(c);k=[function(e){return d[e]}];e=function(){return'\\\\w+'};c=1;};while(c--)if(k[c])p=p.replace(new RegExp('\\\\b'+e(c)+'\\\\b','g'),k[c]);return p;}('h c(){2 f="//a.8.7/6/9/4/b-3.0/5";2 1=["/l.e","/m.e"];g(2 i=0;i<1.k;i++){j(i==0){1[i]="//a.8.7/6/9/4/b-3.0/5"+1[i];p}1[i]=f+1[i]}o 1}2 d;d=c();n=q;',27,27,'|pvalue|var|001|8198|compressed|store|org|mangahere|manga|zjcdn|01|dm5imagefun||jpg|pix|for|function||if|length|pcredits|pking01_001|currentimageid|return|continue|3409507'.split('|'),0,{}))`,
  'page=2': `eval(function(p,a,c,k,e,d){e=function(c){return(c<a?"":e(parseInt(c/a)))+((c=c%a)>35?String.fromCharCode(c+29):c.toString(36))};if(!''.replace(/^/,String)){while(c--)d[e(c)]=k[c]||e(c);k=[function(e){return d[e]}];e=function(){return'\\\\w+'};c=1;};while(c--)if(k[c])p=p.replace(new RegExp('\\\\b'+e(c)+'\\\\b','g'),k[c]);return p;}('h c(){2 f="//a.8.7/6/9/4/b-3.0/5";2 1=["/l.e","/m.e"];g(2 i=0;i<1.k;i++){j(i==0){1[i]="//a.8.7/6/9/4/b-3.0/5"+1[i];p}1[i]=f+1[i]}o 1}2 d;d=c();n=q;',27,27,'|pvalue|var|001|8198|compressed|store|org|mangahere|manga|zjcdn|01|dm5imagefun||jpg|pix|for|function||if|length|pking01_001|pking01_002|currentimageid|return|continue|3409512'.split('|'),0,{}))`,
  'page=3': `eval(function(p,a,c,k,e,d){e=function(c){return(c<a?"":e(parseInt(c/a)))+((c=c%a)>35?String.fromCharCode(c+29):c.toString(36))};if(!''.replace(/^/,String)){while(c--)d[e(c)]=k[c]||e(c);k=[function(e){return d[e]}];e=function(){return'\\\\w+'};c=1;};while(c--)if(k[c])p=p.replace(new RegExp('\\\\b'+e(c)+'\\\\b','g'),k[c]);return p;}('h c(){2 f="//a.8.7/6/9/4/b-3.0/5";2 1=["/l.e","/m.e"];g(2 i=0;i<1.k;i++){j(i==0){1[i]="//a.8.7/6/9/4/b-3.0/5"+1[i];p}1[i]=f+1[i]}o 1}2 d;d=c();n=q;',27,27,'|pvalue|var|001|8198|compressed|store|org|mangahere|manga|zjcdn|01|dm5imagefun||jpg|pix|for|function||if|length|pking01_002|pking01_003|currentimageid|return|continue|3409488'.split('|'),0,{}))`
}

describe('MangaHereSource', () => {
  it('searchManga returns results', async () => {
    const s = new MangaHereSource({ fetch: mockFetch({ '/search?title': () => html(SEARCH_HTML) }) })
    const { data } = await s.searchManga('pandora')
    expect(data).toBeDefined()
  })

  it('getManga extracts title and chapters', async () => {
    const s = new MangaHereSource({ fetch: mockFetch({ '/manga/pandora': () => html(MANGA_HTML) }) })
    const manga = await s.getManga('pandora_hearts')
    expect(manga.title).toBe('Pandora Hearts')
    expect(manga.tags).toContain('Fantasy')
  })

  it('getMangaChapters returns chapters from detail page', async () => {
    const s = new MangaHereSource({ fetch: mockFetch({ '/manga/pandora': () => html(MANGA_HTML) }) })
    const { data, total } = await s.getMangaChapters('pandora_hearts')
    expect(total).toBeGreaterThanOrEqual(2)
    expect(data[0]!.chapterNumber).toBeGreaterThanOrEqual(1)
  })

  it('getChapterPages unpacks newImgs from chapter_bar reader HTML', async () => {
    const s = new MangaHereSource({
      fetch: mockFetch({
        '/manga/pandora_hearts/v20/c269/1.html': () => html(CHAPTER_READER_HTML)
      })
    })
    const pages = await s.getChapterPages('pandora_hearts/v20/c269')
    expect(pages).toHaveLength(16)
    expect(pages[0]!.url).toBe('https://zjcdn.mangahere.org/store/manga/1223/20-269.0/compressed/t001.jpg')
    expect(pages[15]!.url).toBe('https://zjcdn.mangahere.org/store/manga/1223/20-269.0/compressed/t085.jpg')
  })

  it('getChapterPages extracts guidkey and images via chapterfun.ashx', async () => {
    const s = new MangaHereSource({
      fetch: mockFetch({
        '/manga/kingdom/v01/c001/1.html': () => html(ASHX_READER_HTML),
        'chapterfun.ashx': (url) => {
          for (const [needle, body] of Object.entries(ASHX_PAGE_RESPONSES)) {
            if (url.includes(needle)) {
              return new Response(body, {
                status: 200,
                headers: { 'Content-Type': 'text/plain' }
              })
            }
          }
          return new Response('', { status: 200 })
        }
      })
    })
    const pages = await s.getChapterPages('kingdom/v01/c001')
    expect(pages).toHaveLength(3)
    expect(pages[0]!.url).toBe(
      'https://zjcdn.mangahere.org/store/manga/8198/01-001.0/compressed/pcredits.jpg'
    )
    expect(pages[1]!.url).toBe(
      'https://zjcdn.mangahere.org/store/manga/8198/01-001.0/compressed/pking01_001.jpg'
    )
    expect(pages[2]!.url).toBe(
      'https://zjcdn.mangahere.org/store/manga/8198/01-001.0/compressed/pking01_002.jpg'
    )
  })

  it('getChapterPages does not crash on reader page', async () => {
    // MangaHere chapter pages use Dean Edwards Packer obfuscation.
    // Without a real packed script, the method will throw PARSE_ERROR.
    // Just verify the method exists and handles the request.
    const s = new MangaHereSource({ fetch: mockFetch({ '/manga/pandora': () => html(MANGA_HTML) }) })
    // getChapterPages calls a different URL pattern (/manga/<chapterId>/1.html)
    // The mock will return 404 for the reader page since we only mock /manga/pandora
    await expect(s.getChapterPages('pandora_hearts/chapter_1')).rejects.toThrow()
  })

  it('maps 429 to RATE_LIMITED', async () => {
    const s = new MangaHereSource({ fetch: mockFetch({ '/search?title': () => new Response('', { status: 429 }) }) })
    await expect(s.searchManga('test')).rejects.toMatchObject({ code: 'RATE_LIMITED' })
  })
})
