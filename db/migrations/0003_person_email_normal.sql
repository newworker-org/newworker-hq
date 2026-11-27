-- 0003: one person per e-mail address, kept in one written form.
--
-- The access service looks people up by the address in small letters, with no spaces.
-- Before this, "Ornek@example.com" and "ornek@example.com" could be two rows, and an address kept
-- with capitals or a trailing space could block adding the same person again.
--
-- This migration:
--   1. stops, and names them, when two rows are the same address once written in its one form:
--      A to Z in small letters, and no space, tab or line break anywhere. A person decides which to keep.
--   2. writes every address in that form. "person" is not a sealed table.
--   3. lets the database refuse any other form from now on. Then the existing unique rule on
--      "email" also means one person per address, whatever the capitals.
-- The rule names A to Z and six spacing signs one by one, so it does not depend on the server's
-- language settings, and packages/contracts can say exactly the same in TypeScript.
-- Letters beyond A to Z are kept as they are.

do $$
declare
  twins text;
begin
  select string_agg(quote_literal(email), ', ' order by email) into twins
    from public.person
   where translate(email, E'ABCDEFGHIJKLMNOPQRSTUVWXYZ \t\n\r\f\x0B', 'abcdefghijklmnopqrstuvwxyz') in
         (select translate(email, E'ABCDEFGHIJKLMNOPQRSTUVWXYZ \t\n\r\f\x0B', 'abcdefghijklmnopqrstuvwxyz') from public.person group by 1 having count(*) > 1);
  if twins is not null then
    raise exception 'two people share one e-mail address written in different ways: %. Merge them first.', twins;
  end if;
end $$;

update public.person set email = translate(email, E'ABCDEFGHIJKLMNOPQRSTUVWXYZ \t\n\r\f\x0B', 'abcdefghijklmnopqrstuvwxyz') where email <> translate(email, E'ABCDEFGHIJKLMNOPQRSTUVWXYZ \t\n\r\f\x0B', 'abcdefghijklmnopqrstuvwxyz');

alter table public.person add constraint person_email_normal
  check (email <> '' and email !~ '[ABCDEFGHIJKLMNOPQRSTUVWXYZ \t\n\r\f\v]');
