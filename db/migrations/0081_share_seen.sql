set local hq.all_brains = 'on';
-- 0081 (contract line F5.6, esad's yes of 13 Dec 2026, 9:27 PM): which part of a share link's page a visitor opened.
--
-- share_open.part  Paylaşım's "Kim ne gördü": the part of the prospect's page that stood in view ('map', 'report',
--                  'card', 'questions'), with `seconds` the time it stood there. Null: the row is a page open, as every
--                  row written before this file is. The page open stays one row with no part; the screen counts only
--                  those as opens ("2 kez açıldı").
--
-- Rights: the guest account writes the column for its own link only. Its insert rule share_open_share (0002) already
-- holds a row to the link of the request (share_link_id()); the check below holds the part to the list. Whether the
-- link shows that part (a report, a card) is the access service's test, before it writes. The guest still reads
-- nothing of share_open. The access service reads it through its table-wide select (0002); upkeep through its own
-- (0041).
--
-- share_open has no brain_id and is not sealed (its row rules are not forced on the owner), and no row changes. The
-- first line is there because the runner asks it of every file that names a sealed table, as these comments do.

alter table share_open add column part text
  constraint share_open_part check (part is null or part in ('map', 'report', 'card', 'questions'));

grant insert (part) on share_open to hq_share;

-- A link's page opens (its count and its newest) read only rows with no part from now on. share_open_link (0079)
-- holds every row of a link, parts too: a page that sends a part each time one stands in view would fill it with rows
-- the count must then fetch and skip. This index holds the page opens alone, so the count and the newest open stay
-- index-only reads. share_open_link stays for the Brain's last openings of every kind ("Kim ne gördü").
create index share_open_page on share_open (link_id, at) where part is null;
