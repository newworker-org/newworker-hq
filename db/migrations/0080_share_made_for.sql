-- 0080 (contract line F5.5, esad's yes of 13 Dec 2026, 9:27 PM): who a share link was made for.
--
-- share_link.made_for  Paylaşım's "Kimin için": a short free text the founder types when making a link (a
--                      prospect's name, so Brain data). Null for links made before this file; makeLink sets it from
--                      then on when the screen sends one. Stored trimmed, 1 to 80 characters, no control character:
--                      the form of upload_name (0022, 0024) with the trim of package_lift_reason (0038).
--
-- Rights: the access service inserts and reads it through its table-wide insert and select on share_link (0002); it
-- gets no update right on the column (its update right is by columns, 0017), so a link's "for whom" is set once. Upkeep
-- reads it through its table-wide select (0041). The guest account has no right on share_link at all and reads a link
-- only through the security-definer functions share_link_id, share_brain, share_brain_kind, share_sections,
-- share_unlock, share_room_report, share_claims and share_expires_at: none of them returns this column.
-- share_link is not a sealed table (row rules since 0052, not forced on the owner) and no row changes, so the file
-- needs no "hq.all_brains" line.

alter table share_link add column made_for text
  constraint share_link_made_for check (
    made_for = btrim(made_for) and char_length(made_for) between 1 and 80 and made_for !~ '[\x01-\x1f\x7f]');
