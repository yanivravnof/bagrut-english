// Tests for index.html, run in a simulated browser (jsdom): npm install && npm test
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('fs'),path=require('path');
const {JSDOM,VirtualConsole}=require('jsdom');
const HTML=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const dayNo=(t=Date.now())=>Math.floor((t-new Date(t).getTimezoneOffset()*6e4)/864e5);

async function open({storage={},hash='',fetch=null,before=null}={}){
  const errors=[],downloads=[];const vc=new VirtualConsole();vc.on('jsdomError',e=>errors.push(e.message));
  const dom=new JSDOM(HTML,{url:'https://example.test/bagrut-english/'+hash,runScripts:'dangerously',pretendToBeVisual:true,virtualConsole:vc,
    beforeParse(w){
      w.SpeechSynthesisUtterance=function(){};w.speechSynthesis={cancel(){},speak(){}};
      Object.assign(w,{Response,CompressionStream,DecompressionStream,TextEncoder,TextDecoder});
      w.URL.createObjectURL=b=>{downloads.push(b);return 'blob:x'};w.URL.revokeObjectURL=()=>{};
      w.HTMLAnchorElement.prototype.click=function(){};
      if(!w.Blob.prototype.text)w.Blob.prototype.text=function(){return new Promise(r=>{const fr=new w.FileReader();fr.onload=()=>r(fr.result);fr.readAsText(this)})};
      w.HTMLElement.prototype.scrollIntoView=function(){};w.HTMLMediaElement.prototype.play=()=>Promise.resolve();w.HTMLMediaElement.prototype.pause=()=>{};
      for(const [k,v] of Object.entries(storage))w.localStorage.setItem(k,JSON.stringify(v));
      if(fetch)w.fetch=fetch;
      if(before)before(w);
    }});
  const w=dom.window;await wait(100);
  const $=s=>w.document.querySelector(s);
  const submit=f=>f.dispatchEvent(new w.Event('submit',{cancelable:true}));
  const words=()=>JSON.parse(w.localStorage.getItem('vq-words')||'[]');
  return {w,$,submit,words,errors,downloads,
    pick(k,v){w.document.querySelector(`[data-k="${k}"][data-v="${v}"]`).click()},
    async answer(map){const out={};for(let i=0;i<100&&$('#ans');i++){const q=$('.word mark').textContent;$('#ans').value=map[q]??'xxx';submit($('#tf'));out[q]=$('#fb').className.includes('good');$('#next').click()}return out}};
}
const sample=async(o)=>{const a=await open(o);a.$('#sample').click();a.pick('mode','type');a.pick('len','0');return a};

test('the page loads with no errors and starts empty',async()=>{
  const a=await open();assert.deepEqual(a.errors,[]);assert.equal(a.words().length,0);assert.ok(a.$('#sample'));
});

test('typed answers: notes in brackets, several meanings, both Hebrew spellings, articles',async()=>{
  const a=await sample();a.pick('dir','en2he');a.$('#start').click();
  const r=await a.answer({'to borrow':'לשאול','quickly':'במהירות','library':'ספריה','weather':'מזג אויר','apple':'תפוח','beautiful':'יפה','enough':'מספיק','to forget':'לשכוח'});
  assert.ok(Object.values(r).every(Boolean),JSON.stringify(r));
  a.$('#newq').click();a.pick('dir','he2en');a.$('#start').click();
  const r2=await a.answer({'לשאול (חפץ), ללוות':'borrow','תפוח':'an apple','מזג אוויר':'the weather','מספיק':'enuf'});
  assert.equal(r2['לשאול (חפץ), ללוות'],true);assert.equal(r2['תפוח'],true);assert.equal(r2['מזג אוויר'],true);assert.equal(r2['מספיק'],false);
  a.$('#newq').click();a.pick('dir','en2he');a.$('#start').click();
  const r3=await a.answer({'to borrow':'חפץ'});assert.equal(r3['to borrow'],false,'the note alone is not the answer');
  assert.deepEqual(a.errors,[]);
});

test('spaced review: a right answer comes back tomorrow, a wrong one too, and early practice does not move a word up',async()=>{
  const a=await sample();a.pick('dir','en2he');a.$('#start').click();
  await a.answer({'apple':'תפוח'});
  const t=dayNo(),ws=a.words();
  const apple=ws.find(x=>x.en==='apple'),miss=ws.find(x=>x.en==='enough');
  assert.equal(apple.b,1);assert.equal(apple.d,t+1);assert.equal(miss.b,0);assert.equal(miss.d,t+1);
  a.$('#again').click();await a.answer({'enough':'מספיק'});
  assert.equal(a.words().find(x=>x.en==='enough').b,0,'practising the same day keeps it for tomorrow');
});

test('words that are due show up as today\'s review, and knowing them moves them to a later day',async()=>{
  const t=dayNo();
  const words=[['cat','חתול',2,t-1],['dog','כלב',0,t],['bird','ציפור',3,t+5],['fish','דג',null,null]].map(([en,he,b,d],i)=>({id:'w'+i,en,he,ch:'Unit 1',c:0,w:0,t:i,...(b==null?{}:{b,d})}));
  const a=await open({storage:{'vq-words':words,'vq-settings':{dir:'en2he',mode:'type',len:0,chs:[]},'vq-days':[t-2,t-1]}});
  assert.match(a.$('.today').textContent,/2 מילים/);
  assert.match(a.$('.streak').textContent,/2 ימים ברצף/);
  a.$('#dueGo').click();
  const r=await a.answer({'cat':'חתול','dog':'כלב'});assert.deepEqual(Object.keys(r).sort(),['cat','dog']);
  const ws=a.words();assert.equal(ws.find(x=>x.en==='cat').b,3);assert.equal(ws.find(x=>x.en==='cat').d,t+7);assert.equal(ws.find(x=>x.en==='dog').b,1);
  a.$('#newq').click();assert.match(a.$('.today').textContent,/סיימת/);assert.match(a.$('.streak').textContent,/3 ימים/);
});

test('flashcards: "today\'s review" order shows only due words, and rating schedules them',async()=>{
  const t=dayNo();const words=[['cat','חתול',1,t],['dog','כלב',2,t+3]].map(([en,he,b,d],i)=>({id:'w'+i,en,he,ch:'',c:0,w:0,t:i,b,d}));
  const a=await open({storage:{'vq-words':words}});a.$('#tLearn').click();a.pick('lorder','due');a.$('#lstart').click();
  assert.equal(a.$('.fc .word mark').textContent,'cat');a.$('#lflip').click();a.$('#lno').click();
  const cat=a.words().find(x=>x.en==='cat');assert.equal(cat.b,0);assert.equal(cat.d,t+1);
});

test('sharing a chapter by link: the other side gets exactly those words',async()=>{
  const a=await sample();a.$('#tWords').click();
  const g=[...a.w.document.querySelectorAll('.grp')].find(x=>x.textContent.includes('Unit 2'));
  g.querySelector('[data-share]').click();await wait(50);
  const url=a.$('.shareF input').value;assert.match(url,/#w=z[A-Za-z0-9_-]+$/);
  const b=await open({hash:url.slice(url.indexOf('#'))});await wait(50);
  assert.equal(b.$('#shareIn').style.display,'block');assert.match(b.$('#shareIn').textContent,/4 מילים/);
  b.$('#shAdd').click();
  const ws=b.words();assert.equal(ws.length,4);assert.ok(ws.every(x=>x.ch==='Unit 2'));assert.ok(ws.some(x=>x.en==='to borrow'&&x.he==='לשאול (חפץ), ללוות'));
  assert.equal(ws[0].c,0,'progress is not shared');assert.equal(b.w.location.hash,'');assert.deepEqual(b.errors,[]);
});

test('a cut or broken share link says so and adds nothing',async()=>{
  const b=await open({hash:'#w=zAAAA'});await wait(50);
  assert.match(b.$('#shareIn').textContent,/לא שלם/);assert.equal(b.words().length,0);
});

test('backup: reminder after 20 unsaved words, the file keeps progress, restoring brings it back',async()=>{
  const a=await open();a.$('#tWords').click();
  a.$('#bulk').value=Array.from({length:21},(_,i)=>`word${i} - מילה${i}`).join('\n');a.$('#bulkB').click();
  assert.match(a.$('#list .remind').textContent,/21 מילים/);
  const ws=a.words();ws[0].b=2;ws[0].d=dayNo()+3;ws[0].c=4;a.w.localStorage.setItem('vq-words',JSON.stringify(ws));
  const b0=await open({storage:{'vq-words':ws}});b0.$('#tWords').click();
  b0.$('#list [data-backup]').click();await wait(50);
  assert.equal(b0.$('#list .remind'),null,'reminder goes away after saving');
  const saved=JSON.parse(await b0.downloads[0].text());assert.equal(saved.words[0].b,2);assert.equal(saved.words[0].c,4);
  const c=await open();c.$('#tWords').click();
  const f=new c.w.File([JSON.stringify(saved)],'b.json',{type:'application/json'});
  Object.defineProperty(c.$('#rst'),'files',{value:[f]});c.$('#rst').dispatchEvent(new c.w.Event('change'));await wait(50);
  const r=c.words();assert.equal(r.length,21);assert.equal(r.find(x=>x.en==='word0').b,2);assert.equal(r.find(x=>x.en==='word0').c,4);
  assert.equal(c.$('#list .remind'),null,'restored words count as saved');
});

test('editing a word that was deleted meanwhile keeps what was typed',async()=>{
  const a=await sample();a.$('#tWords').click();
  const li=a.$('#list li[data-id]');li.querySelector('[data-a="edit"]').click();
  a.$('#aEn').value='zebra';a.$('#aHe').value='זברה';
  a.$(`#list li[data-id="${li.dataset.id}"] [data-a="del"]`).click();a.submit(a.$('#addF'));
  assert.ok(a.words().some(x=>x.en==='zebra'));assert.equal(a.$('#addB').textContent,'הוסף');
});

/* ---------- learning modes ---------- */
const SAMPLE={'apple':'תפוח','beautiful':'יפה','library':'ספרייה','weather':'מזג אוויר','to borrow':'לשאול (חפץ), ללוות','quickly':'מהר, במהירות','enough':'מספיק','to forget':'לשכוח'};
const EN_OF=Object.fromEntries(Object.entries(SAMPLE).map(([e,h])=>[h,e]));
async function mode(o,m){const a=await open(o);if(!a.words().length)a.$('#sample').click();a.$('#tLearn').click();a.$(`[data-mode="${m}"]`).click();a.$('#gstart').click();await wait(20);return a}
const all=(a,s)=>[...a.w.document.querySelectorAll(s)];

test('the learn tab has a menu of 7 ways to learn that share the chapter choice',async()=>{
  const a=await open();a.$('#sample').click();a.$('#tLearn').click();
  assert.equal(all(a,'[data-mode]').length,7);assert.equal(a.$('[data-mode="cards"]').getAttribute('aria-pressed'),'true');
  a.$('[data-mode="tf"]').click();assert.equal(a.$('[data-mode="tf"]').getAttribute('aria-pressed'),'true');assert.ok(a.$('#gstart'));
  a.$('[data-lch="1"]').click();assert.match(a.$('#learn').textContent,/4 מילים נבחרו/);
  assert.equal(JSON.parse(a.w.localStorage.getItem('vq-settings')).lmode,'tf');assert.deepEqual(a.errors,[]);
});

test('match game: pairs vanish, a wrong try marks that word as not known, time and personal best are kept',async()=>{
  const a=await mode({},'match');const cards=all(a,'.gcard');assert.equal(cards.length,12);
  const en=cards.filter(c=>SAMPLE[c.textContent]),he=c=>cards.find(x=>x.textContent===SAMPLE[c.textContent]);
  const wrongEn=en[0],wrongHe=he(en[1]);wrongEn.click();wrongHe.click();assert.ok(wrongHe.classList.contains('no'));
  for(const c of en){c.click();he(c).click()}
  assert.match(a.$('#learn .big').textContent,/^\d+:\d\d$/);assert.match(a.$('#learn').textContent,/השיא האישי/);assert.match(a.$('#learn').textContent,/ניסיון שגוי אחד/);
  const ws=a.words(),bad=ws.find(x=>x.en===wrongEn.textContent);assert.equal(bad.w,1);assert.equal(bad.l,0);assert.equal(bad.d,dayNo()+1);
  assert.equal(ws.filter(x=>x.c===1).length,5);assert.equal(JSON.parse(a.w.localStorage.getItem('vq-points')),50);
  assert.ok(JSON.parse(a.w.localStorage.getItem('vq-best')).match6>=0);assert.match(a.$('#gam').textContent,/50 נקודות/);assert.match(a.$('#gam').textContent,/1 יום ברצף/);
});

test('memory game: two cards at a time, wrong ones turn back, all pairs found ends the game',async()=>{
  const a=await mode({},'mem');const cards=all(a,'.gcard');assert.equal(cards.length,12);assert.ok(cards.every(c=>c.classList.contains('down')));
  const text=[];for(let i=0;i<12;i+=2){cards[i].click();cards[i+1].click();text[i]=cards[i].textContent;text[i+1]=cards[i+1].textContent;await wait(950)}
  for(let i=0;i<12;i++){if(!SAMPLE[text[i]]||cards[i].disabled)continue;const j=text.indexOf(SAMPLE[text[i]]);cards[i].click();cards[j].click()}
  await wait(600);assert.match(a.$('#learn .big').textContent,/מהלכים/);assert.deepEqual(a.errors,[]);
});

test('dictation: forgiving about capitals, spaces and "to", and shows the wrong letters',async()=>{
  const a=await mode({},'dict');const r={};
  for(let i=0;i<10&&a.$('#dans');i++){const en=EN_OF[a.$('#learn .card b').textContent];
    a.$('#dans').value=en==='weather'?'wether':' '+en.replace(/^to /,'').toUpperCase().replace(/(..)/,'$1 ')+' ';a.submit(a.$('#df'));
    r[en]=a.$('#dfb').className.includes('good');if(en==='weather')assert.ok(a.$('#dfb .dx .miss'),'the missing letter is marked');a.$('#dnext').click()}
  assert.equal(r.weather,false);assert.ok(Object.entries(r).filter(([k])=>k!=='weather').every(([,v])=>v),JSON.stringify(r));
  assert.match(a.$('#learn .big').textContent,/7\/8/);assert.equal(a.words().find(x=>x.en==='weather').l,0);
});

test('scrambled letters: tapping the letters in order spells the word, and ⌫ takes one back',async()=>{
  const a=await mode({},'scr');let n=0;
  for(let i=0;i<10&&a.$('.tiles');i++){const en=EN_OF[a.$('#learn mark').textContent],letters=[...en.replace(/^to /,'')].filter(c=>c!==' ');
    const tap=c=>all(a,'.tiles button').find(b=>!b.disabled&&b.textContent===c).click();
    tap(letters[0]);a.$('#sback').click();assert.equal(all(a,'.tiles button:disabled').length,0);
    letters.forEach(tap);assert.ok(a.$('#sfb').className.includes('good'),en);n++;a.$('#snext').click()}
  assert.equal(n,8);assert.match(a.$('#learn .big').textContent,/8\/8/);
});

test('complete the sentence: sentences come from the dictionary once, words without one are skipped',async()=>{
  const SENT={beautiful:'What a beautiful morning it is today.',library:'She borrowed three books from the library yesterday.',weather:'The weather was cold and rainy all week.',quickly:'He quickly ran to catch the bus.'};
  const calls=[];const fetch=async u=>{const t=decodeURIComponent(u.split('/').pop());calls.push(t);
    return SENT[t]?{ok:true,status:200,json:async()=>[{meanings:[{definitions:[{definition:'x',example:SENT[t]}]}]}]}:{ok:false,status:404,json:async()=>({})}};
  const a=await mode({fetch},'sent');for(let i=0;i<50&&!a.$('#learn .opt');i++)await wait(20);
  assert.equal(calls.length,8);let n=0;
  for(let i=0;i<10&&a.$('#learn .opt');i++){const s=a.$('#learn .sent').textContent,t=Object.keys(SENT).find(k=>s.startsWith(SENT[k].split(/beautiful|library|weather|quickly/i)[0]));
    all(a,'#learn .opt').find(b=>b.textContent.endsWith(t)).click();assert.ok(a.$('#xfb').className.includes('good'));n++;a.$('#xnext').click()}
  assert.equal(n,4);const ex=JSON.parse(a.w.localStorage.getItem('vq-ex'));assert.equal(Object.keys(ex).length,8);assert.equal(ex.apple,'');
  a.$('#gagain').click();for(let i=0;i<50&&!a.$('#learn .opt');i++)await wait(20);assert.equal(calls.length,8,'no second lookup for the same words');
  const b=await mode({fetch:async()=>({ok:false,status:404,json:async()=>({})})},'sent');for(let i=0;i<50&&!b.$('#learn .note');i++)await wait(20);
  await wait(50);assert.match(b.$('#learn').textContent,/לא מצאתי משפטים/);
});

test('true or false: the right answer scores, and every answer feeds the review',async()=>{
  const a=await mode({},'tf');
  for(let i=0;i<3;i++){const en=a.$('#learn mark').textContent,he=a.$('#learn .card p').textContent.replace(/^= /,'');
    (SAMPLE[en]===he?a.$('#tfy'):a.$('#tfn')).click();assert.ok(a.$('#tffb').className.includes('good'));await wait(750)}
  assert.match(a.$('#gstat').textContent,/✓ 3/);assert.equal(JSON.parse(a.w.localStorage.getItem('vq-points')),30);
  assert.equal(a.words().filter(x=>x.d===dayNo()+1).length,3);a.$('#gend').click();assert.ok(a.$('[data-mode]'));
});

test('smart review card on the learn tab: due words today, and it starts their review',async()=>{
  const t=dayNo();const words=[['cat','חתול',1,t],['dog','כלב',2,t-2],['bird','ציפור',3,t+4]].map(([en,he,b,d],i)=>({id:'w'+i,en,he,ch:'',c:0,w:0,t:i,b,d}));
  const a=await open({storage:{'vq-words':words}});a.$('#tLearn').click();
  assert.match(a.$('#learn .today').textContent,/יש לך 2 מילים לחזרה היום/);a.$('#ldue').click();
  assert.equal(a.$('.fc .word mark').textContent,'dog');
});

test('backup keeps study days, points and personal bests; restoring merges them',async()=>{
  const t=dayNo();const ws=[{id:'x',en:'cat',he:'חתול',ch:'',c:1,w:0,t:1}];
  const a=await open({storage:{'vq-words':ws,'vq-points':120,'vq-days':[t-1,t],'vq-best':{match6:30000}}});
  assert.match(a.$('#gam').textContent,/2 ימים ברצף/);assert.match(a.$('#gam').textContent,/120 נקודות/);
  a.$('#tWords').click();a.$('#sav').click();await wait(50);const saved=JSON.parse(await a.downloads[0].text());
  assert.deepEqual(saved.prog,{days:[t-1,t],points:120,best:{match6:30000}});
  const b=await open({storage:{'vq-points':200,'vq-days':[t-5],'vq-best':{match6:40000,mem6:9}}});b.$('#tWords').click();
  const f=new b.w.File([JSON.stringify(saved)],'b.json',{type:'application/json'});
  Object.defineProperty(b.$('#rst'),'files',{value:[f]});b.$('#rst').dispatchEvent(new b.w.Event('change'));await wait(50);
  const g=k=>JSON.parse(b.w.localStorage.getItem(k));
  assert.equal(g('vq-points'),200);assert.deepEqual(g('vq-best'),{match6:30000,mem6:9});assert.deepEqual(g('vq-days'),[t-5,t-1,t]);
});

/* ---------- install as an app (PWA) ---------- */
const ROOT=path.join(__dirname,'..');
const pngSize=f=>{const b=fs.readFileSync(path.join(ROOT,f));assert.equal(b.toString('ascii',1,4),'PNG',f);return [b.readUInt32BE(16),b.readUInt32BE(20)]};
test('PWA: the manifest works inside /bagrut-english/, and its icons exist in the right sizes',()=>{
  const m=JSON.parse(fs.readFileSync(path.join(ROOT,'manifest.json'),'utf8'));
  assert.equal(m.name,'מבחן מילים באנגלית');assert.equal(m.display,'standalone');assert.equal(m.theme_color,'#1f3fbf');
  assert.equal(m.start_url,'./');assert.equal(m.scope,'./');
  for(const ic of m.icons){const [w,h]=pngSize(ic.src);assert.equal(`${w}x${h}`,ic.sizes,ic.src)}
  assert.ok(m.icons.some(i=>i.sizes==='512x512'&&i.purpose==='maskable'));assert.ok(m.icons.some(i=>i.sizes==='192x192'));
  assert.deepEqual(pngSize('icons/apple-touch-icon.png'),[180,180]);
  const head=HTML.slice(0,HTML.indexOf('</head>'));
  assert.match(head,/<link rel="manifest" href="manifest.json">/);assert.match(head,/<link rel="apple-touch-icon" href="icons\/apple-touch-icon.png">/);
  assert.match(head,/google-site-verification" content="WavCK2ofwPd3qfc5rWL1MbVoXFavHiEShUTWwor8OIs"/);
});

/* the service worker, run with a pretend browser: pages come from the network (so updates arrive), and from the saved copy offline */
async function sw(){const vm=require('vm'),store=new Map(),handlers={};let online=true,served=0;
  const key=r=>new URL(typeof r==='string'?r:r.url,'https://x.test/bagrut-english/').href;
  const cache={async addAll(rs){for(const r of rs)store.set(key(r),'v1 '+key(r))},async put(r,res){store.set(key(r),await res.text())},async match(r){const v=store.get(key(r));return v==null?undefined:new Response(v)},async keys(){return [...store.keys()]}};
  const self={addEventListener:(t,f)=>handlers[t]=f,skipWaiting(){},clients:{claim(){}}};
  const ctx={self,location:new URL('https://x.test/bagrut-english/sw.js'),URL,Request:class{constructor(u){this.url=u}},Response,
    caches:{open:async()=>cache,match:async r=>cache.match(r),keys:async()=>['vq-app-v1'],delete:async()=>true},
    fetch:async()=>{if(!online)throw new TypeError('offline');served++;return new Response('v2 page')}};
  vm.runInNewContext(fs.readFileSync(path.join(ROOT,'sw.js'),'utf8'),ctx);
  const run=async(ev)=>{const w=[];await handlers.install({waitUntil:p=>w.push(p)});await Promise.all(w)};await run();
  const go=async(url,mode='navigate')=>{let res=null;handlers.fetch({request:{url,method:'GET',mode},respondWith:p=>res=p,waitUntil(){}});return res&&(await res).text()};
  return {go,set online(v){online=v},get served(){return served},store}}
test('PWA: the service worker serves fresh pages online, the saved copy offline, and leaves the video and other sites alone',async()=>{
  const s=await sw();
  assert.equal(await s.go('https://x.test/bagrut-english/'),'v2 page','online: the newest page');
  await wait(10);assert.equal(s.store.get('https://x.test/bagrut-english/index.html'),'v2 page','the saved copy is updated');
  s.online=false;assert.equal(await s.go('https://x.test/bagrut-english/?x=1'),'v2 page','offline: the saved copy');
  assert.equal(await s.go('https://x.test/bagrut-english/video/tutorial.mp4','no-cors'),null);
  assert.equal(await s.go('https://api.dictionaryapi.dev/api/v2/entries/en/cat','cors'),null);
  assert.equal(await s.go('https://x.test/other-site/','navigate'),null,'only its own folder');
});

const phone=(ua,standalone=false,extra)=>w=>{Object.defineProperty(w.navigator,'userAgent',{get:()=>ua});
  w.matchMedia=q=>({matches:standalone&&/standalone/.test(q),media:q,addEventListener(){},removeEventListener(){}});if(extra)extra(w)};
const IPHONE='Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const ANDROID='Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36';
test('install button: an illustrated guide on iPhone, hidden once installed or inside the Claude app',async()=>{
  const a=await open({before:phone(IPHONE)});assert.equal(a.$('#instB').hidden,false);a.$('#instB').click();
  assert.equal(a.$('.instD [data-it="ios"]').getAttribute('aria-pressed'),'true');
  const t=a.$('.instD').textContent;assert.match(t,/Safari/);assert.match(t,/כפתור השיתוף/);assert.match(t,/הוספה למסך הבית/);assert.ok(a.$('.instD svg'));
  a.$('.instD [data-it="pc"]').click();assert.match(a.$('.instD').textContent,/Chrome.*Edge/);a.$('#ix').click();assert.equal(a.$('.instD'),null);
  const b=await open({before:phone(IPHONE,true)});assert.equal(b.$('#instB').hidden,true,'opened as the installed app');
  const c=await open({before:w=>{w.claude={use:async()=>null}}});assert.equal(c.$('#instB').hidden,true,'not inside the Claude app');
  assert.deepEqual(a.errors,[]);
});
test('install button on Android/Chrome: one tap opens the browser\'s own install prompt',async()=>{
  const a=await open({before:phone(ANDROID)});let asked=0;
  const e=new a.w.Event('beforeinstallprompt',{cancelable:true});e.prompt=()=>{asked++};e.userChoice=Promise.resolve({outcome:'accepted'});
  a.w.dispatchEvent(e);assert.equal(e.defaultPrevented,true);assert.equal(a.$('#instB').hidden,false);
  a.$('#instB').click();await wait(10);assert.equal(asked,1);assert.equal(a.$('.instD'),null);
  a.w.dispatchEvent(new a.w.Event('appinstalled'));assert.equal(a.$('#instB').hidden,true,'gone after installing');
});

/* ---------- "בדוק אותי" in any AI chat ---------- */
const EXAMS={file:'b.pdf',pages:5,items:[{id:'r1',kind:'exam',year:2012,season:'חורף',moed:'א',code:'016108',label:'',part:'reading',from:1,to:3,on:true},
  {id:'w1',kind:'exam',year:2012,season:'חורף',moed:'א',code:'016108',label:'',part:'writing',from:4,to:5,on:true}]};
async function anyAi(part,clip){const a=await open({storage:{'vq-exams':EXAMS},before:w=>{Object.defineProperty(w.navigator,'clipboard',{value:{writeText:clip},configurable:true})}});
  a.$('#tExams').click();a.$('.exl li [data-a="ck"]').click();
  const b=[...a.w.document.querySelectorAll('.chk [data-pp]')].find(x=>x.textContent.includes(part==='writing'?'כתיבה':'טקסט'));if(b)b.click();
  assert.match(a.$('#goAny').textContent,/ChatGPT, Gemini, Claude/);a.$('#goAny').click();for(let i=0;i<50&&!a.$('#anyCopy');i++)await wait(20);return a}
test('any AI, writing: the copied prompt has the task, the length, the rubric and asks for a Hebrew answer',async()=>{
  let got='';const a=await anyAi('writing',async t=>{got=t});
  assert.match(a.$('.anyai').textContent,/צילום של דף המשימה/,'no text in the file: asks for a photo of the task page');
  assert.ok(a.$('.anyai a[href="https://chatgpt.com/"]')&&a.$('.anyai a[href="https://gemini.google.com/"]')&&a.$('.anyai a[href="https://claude.ai/new"]'));
  a.$('#anyCopy').click();await wait(20);assert.match(a.$('#anyMsg').textContent,/הועתק/);
  for(const re of[/simple Hebrew/,/120-140 words/,/Content \(16\)/,/Organization \(8\)/,/Language \(12\)/,/Spelling and punctuation \(4\)/,/out of 40/,/what I wrote \| correction \| explanation/,/3 tips/,/rewritten/,/attached photo of the exam page/,/not an official Bagrut grade/])assert.match(got,re);
  assert.deepEqual(a.errors,[]);
});
test('any AI, reading: solve first, then mark each question, score out of 60; if copying is blocked the prompt is shown selected',async()=>{
  const a=await anyAi('reading',async()=>{throw new Error('NotAllowed')});
  a.$('#anyCopy').click();await wait(20);
  const ta=a.$('#anyT');assert.equal(ta.hidden,false);assert.match(a.$('#anyMsg').textContent,/ידנית/);
  for(const re of[/Before you look at my answers, solve every question yourself/,/official answer key/,/partly correct/,/the lines in the text/,/out of 60/,/simple Hebrew/,/photos of the exam pages/])assert.match(ta.value,re);
  assert.ok(a.$('#anyDl'));
});

/* ---------- deleting saved checks in "בדוק אותי" ---------- */
const FREE_W={date:'2026-12-01',text:'I think sport is good.',words:5,range:[120,140],lt:[],self:{},score:30,max:40};
const AI_W={date:'2026-12-02',score:31,max:40,words:130,criteria:[],good:[],mistakes:[],tips:[],better:''};
const KEY_W={task:'Write about skills.',words:'120-140'};
const SCORE_R={date:'2026-12-03',score:48,max:60};
const exWith=()=>({file:'b.pdf',pages:7,items:[{...EXAMS.items[0],free:SCORE_R},{...EXAMS.items[1],free:FREE_W,check:AI_W,key:KEY_W,done:true},{id:'a1',kind:'answers',year:2012,season:'חורף',moed:'א',code:'016108',label:'',part:'reading',from:6,to:7,on:false}]});
const st=a=>JSON.parse(a.w.localStorage.getItem('vq-exams'));
async function openCk(storage,part){const a=await open({storage,before:w=>{w.confirm=()=>{throw new Error('browser confirm used')}}});a.$('#tExams').click();a.$('.exl li [data-a="ck"]').click();
  const b=[...a.w.document.querySelectorAll('.chk [data-pp]')].find(x=>x.textContent.includes(part==='writing'?'כתיבה':'טקסט'));if(b)b.click();return a}
test('delete a check: asked inside the window, gone after yes, kept after no; "done" and the answer key stay',async()=>{
  const a=await openCk({'vq-exams':exWith(),'vq-words':[{id:'x',en:'cat',he:'חתול',ch:'',c:0,w:0,t:1}]},'writing');
  a.$('.chk [data-del="check"]').click();assert.match(a.$('.chk .confirm').textContent,/למחוק את תוצאת הבדיקה הזו\?/);
  a.$('#ckNo').click();assert.equal(a.$('.chk .confirm'),null);assert.ok(st(a).items[1].check,'"no" keeps it');
  a.$('.chk [data-del="check"]').click();a.$('#ckYes').click();
  let w=st(a).items[1];assert.equal(w.check,undefined);assert.ok(w.free,'only that check');assert.ok(w.key,'the answer key is kept');assert.equal(w.done,true,'"done" is not touched');
  assert.equal(a.$('.chk [data-del="check"]'),null);assert.match(a.$('#toast').textContent,/נמחקה/);
  a.$('#undo').click();assert.deepEqual(st(a).items[1].check,AI_W,'ביטול brings it back');assert.ok(a.$('.chk [data-del="check"]'));
  a.$('.chk [data-del="check"]').click();a.$('#ckYes').click();a.$('.chk [data-del="free"]').click();a.$('#ckYes').click();
  const b=await openCk({'vq-exams':st(a)},'writing');assert.equal(b.$('.chk [data-del]')?.dataset.del,undefined,'still gone after a refresh');
  assert.match(b.$('.exl li [data-a="ck"]').textContent,/✓/,'the reading text still has a saved score');
  assert.deepEqual(a.errors,[]);
});
test('delete all checks of the exam, the manual score too; the ✓ in the list goes; the answer key only from advanced options',async()=>{
  const a=await openCk({'vq-exams':exWith()},'writing');assert.match(a.$('.exl li [data-a="ck"]').textContent,/✓/);
  assert.match(a.$('.chk').textContent,/מחק את כל הבדיקות של הבחינה הזו/);a.$('#ckDelAll').click();assert.match(a.$('.chk .confirm').textContent,/כל הבדיקות/);a.$('#ckYes').click();
  const s=st(a);assert.ok(s.items.every(x=>!x.free&&!x.check));assert.deepEqual(s.items[1].key,KEY_W);assert.equal(s.items[1].done,true);
  assert.doesNotMatch(a.$('.exl li [data-a="ck"]').textContent,/✓/,'no checks left: no ✓');
  assert.match(a.$('.chk details.adv summary').textContent,/אפשרויות מתקדמות/);a.$('#ckDelKey').click();a.$('#ckYes').click();assert.equal(st(a).items[1].key,undefined);
  a.$('#undo').click();assert.deepEqual(st(a).items[1].key,KEY_W);
});
test('the score written by hand for a reading text can be deleted from its own screen',async()=>{
  const a=await openCk({'vq-exams':exWith()},'reading');assert.match(a.$('.chk').textContent,/ציון שרשמת/);
  a.$('#lastFree').click();a.$('#frDel').click();a.$('#ckYes').click();assert.equal(st(a).items[0].free,undefined);
});
test('backup: a deleted check is not in the file, and restoring brings saved checks back to the same exam',async()=>{
  const words=[{id:'x',en:'cat',he:'חתול',ch:'',c:0,w:0,t:1}];
  const a=await openCk({'vq-exams':exWith(),'vq-words':words},'writing');a.$('.chk [data-del="check"]').click();a.$('#ckYes').click();a.$('#ckx').click();
  a.$('#tWords').click();a.$('#sav').click();await wait(50);const saved=JSON.parse(await a.downloads[0].text());
  const w=saved.checks.find(c=>c.part==='writing');assert.equal(w.check,undefined);assert.deepEqual(w.free,FREE_W);assert.deepEqual(w.key,KEY_W);
  const bare={...exWith(),items:exWith().items.map(({free,check,key,...x})=>({...x,id:x.id+'b'}))};
  const b=await open({storage:{'vq-exams':bare}});b.$('#tWords').click();
  const f=new b.w.File([JSON.stringify(saved)],'b.json',{type:'application/json'});
  Object.defineProperty(b.$('#rst'),'files',{value:[f]});b.$('#rst').dispatchEvent(new b.w.Event('change'));await wait(50);
  const r=st(b).items;assert.deepEqual(r[1].free,FREE_W);assert.equal(r[1].check,undefined);assert.deepEqual(r[0].free,SCORE_R);
});

test('true or false: leaving the game (another tab or the phone locked) does not run the clock or mark words wrong',async()=>{
  const t=dayNo();
  const words=[['cat','חתול'],['dog','כלב'],['bird','ציפור'],['fish','דג'],['horse','סוס'],['cow','פרה']].map(([en,he],i)=>({id:'w'+i,en,he,ch:'Unit 1',c:3,w:0,t:i,l:2,b:4,d:t+10}));
  let hidden=false;
  const a=await open({storage:{'vq-words':words,'vq-settings':{dir:'en2he',mode:'type',len:0,chs:[],lmode:'tf'}},
    before(w){Object.defineProperty(w.document,'hidden',{get:()=>hidden});w.setTimeout=((st)=>(f,ms,...x)=>st(f,ms>=3000?ms/10:ms,...x))(w.setTimeout)}});
  a.$('#tLearn').click();a.$('#gstart').click();
  const first=a.$('#learn .word mark').textContent;
  a.$('#tWords').click();await wait(600);
  a.$('#tLearn').click();
  assert.equal(a.$('#learn .word mark').textContent,first,'the same word waits');
  assert.equal(a.$('#tffb').textContent,'','not answered while away');
  hidden=true;a.w.document.dispatchEvent(new a.w.Event('visibilitychange'));await wait(600);
  hidden=false;a.w.document.dispatchEvent(new a.w.Event('visibilitychange'));
  assert.equal(a.$('#tffb').textContent,'','not answered while the phone was locked');
  assert.ok(a.words().every(x=>x.b===4&&x.l===2),'no word lost its place in the spaced review');
  await wait(400);assert.match(a.$('#tffb').textContent,/נגמר הזמן/,'the clock still runs while playing');
  assert.deepEqual(a.errors,[]);
});
