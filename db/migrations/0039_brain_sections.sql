set local hq.all_brains = 'on';
-- 0039 (contract yes of 10 Dec, line 15; sitting 3, "Brain settings", Alanlar): each Brain its own section names,
-- colours and definitions.
--
-- The letters stay as they are: they are stored in facts, things, questions and share links, so a letter never
-- changes, and a section is never added or taken away. What a Brain may change is the name, the colour and the
-- definition of each of its kind's sections. A Brain keeps only what differs, in brain_section. An empty field (null)
-- means "as the kind says": the row of `section` (and its `definition`, written in Kurallar). Going back to the
-- kind's default is deleting the row.
--
-- Colours are token names, never hex: data-1 to data-6 for a Brain's own choice. The kind's defaults are token names
-- too, and a section that is ours only (H, F) may keep a grey (grey-4, grey-5). The screen turns a name into its
-- colour with the --nw-* tokens.
--
-- brain.sections_version counts changes to what the Reader reads: a definition. A new name or colour moves nothing
-- and does not raise it. An exam run stamps the number it ran on (exam_run.sections_version).
--
-- The access service reads, adds, changes and deletes the rows of the Brain it names. The erase right reads and
-- deletes. A share link reads the name, colour and definition of its own Brain's sections that it may show, never
-- of a section that is ours only. The record service has no right on it.
-- Rows of section change here (colours to token names); no row of a sealed table changes, but the first line is
-- there because the file names sealed tables.

-- 1. The kind's colours as token names. Each old hex value goes to the token it was taken from, or the nearest one.
update section set color = case upper(color)
    when '#5BA4F5' then 'data-1' when '#6BA6F2' then 'data-1' when '#46DCFA' then 'data-1'
    when '#F2A54A' then 'data-2' when '#E8A562' then 'data-2'
    when '#B98CF2' then 'data-3' when '#C097E6' then 'data-3'
    when '#FFFFFF' then 'data-4'
    when '#4CC38A' then 'data-5' when '#58C795' then 'data-5'
    when '#F07178' then 'data-6' when '#E57C84' then 'data-6'
    when '#73736E' then 'grey-4'
    when '#9C9C96' then 'grey-5'
    else case when us_only then 'grey-4' else 'data-1' end
  end
 where color !~ '^(data-[1-6]|grey-[45])$';
alter table section add constraint section_color
  check (color in ('data-1', 'data-2', 'data-3', 'data-4', 'data-5', 'data-6', 'grey-4', 'grey-5'));
alter table section add constraint section_grey_only_ours check (us_only or color not in ('grey-4', 'grey-5'));
-- The kind's default definition: what belongs in the section, for the Reader. Empty until Kurallar writes one.
alter table section add column definition text constraint section_definition check (char_length(definition) between 1 and 2000);

-- 2. How many times a Brain's definitions changed, and which count an exam run ran on.
alter table brain add column sections_version int not null default 1 constraint brain_sections_version check (sections_version >= 1);
grant update (sections_version) on brain to hq_app;
alter table exam_run add column sections_version int;

-- 3. A Brain's own name, colour and definition of a section of its kind.
create table brain_section (
  brain_id    uuid not null references brain (id),
  code        text not null,
  name        text constraint brain_section_name check (char_length(name) between 1 and 60),
  color       text check (color in ('data-1', 'data-2', 'data-3', 'data-4', 'data-5', 'data-6')),
  definition  text constraint brain_section_definition check (char_length(definition) between 1 and 2000),
  updated_by  uuid references person (id),
  updated_at  timestamptz not null default now(),
  primary key (brain_id, code)
);

-- The code must be a section of the Brain's kind. section_floor (0002) raises HQ001 when it is not.
create function brain_section_known() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  perform public.section_floor(new.brain_id, new.code);
  return new;
end $$;
revoke execute on function brain_section_known() from public;
create trigger brain_section_known before insert or update of brain_id, code on brain_section
  for each row execute function brain_section_known();

-- The seal, as for every Brain table since 0006.
alter table brain_section enable row level security;
alter table brain_section force row level security;
create policy brain_section_app on brain_section for all to hq_app
  using (brain_id = (select public.current_brain())) with check (brain_id = (select public.current_brain()));
create policy brain_section_maint on brain_section for select to hq_maint using (true);
create policy brain_section_maint_erase on brain_section for delete to hq_maint using (true);
-- A share link: its own Brain, the sections it may show, never one that is ours only. The section rule of 0002
-- already shows a share link only its link's sections of its Brain's kind.
create policy brain_section_share on brain_section for select to hq_share
  using (brain_id = (select public.share_brain()) and code = any ((select public.share_sections())::text[])
         and exists (select from public.section s
                      where s.brain_kind = (select public.share_brain_kind()) and s.code = brain_section.code and not s.us_only));
do $$
begin
  execute format('create policy brain_section_owner on public.brain_section for all to %I using ((select public.all_brains())) with check ((select public.all_brains()))', current_user);
end $$;
grant select, insert, update, delete on brain_section to hq_app;
grant select, delete on brain_section to hq_maint;
grant select (brain_id, code, name, color, definition) on brain_section to hq_share;
