# Skald Scan

Self-hosted manga catalog and reader: ingest titles from remote Sources, store chapters locally, and let guests browse and read them.

## Language

### Catalog identity

**Manga**:
A single catalog title we host — one identity in our catalog of works, regardless of how many Sources supply it.
_Avoid_: series, title, entry, work (except casual UI copy)

**Franchise**:
A named narrative umbrella that groups multiple distinct Manga (main title, sequels, spin-offs) — e.g. the Naruto franchise contains Naruto, Boruto (sequel), and Naruto Gaiden (spin-off). A Manga belongs to at most one Franchise. Not yet modeled in the schema; must not be confused with Source linkage or Merge. Intended to be guest-visible on the reader (e.g. “More in this Franchise”), similar to author recommendations.
_Avoid_: series (overloaded: ingest code often means “same Manga across Sources”), saga, universe

**Manga relation**:
A typed link between two Manga (sequel, prequel, spin-off, side story, same franchise, etc.). Distinct from Source linkage. Upstream, MangaDex and AniList expose these; most scrapers do not. Skald does not ingest or store them yet.
_Avoid_: relationship (MangaDex API jargon for any link including author/cover), related titles (too vague)

**Source**:
A remote origin we can obtain Manga metadata and chapters from (API, scraping, or other). One Manga may have many linked Sources.
_Avoid_: provider, scraper, site, CDN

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
First-time creation of a Manga (and its primary Source link) from a remote Source.
_Avoid_: add, fetch, scrape (as the operation name)

**Sync**:
End-to-end refresh of an already-linked Source: reconcile Chapter slots from remote, then download Pages until those Chapters are Available (or the work fails / is cancelled). One Sync is usually a Sync Job followed by zero or more Page download Jobs (and sometimes ZIP extract).
_Avoid_: import, update (too vague), crawl, Sync Job (that is only the list-reconcile step)

**Sync Job**:
The Job that reconciles the remote chapter list for a linked Source (`sync-chapters`) and enqueues Page download Jobs. Part of a Sync, not the whole Sync.
_Avoid_: Sync (the full pipeline), download

**Sync config**:
Admin settings that govern Sync for a Manga / Source link (languages, cadence, and related knobs). Distinct from Source sync status (runtime) and from Job status.
_Avoid_: sync settings (vague), mangaDexSync (legacy implementation name)

**Fallback**:
Discovering and linking additional Sources for an existing Manga (auto-link or admin review).
_Avoid_: search (alone), resolve (alone), match

**Merge**:
Collapsing a duplicate Manga row into another Manga (`mergedIntoId`). Different from Franchise (sequels and spin-offs stay separate Manga).
_Avoid_: combine, dedupe (as the product noun)

### Chapters and pages

**Chapter slot**:
The reader-facing unit of a Manga identified by `(chapterNumber, language)` — e.g. “Chapter 12 in EN.” At most one Available Chapter should fill a slot for guests.
_Avoid_: chapter alone when you mean the logical identity across Sources

**Chapter**:
One sourced installment that fills a Chapter slot: belongs to one Manga, carries Source provenance, and holds Pages. A Sync or sync-range from another Source may replace provenance on the same Chapter (e.g. MangaDex Ch.12 incomplete → Comick) without creating a second slot.
_Avoid_: episode, issue

**Page**:
One ordered image belonging to a Chapter (the file we store and serve).
_Avoid_: using “page” for the reader’s current index — that is Reading position

**Reading position**:
Where a user left off in a Chapter (last page index / scroll), synced for signed-in users and local for guests.
_Avoid_: Page (the image entity), bookmark

**Chapter status** (pipeline):
- **Available** — Pages are ready to read
- **Processing** — download or extract in flight
- **Unavailable** — failed, pruned, superseded, or gone remotely
_Avoid_: conflating these with Published

**Published** (Chapter flag):
Admin visibility for a Chapter; orthogonal to Chapter status (an Available Chapter can be unpublished).
_Avoid_: Available (pipeline), live

### Pipeline and jobs

**Job**:
One unit of queued background work identified by a `jobId`, claimed for idempotency, then finished as completed, failed, or cancelled. Types include Import (`import-manga`), Sync Job (`sync-chapters`), Page download (`download-pages`), ZIP extract (`extract-zip`), and Fallback (`resolve-fallback`), plus maintenance jobs (taxonomy / scores / seeds).
_Avoid_: task (except Nitro scheduled tasks), message (transport only), worker (runtime), Sync (the pipeline — a Sync spans Jobs)

**Queue**:
Transport that carries Jobs to workers. Ops name two Queues (plus DLQs): the **Sync queue** (Import, Sync Job, Fallback, ZIP extract, maintenance) and the **Download queue** (Page download). Guests never see Queues.
_Avoid_: bus, topic; treating Sync queue vs Download queue as separate product concepts

**Source sync status** (per linked Source on a Manga):
- **Idle** — no Sync Job in flight; ready for the next Sync Job
- **Syncing** — a Sync Job is in flight for this Source link (Page download Jobs may still run after this returns to Idle)
- **Error** — last Sync Job failed or download dispatch from that Job failed; needs attention or reclaim
_Avoid_: conflating with Chapter status, Job status, or “whole Sync still downloading”

**Job status**:
- **processing** — claimed and running (or stuck until reclaim)
- **completed** — finished successfully
- **failed** — finished with an error
- **cancelled** — deliberately stopped by Admin or superseded (e.g. sync-range replaced a download); not a failure
_Avoid_: Syncing (that is Source sync status); treating cancelled as failed

**Scheduled Sync**:
Periodic Admin-side run that finds Idle, due Source links and enqueues Sync Jobs (and reclaim stuck work first).
_Avoid_: cron route (it is a Nitro scheduled task, not an HTTP endpoint)

**Reclaim**:
Recovering stuck Processing Chapters or stuck Syncing Source links so work can be retried.
_Avoid_: reset (too vague), garbage collect, cancel (Cancel is intentional stop; Reclaim recovers abandoned work)
