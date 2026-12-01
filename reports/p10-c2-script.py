import yaml,csv,re,collections,sys
import subprocess,json
H='/mnt/project-files/newworker-hq/product/proof/hidden-work/'
qs=[x for x in yaml.safe_load(open(H+'questions.yaml'))['questions'] if x['kind'] in('number','list')]
sent=collections.defaultdict(set)
for r in csv.DictReader(open(H+'marks/x17/x17-quote-kinds.tsv'),delimiter='\t'):
    sent[r['question_id']].add(r['record_id'])
def fold(t): return re.sub(r'\s+',' ',t.replace('İ','i').replace('I','ı').lower()).strip()
def norm(t): return re.sub(r'[\s\.\,]','',fold(t))
def fetch(fname):
    stem=re.sub(r'\.[A-Za-z0-9]+$','',fname.split('/')[-1])
    sql="begin; set local hq.all_brains='on'; select jsonb_agg(t) from (select p.id::text id,p.record_id::text rid,p.body,r.mime,r.title from passage p join record r on r.id=p.record_id where (r.meta->>'file_name' = :'p') and not exists (select 1 from jsonb_each_text(coalesce(r.meta,'{}')) where false)) t; rollback;"
    o=subprocess.run(['psql','postgres://hq:hq@localhost:54329/hq_5000_line','-At','-v','p='+fname.split('/')[-1]],input=sql,capture_output=True,text=True).stdout
    for l in o.splitlines():
        if l.startswith('[') : return [(d['id'],d['rid'],d['body'],d['mime'],d['title']) for d in json.loads(l)]
    return []
out=collections.Counter(); per=collections.defaultdict(collections.Counter)
for q in qs:
    k=q['kind']; src=q['source']; quote=fold(src.get('quote',''))
    key=[[str(b) for b in (a if isinstance(a,list) else [a])] for a in q['answer_key']]
    # source passages: passages whose folded body holds the first 50 chars of the quote
    rows=fetch(src.get('file',''))
    words=set(quote.split())
    def score(r): 
        w=set(fold(r[2]).split()); return len(words&w)/max(1,len(words))
    best=sorted(rows,key=score,reverse=True)[:1]
    pick=[r for r in best if score(r)>=0.6]
    if not pick: per[k]['source_not_found']+=1; continue
    body=' '.join(fold(r[2]) for r in pick)
    wholefile=' '.join(fold(r[2]) for r in rows if r[1]==pick[0][1])
    istab=any(sum(1 for l in r[2].split('\n') if ' | ' in l)>=2 for r in pick)
    ispdf=any(r[3]=='application/pdf' for r in pick)
    stated=all(any(norm(b) in norm(body) for b in a) for a in key) if key else False
    per[k]['stated_in_whole_file']+=all(any(norm(b) in norm(wholefile) for b in a) for a in key)
    per[k]['stated_any_item']+=any(any(norm(b) in norm(body) for b in a) for a in key)
    per[k]['key_has_digit']+=any(re.search(r'\d',b) for a in key for b in a)
    sentrec=any(r[1] in sent[q['id']] for r in pick)
    per[k]['n']+=1
    per[k]['table_passage' if istab else 'not_table']+=1
    per[k]['pdf']+=ispdf
    per[k]['stated' if stated else 'computed']+=1
    per[k]['right_record_sent']+=sentrec
    if not stated: per[k]['computed_over_table_nonpdf']+= (istab and not ispdf)
    if not stated: per[k]['computed_not_table']+= (not istab)
    per[k]['key_items_%s'%('1' if len(key)==1 else '2-5' if len(key)<=5 else '6+')]+=1
for k,c in per.items(): print(k,dict(c))
