-- 0051 (contract yes of 10 Dec: list 1 line 1 and list 3 line 1; design page 1 part 4 step 1, ruling R1; task R3.1):
-- a Brain's identity, confirmed by a person at "Bu mu?" before any money is spent.
--
--   domain           the company's web host, in small letters, no "www.", no scheme: the Brain's identity. Two Brains
--                    never share one.
--   identity_state   none (made before 0051, or made with no site) or confirmed (a person pressed "Bu, bu").
--   identity_at      when it was confirmed; identity_by: who.
--   legal_name       the legal name as the site writes it ("Örnek Yapı Anonim Şirketi"), or empty when none was read.
--   legal_read_at    the address it was read on. legal_outside: the host of a page outside the site that writes the
--                    same name, or empty when no outside source confirms it.
--   unit             what the Brain is about when the site is a brand, a franchisor or a group: company (the company
--                    itself), network (its offices or dealers), group (the group around it). company when not asked.
--   since            "this company since": a page dated before it is not a source about this company. Empty: no date.
--
-- The identity is written once, with the Brain (POST brains, api.md). hq_app gets no update on these columns: a Brain
-- keeps the identity it was made with. A share link and the record service get none of them (column grants only).
-- `brain` is not a sealed table, so the file needs no "hq.all_brains" line, and no row changes.

alter table brain add column domain text
  constraint brain_domain_shape check (domain ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$'
                                       and domain !~ '^www\.' and length(domain) <= 253);
alter table brain add column identity_state text not null default 'none'
  constraint brain_identity_state check (identity_state in ('none', 'confirmed'));
alter table brain add column identity_at timestamptz;
alter table brain add column identity_by uuid references person (id);
alter table brain add column legal_name text constraint brain_legal_name_shape check (length(legal_name) between 1 and 300);
alter table brain add column legal_read_at text constraint brain_legal_read_at_shape check (legal_read_at ~ '^https?://' and length(legal_read_at) <= 600);
alter table brain add column legal_outside text constraint brain_legal_outside_shape check (length(legal_outside) between 1 and 253);
alter table brain add column unit text constraint brain_unit check (unit in ('company', 'network', 'group'));
alter table brain add column since date;

-- A confirmed identity is whole: a domain, a unit, when and by whom. One that is not confirmed holds none of it.
-- A legal name says where it was read; an outside source confirms only a legal name.
alter table brain add constraint brain_identity_whole check (
  case when identity_state = 'confirmed'
       then domain is not null and unit is not null and identity_at is not null and identity_by is not null
       else domain is null and unit is null and identity_at is null and identity_by is null
            and legal_name is null and since is null end);
alter table brain add constraint brain_legal_read_where check ((legal_name is null) = (legal_read_at is null));
alter table brain add constraint brain_legal_outside_needs_name check (legal_outside is null or legal_name is not null);
alter table brain add constraint brain_identity_company_only check (identity_state = 'none' or kind = 'company');

create unique index brain_domain_once on brain (domain) where domain is not null;
