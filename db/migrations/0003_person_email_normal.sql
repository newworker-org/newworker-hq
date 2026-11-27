-- 0003: one person per e-mail address, kept in one written form.
--
-- The access service looks people up by the address in small letters, with no spaces around it.
-- Before this, "Ornek@example.com" and "ornek@example.com" could be two rows, and an address kept
-- with capitals or a trailing space could block adding the same person again.
--
-- This migration:
--   1. stops, and names them, when two rows are the same address once written in small letters
--      without spaces around it. A person decides which to keep.
--   2. writes every address in that form. "person" is not a sealed table.
--   3. lets the database refuse any other form from now on. Then the existing unique rule on
--      "email" also means one person per address, whatever the capitals.

do $$
declare
  twins text;
begin
  select string_agg(quote_literal(email), ', ' order by email) into twins
    from public.person
   where lower(btrim(email)) in (select lower(btrim(email)) from public.person group by 1 having count(*) > 1);
  if twins is not null then
    raise exception 'two people share one e-mail address written in different ways: %. Merge them first.', twins;
  end if;
end $$;

update public.person set email = lower(btrim(email)) where email <> lower(btrim(email));

alter table public.person add constraint person_email_normal check (email = lower(btrim(email)) and email <> '');
