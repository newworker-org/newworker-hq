set local hq.all_brains = 'on';
-- 0104 (engine, group 2, 25 Dec 2026): one more reason why a page stayed shut (docs/page-reader.md). "pause": the site asks
-- programs in its robots.txt for a longer pause between two pages than we wait.
-- (No row of a sealed table changes here. The first line is there because the file names some.)
alter table case_page drop constraint case_page_why;
alter table case_page add constraint case_page_why check (
  why in ('script', 'cut', 'needs_browser', 'not_a_page', 'no_words', 'address', 'closed', 'ask',
          'terms', 'robots', 'robots_unread', 'pause', 'network', 'time', 'stopped'));
alter table case_page drop constraint case_page_why_fits;
alter table case_page add constraint case_page_why_fits check (
  case opened when 'part' then coalesce(why in ('script', 'cut'), false)
              when 'empty' then coalesce(why in ('needs_browser', 'not_a_page', 'no_words'), false)
              when 'shut' then coalesce(why in ('address', 'closed', 'ask', 'terms', 'robots', 'robots_unread', 'pause'), false)
              when 'failed' then coalesce(why in ('network', 'time', 'stopped'), false)
              else why is null end);
