set local hq.all_brains = 'on';
-- 0085 (contract line F7.5, item 17 of the card of 14 Dec 2026, esad's "Yes to the six", 2:09 PM): a person adds a tag
-- to a Brain's company card, or removes one, and the card's history (card_edit, 0082) keeps each such edit.
--
-- The tags stay where they are, in brain.card (0015), written by the access service under the card's row lock, the
-- same lock a research round's close takes (PUT card/tag, data/card-edits.ts). A tag a person adds is also named in
-- the card's tags_ours, and a tag a person removes in its tags_gone (case folded), so a close never drops the one and
-- never brings the other back (work/close-rules.ts mergeFound). Those two keys live in the card's JSON: no column.
--
-- card_edit  its part (group_key) may now also be 'tags'. The row's label is the tag; before and after are
--            { label, state } (state 'ours' for a person's tag, 'found' for research's), or null (added, removed).
--
-- Only the check changes: the seal, the wall and the grants of 0082 stay as they are. No row of a sealed table changes;
-- the first line is there because the file names one.

alter table card_edit drop constraint card_edit_group;
alter table card_edit add constraint card_edit_group
  check (group_key in ('who', 'shape', 'what', 'run', 'voice', 'for_us', 'tags'));
