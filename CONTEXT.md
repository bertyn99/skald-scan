# Skald Scan

Self-hosted manga catalog and reader: ingest titles from remote Sources, store chapters locally, and let guests browse and read them.

## Language

### Catalog identity

**Manga**:
A single catalog title we host — one identity in our catalog of works, regardless of how many Sources supply it.
_Avoid_: series, title, entry, work (except casual UI copy)

**Franchise**:
A named narrative umbrella that groups multiple distinct Manga (main title, sequels, spin-offs) — e.g. the Naruto franchise contains Naruto, Boruto (sequel), and Naruto Gaiden (spin-off). A Manga belongs to at most one Franchise. Not yet modeled in the schema; must not be confused with Source linkage or Merge. When stored, membership updates from linked Content Sources that expose the sequel — not from a kept Metadata Source listing. Intended to be guest-visible on the reader (e.g. “More in this Franchise”), similar to author recommendations.
_Avoid_: series (overloaded: ingest code often means “same Manga across Sources”), saga, universe

**Manga relation**:
A typed link between two Manga (sequel, prequel, spin-off, side story, same franchise, etc.). Distinct from Source linkage. Upstream, MangaDex and AniList expose these; most scrapers do not. Skald does not ingest or store them yet.
_Avoid_: relationship (MangaDex API jargon for any link including author/cover), related titles (too vague)

**Source**:
A remote origin we can obtain Manga metadata and chapters from (API, scraping, or other). One Manga may have many linked Content Sources. In `@skald-scan/sources`, each origin is a `MangaSource` implementation (MangaDex, ComicK, …). The MangaDex HTTP client is *inside* that Source — it is not itself a Source, and it is not an adapter.
_Avoid_: provider, scraper, site, CDN, adapter

**Source listing**:
A title as one Source knows it, identified by that Source's own id. A Content Source listing becomes Catalog identity only when Import or Fallback links it. A Metadata Source listing is never linked onto a Manga.
_Avoid_: source manga, remote manga, provider result, series (on a Source)

**Metadata Source**:
A Source that supplies listings and details only, by nature — never chapters or pages (e.g. AniList). Not an Import origin, not a scan Fallback candidate, and never a stored Source listing on a Manga. When it has a listing, that listing may group and Enrich; when it does not, Import still proceeds from Content Sources.
_Avoid_: FULL / METADATA (registry band names), treating a blocked Content Source as this, treating this as the only identity-trusted Source, requiring an AniList hit to Import

**Content Source**:
A Source whose origin can supply chapters and pages (and listings). The kind you Import from, the only kind scan Fallback links, and the only kind First-hit walks. A blocked or half-implemented integration does not make it a Metadata Source.
_Avoid_: FULL, provider, scraper

**Identity-trusted Source**:
A Source we trust to group Import listings of the same work and to Enrich identity fields. A role, not a kind: every Metadata Source, plus some Content Sources (MangaDex).
_Avoid_: Metadata Source (the kind that never has pages), trusted metadata (code name)

**Catalog**:
Everything we host that guests may browse and read under visibility rules (published, not merged-away, content rating, etc.).
_Avoid_: library (for the hosted corpus), inventory, collection (as the whole corpus)

**Library**:
A Member's personal saved Manga list (star / “Add to Library”). Future recommendations will use Library plus Reading history (in Library or not).
_Avoid_: catalog, bookmarks (except UI), favorites, favourite, collection (prefer Library in product language)

**Collection**:
Internal/storage name for curated Manga lists. Kind `library` is the Member's Library; custom kinds are not productized yet.
_Avoid_: exposing “collection” as a second guest-facing concept beside Library

**Like**:
A Member's lightweight public endorsement of a Manga (heart). Feeds Catalog popularity / trending only — not the Library and not recommendation membership. Independent of Library: liking does not add to Library; adding to Library does not like.
_Avoid_: upvote, follow (MangaDex sense), star (that is Library)

**Catalog Proposal**:
A Member ticket asking Admin to add a work that is not yet a Manga. Stored as its own row — never an unpublished Manga stub. Accept reuses Import (Admin searches Sources and imports); Link marks an already-hosted Manga; Decline closes the ticket. Duplicate pending titles with the same match key become supporters on one ticket.
_Avoid_: request, suggestion (Fallback already says “Suggested sources”), Import (that is the Admin operation), treating a Report as a Proposal

**Catalog Report**:
A Member ticket about a problem on an existing Manga or Chapter (unreadable chapter, missing chapters, bad metadata). Admin reviews, then uses Fallback / Sync / refresh-metadata / hide — not Import of a new title.
_Avoid_: Proposal, request, App Report, folding Reports into Proposals

**App Report**:
A Member ticket about the reader app itself (layout, broken control, performance). Captures the page path and optional viewport / user agent. Admin reviews in the same Inbox — not a Catalog Report and not a Proposal.
_Avoid_: Catalog Report, bug (as a table name), mixing into catalog_reports

**Shelf**:
A Member's continue-reading view — Manga with an active Reading position still in progress.
_Avoid_: Library, Reading history

**Reading history**:
Manga a Member has opened or finished (from reading progress), whether or not they are in the Library. Includes current Shelf items and older / completed reads. Intended signal for future recommendations alongside Library.
_Avoid_: Shelf (in-progress only), Library (saved list only), Like

### People and access

**Guest**:
Anyone using the reader without an account. May browse the Catalog and read Chapters; no server-side Library, Shelf, or Reading history sync. A Guest is still a reader in the everyday sense — do not reserve “reader” for accounts.
_Avoid_: anonymous user (except security talk), visitor

**Member**:
A signed-in account holder with personal Library, Shelf, Reading position sync, and offline downloads.
_Avoid_: reader (ambiguous with Guests and with `apps/reader`), user (too vague), account (prefer Member for the person)

**Admin**:
A Member with Catalog operations privileges (Import, Sync, Fallback, publish, user management).
_Avoid_: operator, maintainer (except ops chat)

### Ingestion

**Import**:
First-time creation of a Manga (and its primary Source link) from a Content Source listing. One Admin search: Content Sources are what you pick; identity-trusted Sources group hits of the same work when any return. A single Content Source hit is enough (e.g. FlameComics only — no AniList, no MangaDex).
_Avoid_: add, fetch, scrape (as the operation name), Importing from a Metadata Source listing alone, requiring an identity-trusted hit to Import

**Sync**:
End-to-end refresh of an already-linked Source: reconcile Chapter slots from remote, then download Pages until those Chapters are Available (or the work fails / is cancelled). One Sync is usually a Sync Job followed by zero or more Page download Jobs (and sometimes ZIP extract).
_Avoid_: import, update (too vague), crawl, Sync Job (that is only the list-reconcile step)

**Sync Job**:
The Job that reconciles the remote chapter list for a linked Source (`sync-chapters`) and admits a Download wave of Page download Jobs. Part of a Sync, not the whole Sync. It creates every missing Chapter slot as Pending (the Download backlog); it does not enqueue a Job per unfinished Chapter, and it is not a resume cursor. Relaunching it after a Page download crash does not “continue from chapter N.”
_Avoid_: Sync (the full pipeline), download, cursor, checkpoint, resume-from-N

**Sync config**:
Admin settings that govern Sync for a Manga / Source link (languages, cadence, and related knobs). Distinct from Source sync status (runtime) and from Job status.
_Avoid_: sync settings (vague), mangaDexSync (legacy implementation name)

**Link rank**:
Order of linked Content Sources on a Manga (first, second, third — Admin `#1` / `#2` / `#3`). First is the default origin for new Chapter slots and Scheduled Sync. A linked Source with no rank (Fallback auto-link today) is not in Slot assignment or Scheduled Sync. Metadata Sources are not ranked for pages.
_Avoid_: weight (that is derived from rank), primary (overloaded), charge

**Fallback**:
Discovering and linking additional Content Sources for an existing Manga by matching Source listings (auto-link or admin review). Recovers a DMCA'd or empty linked listing: link another Content Source, then Sync. Metadata Sources are not candidates.
_Avoid_: search (alone), resolve (alone), match, first-hit (that is the content walk), Enrichment (identity fill), Slot failover (that retargets an already-linked Source onto one Chapter)

**First-hit**:
Trying Content Sources in priority order until one returns usable chapters or pages. Does not create links or decide Catalog identity. Does not recover an empty linked listing by walking unlinked Sources — that is Fallback then Sync. Not used on Page download Jobs today (`pages()` is one Source, one remote chapter id).
_Avoid_: fallback (that is Fallback), Slot failover, retry (too generic)

**Enrichment**:
At Import, filling identity fields on a Manga from identity-trusted Sources in the search group when the chosen Content Source listing lacks them for that locale. The group may be MangaDex only, or empty — then fields stay as that Content Source listing has them. Copy, do not link. Later Franchise or identity updates come from linked Content Sources when they expose that info.
_Avoid_: Fallback, Import, overwrite, merge (that is Merge), keeping an AniList id on the Manga

**Merge**:
Collapsing a duplicate Manga row into another Manga (`mergedIntoId`). Different from Franchise (sequels and spin-offs stay separate Manga).
_Avoid_: combine, dedupe (as the product noun)

### Chapters and pages

**Chapter slot**:
The reader-facing unit of a Manga identified by `(chapterNumber, language)` — e.g. “Chapter 12 in EN.” At most one Available Chapter should fill a slot for guests. A slot is occupied when any Chapter for that pair is Available, Processing, or Pending; a Sync Job does not clone an occupied slot.
_Avoid_: chapter alone when you mean the logical identity across Sources; treating Unavailable as occupying the slot

**Slot candidate**:
A linked Content Source’s own remote chapter id for a Chapter slot — recorded even when that Source is not the one filling the slot. Page download needs this id; a MangaDex ticket cannot fetch FlameComics pages. Not yet stored: today a Sync Job on the second Source throws the id away when the slot is already occupied (cover / defer).
_Avoid_: Source listing (that is the whole title on that Source), First-hit, treating “Source is linked” as “we can download this Chapter from it”

**Slot assignment**:
Which linked Content Source is responsible for filling a given Chapter slot (the Chapter carries that Source’s provenance). Distinct from Slot failover (assignment is up front; failover is oneshot after retries exhaust). Not built as a split: today every new slot is stamped by whichever Sync Job created it, usually the first Link rank.
_Avoid_: Download wave (how many at once), Source courtesy (in-flight cap), charge

**Chapter**:
One sourced installment that fills a Chapter slot: belongs to one Manga, carries Source provenance, and holds Pages. A Sync or sync-range from another Source may replace provenance on the same Chapter (e.g. MangaDex Ch.12 incomplete → Comick) without creating a second slot.
_Avoid_: episode, issue, scan (scanlation slang for the installment)

**Slot failover**:
After **three** Page download failures on the assigned Source, replace that Chapter’s provenance with the next Slot candidate (by Link rank). Do not wait for five. Oneshot: that Chapter stays on the new Source; a later Sync Job on the old Source does not take it back. Three failures on every remaining Slot candidate mark the slot Unavailable. Same family of move as admin sync-range — one Chapter, not a sibling row. Metadata Sources are never candidates. Until a Sync Job records Slot candidates, failover live-lists the next ranked Content Source for that slot.
_Avoid_: Fallback, First-hit, failover (ambiguous), treating five same-Source retries as the product number, covering a slot

**Download attempt**:
One finished Page download Job that failed on the Chapter’s assigned Source. Rate-limit / 429 redelivery is not an attempt. Three attempts trigger Slot failover, not “give up on the slot.”
_Avoid_: queue retry, Reclaim, courtesy cooldown

**Fill order**:
Among Chapters that still need Pages, Page download proceeds by ascending chapterNumber, then language. Independent of Source listing order (many Sources return newest-first) and of Queue delivery order (not FIFO). A first Import of 134 Chapters therefore fills 1, then 2, … — not 134 first. A later Sync with 1–100 already Available fills 101 before 105. Newly seen higher-numbered slots join the Download backlog; they do not jump lower unfinished slots or a full Download wave.
_Avoid_: listing order, newest-first, queue arrival order, sortOrder-as-listing-index, newest-chapters-first

**Page**:
One ordered image belonging to a Chapter (the file we store and serve).
_Avoid_: using “page” for the reader’s current index — that is Reading position

**Reading position**:
Where a user left off in a Chapter (last page index / scroll), synced for signed-in users and local for guests.
_Avoid_: Page (the image entity), bookmark

**Chapter status** (pipeline):
- **Available** — Pages are ready to read
- **Pending** — Chapter slot exists; Pages not stored; waiting for a Download wave slot (including after a retryable download failure, once `nextAttemptAt` is due)
- **Processing** — download or extract in flight (admitted to a Download wave)
- **Unavailable** — failed, pruned, superseded, or gone remotely
_Avoid_: conflating these with Published; calling waiting Chapters Processing

**Published** (Chapter column):
`chapters.published` exists (default true) and is unused. Guest/Member visibility is Chapter status = Available. Manga `published` already gates the title. Do not filter on `chapters.published` until product needs a per-chapter hide.
_Avoid_: Available (pipeline); treating the unused column as live

### Pipeline and jobs

**Job**:
One unit of queued background work identified by a `jobId`, claimed for idempotency, then finished as completed, failed, or cancelled. Types include Import (`import-manga`), Sync Job (`sync-chapters`), Page download (`download-pages`), ZIP extract (`extract-zip`), and Fallback (`resolve-fallback`), plus maintenance jobs (taxonomy / scores / seeds).
_Avoid_: task (except Nitro scheduled tasks), message (transport only), worker (runtime), Sync (the pipeline — a Sync spans Jobs)

**Queue**:
Transport that carries Jobs to workers. Ops name two Queues (plus DLQs): the **Sync queue** (Import, Sync Job, Fallback, ZIP extract, maintenance) and the **Download queue** (Page download). Guests never see Queues.
_Avoid_: bus, topic; treating Sync queue vs Download queue as separate product concepts; calling consumer grouping a Download wave

**Download wave**:
At most ten Chapter slots per Manga that may be Processing at once (the Fill-order window — so a 134-Chapter Import does not dump every Chapter onto the Download queue). Completing a Job admits the next Pending Chapter in Fill order. Distinct from Cloudflare consumer grouping and from D1 insert chunking. The in-flight count is **live** Processing only (`updatedAt` within `QUEUE_PENDING_GRACE_MS`); older Processing with no live Job is a leaked slot and must not block admit (Reclaim returns it to Pending). A one-Source Import is usually bound by Source courtesy (six), not this ten.
_Avoid_: batch, batching, queue batch, consumer batchSize; treating this 10 as 10 parallel fetches from one Source; calling 21 unfinished Chapters “Processing”

**Download backlog**:
The Pending Chapters of a Manga still waiting for a Download wave slot, in Fill order. There is no stored watermark of “we are on chapter N.” Import of 130 Chapters puts all 130 in the Backlog; the wave then admits a few at a time. Completing, retrying, or Reclaiming a Processing Chapter admits the next Backlog Chapter.
_Avoid_: cursor, checkpoint, offset, watermark, remaining batch, trap; treating a Sync Job as resume-from-N

**Source courtesy**:
At most six Page download Jobs in flight for one Source across the whole Catalog — even when several Manga Import from that Source at once. The 5-minute admit round-robins that budget across Manga (Fill order within a title) so one backlog does not starve the others. Admits from the same Source are staggered with a delay so we do not burst listing calls on the same origin. A Source that is in **cooldown** (CACHE KV) is skipped at admit when other Sources can fill the wave; if the remaining work is only that Source, new `download-pages` Jobs are still admitted but `send({ delaySeconds })` waits out the cooldown (plus stagger). Already-queued Jobs for the hot Source retry-after instead of Slot-failover.
_Avoid_: a catalog-global cap (FlameComics and MangaDex do not share a budget); firing ten delayed Jobs that all start together; Source weight (that picks who fills which slot, not the in-flight cap); counting page-image CDN fetches against the listing window

**Source cooldown**:
Per-`sourceId` pause stored in `CACHE` (`rl:cooldown:<sourceId>`). Set when the listing window is full or when a page fetch returns HTTP 429. `admitDownloadWave` prefers other Sources until it expires; a one-Source wave still sends, delayed until cooldown ends. Cloudflare still redelivers the same `download-pages` Job after `retry-after`. Not a Download attempt; not Slot failover.
_Avoid_: treating cooldown as Source sync Error; Reclaim while retry-after is still owed (that clones a second Job); sending cooled-Source Jobs with delay 0 and hoping retry-after is enough

**Source weight**:
Not built. Share of Slot assignment a ranked Content Source is asked to take, derived from Link rank: one Source 100%; two 60/40; three 40/30/30 (first rank gets the largest share). Distinct from Source courtesy (the cap) and from Slot failover (oneshot after failure). Evening load on providers only works if each assigned Chapter already has a Slot candidate on that Source.
_Avoid_: charge, split, load balancing as the product noun; treating weight as extra courtesy budget

**Source sync status** (per linked Source on a Manga):
- **Idle** — no Sync Job in flight; ready for the next Sync Job
- **Syncing** — a Sync Job is in flight for this Source link (Page download Jobs may still run after this returns to Idle)
- **Error** — last Sync Job failed or download dispatch from that Job failed; needs attention or reclaim
_Avoid_: conflating with Chapter status, Job status, or “whole Sync still downloading”

**Job result**:
The recorded outcome of a finished Job (listed vs stored Pages, skip reason, Sync admits). Distinct from Job status: a Job can be **completed** because it skipped a filled Chapter slot, or **failed** with `0/0 pages listed`. Admins inspect this on the Jobs page.
_Avoid_: treating completed as “Pages were stored”; conflating with Chapter status

**Job status**:
- **processing** — claimed and running (or stuck until reclaim)
- **completed** — finished successfully
- **failed** — finished with an error
- **cancelled** — deliberately stopped by Admin or superseded (e.g. sync-range replaced a download); not a failure
_Avoid_: Syncing (that is Source sync status); treating cancelled as failed

**Scheduled Sync**:
Periodic Admin-side run that finds Idle, due Source links and enqueues Sync Jobs (and reclaim stuck work first). Cloudflare Cron Triggers on the dashboard Worker fire Nitro `scheduled()`; Nitro `scheduledTasks` alone does not register those triggers.
_Avoid_: cron route (it is a Nitro scheduled task, not an HTTP endpoint)

**Reclaim**:
Recovering stuck Processing Chapters (back to Pending) or stuck Syncing Source links so work can be retried. Processing with no live Job — or only completed / failed / cancelled Jobs — is a leaked slot and is reclaimed. Runs at the start of each Download wave admit and on Scheduled Sync. Do **not** reclaim a Chapter whose failed Job is waiting on rate-limit retry-after (Cloudflare still owes that redelivery). Transient download failures also return to Pending with backoff; Unavailable is terminal (source-gone, DMCA, superseded, or retries exhausted). A crashed Page download Job resumes here (then the next wave), not by launching a new Sync Job. A crashed Sync Job mid-insert leaves already-written slots in the Download backlog; the next Sync Job inserts only still-missing remote chapters.
_Avoid_: reset (too vague), garbage collect, cancel (Cancel is intentional stop; Reclaim recovers abandoned work), relaunch Sync (that is list reconcile, not download resume)
