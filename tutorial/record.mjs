// Records the site's tutorial video: video/tutorial.mp4
//
//   npm ci && npx playwright install chromium && npm run tutorial
//
// It serves this folder on localhost, opens the site in a clean phone-sized browser and walks
// through it with Hebrew captions. The sample PDFs are made here by the script; no real book is used.
// If any step fails (for example a button was renamed), it stops with a clear message, saves a
// screenshot in tutorial/out/, and does NOT touch video/tutorial.mp4.

import { chromium } from 'playwright';
import ffmpegPath from 'ffmpeg-static';
import { createServer } from 'node:http';
import { readFile, mkdir, rm, rename, stat, appendFile, writeFile, readdir } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { join, extname, dirname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'tutorial', 'out');
const FINAL = join(ROOT, 'video', 'tutorial.mp4');
const MIN_SEC = 55, MAX_SEC = 130, MAX_MB = 8;   // "a minute or two", "a few MB"
const PHONE = { width: 390, height: 844 };
const SLOW = +(process.env.TUTORIAL_SPEED || 1); // 1 = normal pace; smaller = faster (for quick local runs)

// ---------- clear failure messages (also shown in the GitHub Actions summary) ----------
let page = null, app = null, current = 'הכנה';
async function fail(err) {
  const msg = String(err && err.message || err).split('\n')[0].slice(0, 300);
  const text = `Tutorial recording failed at step "${current}": ${msg}`;
  console.error(`\n::error title=Tutorial video not updated::${text}`);
  console.error('The site may have changed (a renamed button, a moved field). Update tutorial/record.mjs to match.');
  console.error('The old video was kept. A screenshot of the moment of failure is in tutorial/out/failure.png');
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY,
    `## ❌ סרטון ההדרכה לא עודכן\n\nהשלב שנכשל: **${current}**\n\n\`\`\`\n${msg}\n\`\`\`\n\nכנראה משהו באתר השתנה (כפתור ששינה שם, שדה שזז). צריך לעדכן את \`tutorial/record.mjs\`. הסרטון הקודם נשאר באתר. צילום מסך של רגע הכישלון נמצא ב-Artifacts של ההרצה.\n`).catch(() => {});
  try { if (page) await page.screenshot({ path: join(OUT, 'failure.png') }); } catch {}
  process.exit(1);
}
process.on('unhandledRejection', fail);
async function step(name, fn) { current = name; console.log(`▶ ${name}`); await fn(); }
function check(cond, what) { if (!cond) throw new Error(what); }

// ---------- a tiny static server for this folder ----------
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json',
  '.jpg': 'image/jpeg', '.png': 'image/png', '.mp4': 'video/mp4', '.xml': 'application/xml', '.txt': 'text/plain', '.pdf': 'application/pdf' };
function serve() {
  const srv = createServer(async (req, res) => {
    try {
      let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (p.endsWith('/')) p += 'index.html';
      const f = normalize(join(ROOT, p));
      if (!f.startsWith(ROOT) || /[\\/](node_modules|\.git)[\\/]/.test(f)) throw 0;
      const body = await readFile(f);
      res.writeHead(200, { 'content-type': TYPES[extname(f)] || 'application/octet-stream' }); res.end(body);
    } catch { res.writeHead(404); res.end('not found'); }
  });
  return new Promise(r => srv.listen(0, '127.0.0.1', () => r(srv)));
}

// ---------- sample PDFs, made by the browser from HTML ----------
const FONT = '<link href="https://fonts.googleapis.com/css2?family=Rubik:wght@400;700&display=swap" rel="stylesheet">';
const BOOK_WORDS = [
  ['habit', 'הרגל'], ['healthy', 'בריא'], ['exercise', 'פעילות גופנית'], ['improve', 'לשפר'],
  ['balance', 'איזון'], ['avoid', 'להימנע'], ['energy', 'אנרגיה'], ['routine', 'שגרה'],
];
function bookHtml() {
  const half = Math.ceil(BOOK_WORDS.length / 2), a = BOOK_WORDS.slice(0, half), b = BOOK_WORDS.slice(half);
  const cell = w => w ? `<td class="en">${w[0]}</td><td class="he">${w[1]}</td>` : '<td></td><td></td>';
  return `<!doctype html><html><head><meta charset="utf-8">${FONT}<style>
    body{font-family:Rubik,sans-serif;margin:40px} h1{font-size:30px;margin:0 0 6px} p{color:#555;margin:0 0 24px}
    table{border-collapse:collapse;width:100%} td{border:1px solid #999;padding:10px 12px;font-size:19px}
    .he{direction:rtl;text-align:right}</style></head><body>
    <h1>Healthy Habits</h1><p>Sample vocabulary page (made for the tutorial)</p>
    <table>${a.map((w, i) => `<tr>${cell(w)}<td style="border:0;width:24px"></td>${cell(b[i])}</tr>`).join('')}</table></body></html>`;
}
// Bagrut-style pages: each page carries the printed header the site reads ("אנגלית, <season> <year>, מס' 0165xx")
function examHtml() {
  const page = (hdr, body) => `<section><div class="hd">${hdr}</div><div class="demo">דוגמה להדגמה בלבד — לא בחינה אמיתית</div>${body}</section>`;
  const reading = (t, n) => `<h2>${t}</h2><p>Read the text below and answer the questions.</p><p>This short passage was written for the tutorial video. It talks about ${t.toLowerCase()} and why it matters to young people.</p><ol>${Array.from({ length: n }, (_, i) => `<li>Question ${i + 1}: What does the writer say about this?</li>`).join('')}</ol>`;
  const writing = `<h2>WRITTEN PRESENTATION</h2><p>Write 100 - 120 words about a habit you would like to change.</p><div class="lines">${'<i></i>'.repeat(12)}</div>`;
  const A = 'אנגלית, חורף תשפ"ד 2024, מס\' 016582', B = 'אנגלית, קיץ תשפ"ג 2023, מס\' 016582';
  return `<!doctype html><html><head><meta charset="utf-8">${FONT}<style>
    body{font-family:Rubik,sans-serif;margin:0} section{height:1050px;padding:40px 50px;box-sizing:border-box;page-break-after:always}
    .hd{direction:rtl;text-align:center;font-size:16px;border-bottom:1px solid #000;padding-bottom:6px}
    .demo{direction:rtl;text-align:center;color:#b00;font-size:14px;margin:6px 0 20px}
    h2{font-size:24px} p,li{font-size:17px;line-height:1.6} .lines i{display:block;border-bottom:1px solid #999;height:34px}
    </style></head><body>
    ${page(A, reading('Sleep and Screens', 3))}${page(A, reading('Sleep and Screens', 4))}${page(A, writing)}
    ${page(B, reading('Walking to School', 3))}${page(B, reading('Walking to School', 4))}${page(B, writing)}
    </body></html>`;
}
async function makePdf(browser, html, file) {
  const ctx = await browser.newContext(); const p = await ctx.newPage();
  await p.setContent(html, { waitUntil: 'networkidle' }); await p.evaluate(() => document.fonts.ready);
  await p.pdf({ path: file, format: 'A4', printBackground: true }); await ctx.close();
}

// ---------- on-screen captions and a visible "finger" ----------
// The video is a phone screen with a fixed caption band on top; the site runs in a frame below it, so a caption
// never covers a button and is never cut off. Each caption: opaque white band, dark 20px text, at most two lines,
// on screen for at least MIN_CAP ms.
const BAND = 104, MIN_CAP = 3000;
const WRAPPER = src => `<!doctype html><html lang="he"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
${FONT}<style>
  html,body{margin:0;height:100%;overflow:hidden;background:#fff}
  #__cap{position:fixed;top:0;left:0;right:0;height:${BAND}px;box-sizing:border-box;padding:10px 16px;background:#fff;color:#111827;
    border-bottom:4px solid #ffd23f;direction:rtl;font-family:Rubik,system-ui,sans-serif;display:flex;flex-direction:column;justify-content:center;z-index:2}
  #__cap small{display:block;font-size:15px;line-height:20px;font-weight:700;color:#1d4ed8}
  #__cap .t{font-size:20px;line-height:26px;font-weight:700;max-height:52px;overflow:hidden}
  #app{position:fixed;top:${BAND}px;left:0;width:100%;height:calc(100% - ${BAND}px);border:0;display:block}
  #__tap{position:fixed;z-index:3;width:34px;height:34px;margin:-17px 0 0 -17px;border-radius:50%;pointer-events:none;
    background:rgba(255,210,63,.55);border:3px solid #ffd23f;transform:scale(0);transition:transform .18s,left .45s,top .45s}
</style></head><body><div id="__cap"><small>מדריך</small><div class="t">מבחן מילים באנגלית</div></div>
<iframe id="app" name="app" src="${src}" title="האתר" allow="clipboard-write"></iframe><div id="__tap"></div></body></html>`;
const wait = ms => new Promise(r => setTimeout(r, ms * SLOW));
let capAt = 0; const capLog = [];
async function caption(part, text, ms = 2600) {
  const left = MIN_CAP * SLOW - (Date.now() - capAt);           // the previous caption stays up long enough to read
  if (capAt && left > 0) await new Promise(r => setTimeout(r, left));
  if (capLog.length) capLog[capLog.length - 1].secs = (Date.now() - capAt) / 1000;
  const fits = await page.evaluate(([p, t]) => { const c = document.getElementById('__cap'); c.querySelector('small').textContent = p;
    const e = c.querySelector('.t'); e.textContent = t; return e.scrollHeight <= 53; }, [part, text]);
  check(fits, `the caption "${text}" is longer than two lines`);
  capAt = Date.now(); capLog.push({ text, secs: 0 });
  await wait(ms);
}
async function tap(sel, opts = {}) {
  const loc = typeof sel === 'string' ? app.locator(sel).first() : sel;
  await loc.waitFor({ state: 'visible', timeout: 10000 }).catch(() => { throw new Error(`could not find ${opts.name || sel} on the page`); });
  await loc.scrollIntoViewIfNeeded();
  const b = await loc.boundingBox();   // in the coordinates of the whole video, frame included
  if (b) {
    await page.evaluate(([x, y]) => { const t = document.getElementById('__tap'); t.style.left = x + 'px'; t.style.top = y + 'px'; t.style.transform = 'scale(1)'; }, [b.x + b.width / 2, b.y + b.height / 2]);
    await wait(500);
  }
  await loc.click({ timeout: 5000 });
  await page.evaluate(() => setTimeout(() => { const t = document.getElementById('__tap'); if (t) t.style.transform = 'scale(0)'; }, 350));
  await wait(opts.after ?? 700);
}
async function typeIn(sel, text, perChar = 55) {
  const loc = app.locator(sel).first();
  await loc.waitFor({ state: 'visible', timeout: 10000 }).catch(() => { throw new Error(`could not find field ${sel}`); });
  await loc.click(); await loc.fill('');
  await loc.pressSequentially(text, { delay: perChar * SLOW });
}
// tap an upload button and give the file picker that opens a file
async function pick(sel, file) {
  const chooser = page.waitForEvent('filechooser', { timeout: 10000 });
  await tap(sel, { after: 200, name: sel });
  await (await chooser).setFiles(file);
}
const byText = (sel, text) => app.locator(sel, { hasText: text }).first();

// ---------- the tour ----------
const MANUAL = [['library', 'ספרייה'], ['weather', 'מזג אוויר'], ['beautiful', 'יפה']];
const PASTE = [['to borrow', 'לשאול, ללוות'], ['quickly', 'מהר'], ['enough', 'מספיק'], ['to forget', 'לשכוח'], ['journey', 'מסע']];
const HE = Object.fromEntries([...MANUAL, ...PASTE]);

async function main() {
  await rm(OUT, { recursive: true, force: true }); await mkdir(OUT, { recursive: true }); await mkdir(dirname(FINAL), { recursive: true });
  const srv = await serve(); const url = `http://127.0.0.1:${srv.address().port}/`;
  const browser = await chromium.launch();
  const bookPdf = join(OUT, 'sample-word-book.pdf'), examPdf = join(OUT, 'sample-bagrut.pdf');
  await step('יצירת קובצי PDF לדוגמה', async () => { await makePdf(browser, bookHtml(), bookPdf); await makePdf(browser, examHtml(), examPdf); });

  const ctx = await browser.newContext({
    viewport: PHONE, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'he-IL', acceptDownloads: true,
    recordVideo: { dir: OUT, size: PHONE },
  });
  // the tutorial window itself must not cover the recording
  await ctx.addInitScript(() => { try { localStorage.setItem('vq-tour-off', 'true'); } catch {} });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: url.replace(/\/$/, '') });
  page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const t0 = Date.now();

  await step('פתיחת האתר', async () => {
    await page.route(url + '__tour', r => r.fulfill({ contentType: 'text/html; charset=utf-8', body: WRAPPER(url) }));
    await page.goto(url + '__tour', { waitUntil: 'networkidle' });
    app = page.frame({ name: 'app' });
    check(app, 'the site did not open inside the recording frame');
    await app.waitForLoadState('networkidle');
    await page.evaluate(() => document.fonts.ready); await app.evaluate(() => document.fonts.ready);
    check(await app.locator('#tWords').isVisible(), 'the tab "המילים שלי" (#tWords) is missing');
    await caption('ברוכים הבאים', 'מבחן מילים: לומדים מילים באנגלית ונבחנים עליהן — בחינם, ישר מהטלפון', 2600);
  });

  await step('הוספת מילים', async () => {
    await caption('1 · הוספת מילים', 'ב"המילים שלי" כותבים מילה באנגלית ואת התרגום, ולוחצים "הוסף"', 1200);
    await tap('#tWords');
    await typeIn('#aCh', 'Unit 1', 60);
    for (const [en, he] of MANUAL) { await typeIn('#aEn', en, 35); await typeIn('#aHe', he, 35); await tap('#addB', { after: 500 }); }
    check(await app.locator('#list').getByText('library').count() > 0, 'a word that was added does not appear in the list');
  });

  await step('הדבקת רשימה', async () => {
    await caption('1 · הוספת מילים', 'יש רשימה מוכנה? מדביקים אותה בבת אחת. ‎# פותח פרק חדש', 2200);
    await tap('summary', { name: 'הוספת הרבה מילים בבת אחת' });
    await app.locator('#bulk').fill(['# Unit 2', ...PASTE.map(([e, h]) => `${e} - ${h}`)].join('\n'));
    await wait(1200);
    await tap('#bulkB', { after: 1500 });
    check(await app.locator('#list').getByText('journey').count() > 0, 'pasted words do not appear in the list');
  });

  await step('לימוד בכרטיסיות', async () => {
    await tap('#tLearn', { after: 400 });
    await tap('#lstart', { after: 400 });
    await caption('2 · לימוד', 'כרטיסיות: חושבים על התרגום, ולוחצים על הכרטיס כדי להפוך אותו', 1200);
    await tap('#lflip', { after: 900 });
    await caption('2 · לימוד', 'ואז: "ידעתי", "חלקית" או "לא ידעתי". מה שלא ידעתם יחזור שוב', 300);
    for (const [i, btn] of ['#lyes', '#lmid', '#lno'].entries()) {
      if (i) await tap('#lflip', { after: 700 });
      await tap(btn, { after: 500 });
    }
    await tap('#lend', { after: 900 });
  });

  await step('מצבי לימוד: משחק התאמה', async () => {
    await tap('#tLearn', { after: 400 });
    check(await app.locator('#learn [data-mode]').count() === 7, 'the menu of learning modes is missing');
    await caption('2 · לימוד', 'יש עוד דרכים ללמוד: משחק התאמה, הכתבה, זיכרון ועוד', 900);
    await tap('#learn [data-mode="match"]', { after: 300 });
    await tap('#gstart', { after: 300 });
    await caption('2 · לימוד', 'משחק התאמה: לוחצים על מילה, ואז על התרגום שלה', 0);
    for (let i = 0; i < 2; i++) {
      const en = app.locator('#learn .gcard.ltr:not(.ok)').first(), w = (await en.innerText()).trim();
      check(HE[w], `unexpected match card "${w}"`);
      await tap(en, { after: 200 });
      await tap(byText('#learn .gcard:not(.ltr):not(.ok)', HE[w]), { after: 300 });
      check(await app.locator('#learn .gcard.ok').count() === (i + 1) * 2, 'a matched pair was not marked');
    }
    await caption('2 · לימוד', 'בסוף רואים זמן ושיא אישי. כל תשובה נכונה = נקודות ⭐', 1200);
  });

  await step('מבחן אמריקאית', async () => {
    await caption('3 · מבחן', 'בלשונית "מבחן" בוחרים פרק וסוג שאלה', 1800);
    await tap('#tQuiz');
    await tap(byText('#quiz .chip', 'Unit 1'));
    await tap('#quiz [data-k="mode"][data-v="choice"]');
    await tap('#start');
    await caption('3 · מבחן', 'אמריקאית: בוחרים את התרגום הנכון', 1000);
    for (let i = 0; i < MANUAL.length; i++) {
      const w = (await app.locator('#quiz .word mark').innerText()).trim();
      check(HE[w], `unexpected quiz word "${w}"`);
      await tap(byText('#quiz .opt', HE[w]), { after: 1100 });
      await tap('#next', { after: 600 });
    }
    check(await app.locator('#quiz .big').count() > 0, 'the quiz results screen did not appear');
    await caption('3 · מבחן', 'בסוף רואים ציון ואת המילים שכדאי לחזור עליהן', 1700);
  });

  await step('מבחן הקלדה', async () => {
    await tap('#newq');
    await tap(byText('#quiz .chip', 'Unit 2'));
    await tap(byText('#quiz .chip', 'Unit 1'));  // keep only Unit 2
    await tap('#quiz [data-k="mode"][data-v="type"]');
    await caption('3 · מבחן', 'הקלדה: כותבים את התרגום בעצמכם', 1200);
    await tap('#start');
    for (let i = 0; i < 1; i++) {
      const w = (await app.locator('#quiz .word mark').innerText()).trim();
      check(HE[w], `unexpected quiz word "${w}"`);
      await typeIn('#ans', HE[w].split(',')[0], 70);
      await page.keyboard.press('Enter');
      await wait(1300);
      check(await app.locator('#fb.good').count() > 0, 'a correct typed answer was not accepted');
      await tap('#next', { after: 500 });
    }
  });

  await step('סריקת ספר מילים', async () => {
    await caption('4 · סריקת ספר', 'יש לכם ספר מילים ב-PDF או צילום של דף? האתר מוצא בו את המילים', 2100);
    await tap('#tWords');
    await app.locator('#aCh').fill('');
    await pick('#bookL', bookPdf);
    await app.locator('#go').waitFor({ state: 'visible' });
    await tap('#go');
    await app.locator('#revOk').waitFor({ state: 'visible', timeout: 30000 });
    const n = await app.locator('#rev li').count();
    check(n >= BOOK_WORDS.length - 1, `the word-book scan found only ${n} of ${BOOK_WORDS.length} sample words`);
    await caption('4 · סריקת ספר', 'בודקים, מתקנים אם צריך, ומוסיפים בלחיצה אחת', 2200);
    await tap('#revOk', { after: 1500 });
    check(await app.locator('#list').getByText('routine').count() > 0, 'scanned words were not added to the list');
  });

  await step('בגרויות: העלאת ספר', async () => {
    await caption('5 · בגרויות', 'בלשונית "בגרויות" מעלים ספר בחינות בגרות ב-PDF, והוא מתחלק לבחינות', 1200);
    await tap('#tExams');
    await pick('.ex-up label', examPdf);
    await tap('#exGo');
    await app.locator('.exl li').first().waitFor({ state: 'visible', timeout: 30000 });
    const n = await app.locator('.exl li').count();
    check(n >= 2, `the Bagrut scan found ${n} exams instead of 2`);
    await wait(700);
  });

  await step('בגרויות: צפייה', async () => {
    await caption('5 · בגרויות', 'צופים בבחינה ישר באתר', 1200);
    await tap('.exl li [data-a="vw"]');
    await app.locator('.viewer canvas').first().waitFor({ state: 'visible', timeout: 20000 });
    await wait(1000);
    await tap('#vx');
  });

  await step('בגרויות: סימון "עשיתי"', async () => {
    await caption('5 · בגרויות', 'מסמנים "עשיתי" כדי לעקוב אחרי ההתקדמות, ומורידים PDF להדפסה', 300);
    await tap('.exl li [data-a="dn"]', { after: 900 });
    check(await app.locator('.exl li [data-a="dn"][aria-pressed="true"]').count() > 0, '"סמן שעשיתי" did not mark the exam');
  });

  await step('בגרויות: הורדה', async () => {
    const dlP = page.waitForEvent('download', { timeout: 20000 });
    await tap('.exl li [data-a="dl"]', { after: 300 });
    const d = await dlP; const f = join(OUT, 'download.pdf'); await d.saveAs(f);
    const head = (await readFile(f)).subarray(0, 5).toString();
    check(head === '%PDF-', 'the downloaded exam is not a PDF file');
    await wait(400);
  });

  await step('בגרויות: בדוק אותי', async () => {
    // LanguageTool's terms forbid automated requests: the recording answers for it instead of calling the real service
    const TXT = 'I think every student should do sport. It make us healthy and I dont feel tired.';
    await page.route('https://api.languagetool.org/**', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ matches: [
      { offset: TXT.indexOf('make'), length: 4, message: 'After ‘it’, use the third-person verb form “makes”.', replacements: [{ value: 'makes' }], rule: { issueType: 'grammar' } },
      { offset: TXT.indexOf('dont'), length: 4, message: 'Possible spelling mistake found.', replacements: [{ value: "don't" }], rule: { issueType: 'misspelling' } }] }) }));
    await caption('6 · בדוק אותי', 'כתבתם קטע כתיבה? לוחצים "📝 בדוק אותי"', 1800);
    await tap('.exl li [data-a="ck"]');
    await tap(byText('.chk [data-pp]', 'קטע כתיבה'), { after: 500 });
    await caption('6 · בדוק אותי', 'בדיקה חינמית, או בדיקה מלאה עם AI', 1200);
    await tap('.chk #goFree', { after: 400 });
    await typeIn('.chk #fwT', TXT, 18);
    await tap('.chk #fwGo');
    await app.locator('.chk #srOut').waitFor({ state: 'visible', timeout: 15000 });
    check(await app.locator('.chk .qs li').count() >= 3, 'the free check did not show the length and grammar results');
    await caption('6 · בדוק אותי', 'מקבלים ספירת מילים, טעויות עם תיקון, ומחוון לציון משוער', 2600);
    await app.locator('.chk .box').evaluate(b => b.scrollBy({ top: 420, behavior: 'smooth' }));
    await wait(700);
    await page.unroute('https://api.languagetool.org/**');
  });

  await step('בדוק אותי: בכל AI', async () => {
    await tap('.chk #ckback', { after: 400 });
    check(await app.locator('.chk #goAny').count() > 0, 'the option "בדיקה חינמית בכל AI" is missing');
    await tap('.chk #goAny', { after: 500 });
    await caption('6 · בדוק אותי', 'או בחינם בכל AI: מעתיקים בקשה מוכנה ומדביקים בצ\'אט', 300);
    await tap('.chk #anyCopy', { after: 900 });
    check(await app.locator('.chk #anyMsg').innerText() !== '', 'copying the prompt showed no message');
    await app.locator('.chk .box').evaluate(b => b.scrollBy({ top: 300, behavior: 'smooth' }));
    await wait(1500);
    await tap('.chk #ckx', { after: 500 });
  });

  await step('התקנה באפליקציה', async () => {
    await app.evaluate(() => window.scrollTo({ top: 0 }));
    await tap('#instB', { after: 400 });
    await tap('.instD [data-it="ios"]', { after: 300 });
    await caption('7 · התקנה', 'מתקינים כאפליקציה בטלפון, והיא עובדת גם בלי אינטרנט', 600);
    await app.locator('.instD .box').evaluate(b => b.scrollBy({ top: 260, behavior: 'smooth' }));
    await wait(1700);
    await tap('.instD #ix', { after: 400 });
  });

  await step('סיום', async () => {
    await caption('זהו!', 'הכל נשמר רק בדפדפן שלכם. בהצלחה בבגרות! ✨', 2800);
  });

  { const left = MIN_CAP * SLOW - (Date.now() - capAt); if (left > 0) await new Promise(r => setTimeout(r, left)); }
  capLog[capLog.length - 1].secs = (Date.now() - capAt) / 1000;
  const short = capLog.filter(c => c.secs < MIN_CAP * SLOW / 1000 - 0.05);
  console.log(`  captions: ${capLog.length}, shortest on screen ${Math.min(...capLog.map(c => c.secs)).toFixed(1)}s`);
  check(!short.length, `a caption was on screen for less than ${MIN_CAP / 1000}s: "${short[0] && short[0].text}"`);
  check(!errors.length, `the page reported an error: ${errors[0]}`);
  const secs = (Date.now() - t0) / 1000;
  const video = page.video(); await ctx.close(); const webm = await video.path();
  await browser.close(); srv.close();

  await step('המרה ל-MP4', async () => {
    const tmp = join(OUT, 'tutorial.mp4');
    await new Promise((res, rej) => execFile(ffmpegPath, ['-y', '-i', webm, '-vf', 'fps=24',
      '-c:v', 'libx264', '-preset', 'slow', '-crf', '26', '-tune', 'stillimage', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', tmp],
      { maxBuffer: 1 << 26 }, (e, _o, err) => e ? rej(new Error('ffmpeg: ' + String(err).slice(-300))) : res()));
    const mb = (await stat(tmp)).size / 1048576;
    console.log(`  length ≈ ${secs.toFixed(0)}s, size ${mb.toFixed(2)} MB`);
    check(secs >= MIN_SEC * SLOW && secs <= MAX_SEC, `the video is ${secs.toFixed(0)}s long; expected ${MIN_SEC}–${MAX_SEC}s`);
    check(mb > 0.1 && mb <= MAX_MB, `the video is ${mb.toFixed(1)} MB; expected up to ${MAX_MB} MB`);
    await rename(tmp, FINAL);
    await writeFile(join(OUT, 'stats.json'), JSON.stringify({ seconds: Math.round(secs), mb: +mb.toFixed(2) }));
  });
  console.log(`✓ video/tutorial.mp4 is ready`);
}
main().catch(fail);
