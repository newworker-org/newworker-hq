begin; set local hq.all_brains = 'on';
create temp table tp as select p.id, p.record_id, p.context, p.start_char, p.page,
  (select count(*) from regexp_split_to_table(p.body, E'\n') l where l like '% | %') as nrows
  from passage p;
delete from tp where nrows < 2;
select 'records', count(*) from record;
select 'mime', coalesce(r.mime,'?'), count(*) from record r group by 2 order by 3 desc limit 12;
select 'table_passages', count(*) from tp;
select 'records_with_table', count(distinct record_id) from tp;
select 'records_with_table_and_seen', count(distinct t.record_id) from tp t join record_seen s on s.record_id=t.record_id;
select 'records_with_table_by_mime', coalesce(r.mime,'?'), count(distinct t.record_id) from tp t join record r on r.id=t.record_id group by 2 order by 3 desc;
select 'split_tables(records with >1 piece of same context)', count(*) from (select record_id, context from tp group by 1,2 having count(*)>1) x;
select 'pieces_in_split', coalesce(sum(c),0) from (select count(*) c from tp group by record_id, context having count(*)>1) x;
select 'rows_per_table_bucket', case when s<=20 then '1-20' when s<=100 then '21-100' when s<=1000 then '101-1000' else '>1000' end b, count(*) from (select sum(nrows) s from tp group by record_id, context) x group by 2 order by 2;
select 'meta_cut', count(*) from record where meta ? 'cut';
rollback;
