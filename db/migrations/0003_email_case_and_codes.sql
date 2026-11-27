-- 0003: one person per e-mail address, whatever the capitals.
--
-- The access service compares addresses in small letters. Before this, "Ornek@example.com" and
-- "ornek@example.com" could be two rows, and a sign-in would match whichever came first.
-- If two rows already differ only in capitals, this migration stops and names them, so a person decides.
-- It changes no rows.

do $$
declare
  twins text;
begin
  select string_agg(email, ', ' order by email) into twins
    from public.person
   where lower(email) in (select lower(email) from public.person group by 1 having count(*) > 1);
  if twins is not null then
    raise exception 'two people share an e-mail address that differs only in capitals: %. Merge them first.', twins;
  end if;
end $$;

create unique index person_email_lower on public.person (lower(email));
