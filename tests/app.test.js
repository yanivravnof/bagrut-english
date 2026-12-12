// Tests for index.html, run in a simulated browser (jsdom): npm install && npm test
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('fs'),path=require('path');
const {JSDOM,VirtualConsole}=require('jsdom');
const HTML=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const dayNo=(t=Date.now())=>Math.floor((t-new Date(t).getTimezoneOffset()*6e4)/864e5);

async function open({storage={},hash='',fetch=null}={}){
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
