-- Migration 0011: Add unique index on pages(chapter_id, page_number) to prevent duplicate pages on retry

CREATE UNIQUE INDEX `pages_chapter_id_page_number_uniq` ON `pages` (`chapter_id`, `page_number`);
