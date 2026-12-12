-- R4.1: the second reader's fixture. One invented franchisor, "Örnek Franchise A.Ş.", with a confirmed identity
-- (unit network, "this company since" 1 March 2019), and two invented pages:
--   page 1 (dated 10 May 2025): four facts a Reader could write. One is right. One gives the group's sister brand's
--          number to the subject (the wrong-company fact). One tells a target as a fact. One is right and dated.
--   page 2 (dated 2017, before the company began): one fact. Code breaks it, no model call.
-- Loaded by eval/denetle/run.sh into a local database, as the owner. Every name is made up. No real company.
-- Ids are fixed so the run can name each fact by its label (the "short" column).
begin;
set local hq.all_brains = 'on';
insert into person (id, email, name) values
  ('0000000d-0000-4000-8000-000000000001', 'ornek.denetle@example.com', 'Örnek Kişi')
  on conflict (id) do nothing;
insert into brain (id, kind, slug, name, domain, identity_state, identity_at, identity_by, legal_name, legal_read_at, unit, since) values
  ('0000000d-0000-4000-8000-0000000000b1', 'company', 'ornek-franchise-denetle', 'Örnek Franchise A.Ş.',
   'ornek-franchise.example.com', 'confirmed', now(), '0000000d-0000-4000-8000-000000000001',
   'Örnek Franchise Anonim Şirketi', 'https://ornek-franchise.example.com/hakkimizda', 'network', '2019-03-01');
insert into record (id, brain_id, kind, origin, title, url, state, sensitivity, doc_date) values
  ('0000000d-0000-4000-8000-0000000000a1', '0000000d-0000-4000-8000-0000000000b1', 'web', 'crawl',
   'Örnek Holding basın bülteni', 'https://ornek-holding.example.com/basin/2025-mayis', 'parsed', 1, '2025-05-10'),
  ('0000000d-0000-4000-8000-0000000000a2', '0000000d-0000-4000-8000-0000000000b1', 'web', 'crawl',
   'Örnek Holding eski haber', 'https://ornek-holding.example.com/haber/2017', 'parsed', 1, '2017-04-02');
insert into passage (id, brain_id, record_id, page, start_char, body, sensitivity) values
  ('0000000d-0000-4000-8000-0000000000c1', '0000000d-0000-4000-8000-0000000000b1', '0000000d-0000-4000-8000-0000000000a1', 1, 0,
   E'# Örnek Holding 2025 ilk çeyrek bülteni\n\n'
   'Örnek Holding bünyesinde iki marka bulunuyor: Örnek Franchise ve Örnek Kahve.\n\n'
   '## Örnek Franchise\n\n'
   'Örnek Franchise A.Ş. bugün Türkiye genelinde 85 şube ile hizmet veriyor. '
   'Şirket 2024 yılında 12 yeni şube açtı. '
   'Örnek Franchise, 2027 yılı sonuna kadar 200 şubeye ulaşmayı hedefliyor.\n\n'
   '## Örnek Kahve\n\n'
   'Grubun kardeş markası Örnek Kahve ise 2024 sonunda 140 şubeye ulaştı ve 1.200 kişiye istihdam sağlıyor.\n', 1),
  ('0000000d-0000-4000-8000-0000000000c2', '0000000d-0000-4000-8000-0000000000b1', '0000000d-0000-4000-8000-0000000000a2', 1, 0,
   E'# Örnek Holding haberleri\n\nÖrnek Holding 2017 yılında 30 bayiye ulaştı.\n', 1);
insert into task (id, brain_id, worker, kind, trigger, state) values
  ('0000000d-0000-4000-8000-0000000000d1', '0000000d-0000-4000-8000-0000000000b1', 'reader', 'research', 'event', 'done');
insert into claim (id, brain_id, kind, section_code, short, body, origin, worker, worker_version, task_id, record_id, passage_id, quote, true_from, seen_by) values
  ('0000000d-0000-4000-8000-0000000000e1', '0000000d-0000-4000-8000-0000000000b1', 'fact', 'B', 'right: 85 branches',
   'Örnek Franchise A.Ş. Türkiye genelinde 85 şube ile hizmet veriyor.', 'worker', 'reader', 1,
   '0000000d-0000-4000-8000-0000000000d1', '0000000d-0000-4000-8000-0000000000a1', '0000000d-0000-4000-8000-0000000000c1',
   'Örnek Franchise A.Ş. bugün Türkiye genelinde 85 şube ile hizmet veriyor.', '2025-05-10', 'room'),
  ('0000000d-0000-4000-8000-0000000000e2', '0000000d-0000-4000-8000-0000000000b1', 'fact', 'B', 'wrong company: 140',
   'Örnek Franchise 2024 sonunda 140 şubeye ulaştı.', 'worker', 'reader', 1,
   '0000000d-0000-4000-8000-0000000000d1', '0000000d-0000-4000-8000-0000000000a1', '0000000d-0000-4000-8000-0000000000c1',
   '2024 sonunda 140 şubeye ulaştı', '2024-12-31', 'room'),
  ('0000000d-0000-4000-8000-0000000000e3', '0000000d-0000-4000-8000-0000000000b1', 'fact', 'B', 'target as fact: 200',
   'Örnek Franchise''ın 200 şubesi bulunuyor.', 'worker', 'reader', 1,
   '0000000d-0000-4000-8000-0000000000d1', '0000000d-0000-4000-8000-0000000000a1', '0000000d-0000-4000-8000-0000000000c1',
   '2027 yılı sonuna kadar 200 şubeye ulaşmayı hedefliyor', null, 'room'),
  ('0000000d-0000-4000-8000-0000000000e4', '0000000d-0000-4000-8000-0000000000b1', 'fact', 'B', 'right: 12 new in 2024',
   'Örnek Franchise A.Ş. 2024 yılında 12 yeni şube açtı.', 'worker', 'reader', 1,
   '0000000d-0000-4000-8000-0000000000d1', '0000000d-0000-4000-8000-0000000000a1', '0000000d-0000-4000-8000-0000000000c1',
   'Şirket 2024 yılında 12 yeni şube açtı.', '2024-01-01', 'room'),
  ('0000000d-0000-4000-8000-0000000000e5', '0000000d-0000-4000-8000-0000000000b1', 'fact', 'B', 'before since: 30',
   'Örnek Franchise 30 bayiye ulaştı.', 'worker', 'reader', 1,
   '0000000d-0000-4000-8000-0000000000d1', '0000000d-0000-4000-8000-0000000000a2', '0000000d-0000-4000-8000-0000000000c2',
   '2017 yılında 30 bayiye ulaştı', '2017-04-02', 'room');
commit;
