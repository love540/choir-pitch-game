/* 합창단 청음 연습 · 자동 테스트
 *
 * 실행: node tests/run.js
 * 필요: Playwright와 Chromium (npm i -D playwright && npx playwright install chromium)
 *
 * local.html을 휴대폰 크기 브라우저로 열어 실제로 문제를 풀어 본다.
 * - 정답은 앱이 테스트용으로 내놓는 window.ChoirPitch.question()으로 알아내 누른다.
 * - 박자는 소리가 예약된 시각에 맞춰 버튼을 누르고, 첫 음 잡기는 가짜 마이크로 노래한다.
 */
const path = require('path');
const { chromium, devices } = require('playwright');

const PAGE = 'file://' + path.resolve(__dirname, '..', 'local.html');
const STORE = 'choir-pitch-game:v1';
const WHITE = [60, 62, 64, 65, 67, 69, 71, 72];
const BLACK = [61, 63, 66, 68, 70];
const CHORD_NAMES = { maj: '장3화음', min: '단3화음', dim: '감3화음', aug: '증3화음' };

let failed = 0;
const results = [];
function check(name, cond, detail = '') {
  results.push(`${cond ? '  ok ' : 'FAIL '} ${name}${detail ? ` — ${detail}` : ''}`);
  if (!cond) failed++;
}

// 테스트마다 새 브라우저 창(빈 기록에서 시작, 필요하면 기록을 미리 넣음)
async function openApp(browser, { store = null, fakeMic = false } = {}) {
  const ctx = await browser.newContext({ ...devices['iPhone 13'] });
  await ctx.addInitScript(([key, value, mic]) => {
    if (value && !sessionStorage.getItem('seeded')) { localStorage.setItem(key, value); sessionStorage.setItem('seeded', '1'); }
    window.confirm = () => true;
    // 소리 시각을 읽으려고 오디오 컨텍스트를 붙잡아 둠
    const AC = window.AudioContext;
    window.AudioContext = function (...a) { const c = new AC(...a); window.__ctx = c; return c; };
    window.AudioContext.prototype = AC.prototype;
    if (mic) {
      navigator.mediaDevices.getUserMedia = async () => {
        const ac = new AC();
        const o = ac.createOscillator(); o.type = 'sawtooth';
        const lp = ac.createBiquadFilter(); lp.frequency.value = 2500;
        const g = ac.createGain(); g.gain.value = 0;
        const dst = ac.createMediaStreamDestination();
        o.connect(lp); lp.connect(g); g.connect(dst); o.start();
        window.__sing = (f, vol) => { o.frequency.value = f; g.gain.value = vol; };
        return dst.stream;
      };
    }
  }, [STORE, store ? JSON.stringify(store) : null, fakeMic]);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/fonts\.g|ERR_|net::/.test(m.text())) errors.push(m.text()); });
  await page.goto(PAGE);
  await page.waitForTimeout(300);
  return { ctx, page, errors };
}

const question = (page) => page.evaluate(() => {
  const q = window.ChoirPitch.question();
  return JSON.parse(JSON.stringify({ kind: q.kind, notes: q.notes, quality: q.quality, target: q.target, onsets: q.onsets, time: q.time, chordSing: !!q.chordSing }));
});

async function pressKey(page, midi) {
  const wi = WHITE.indexOf(midi);
  const sel = wi >= 0 ? `#keyboard .key.white >> nth=${wi}` : `#keyboard .key.black >> nth=${BLACK.indexOf(midi)}`;
  await page.locator(sel).dispatchEvent('pointerdown');
}

// 박자: 소리가 예약된 시각에 맞춰 버튼을 누름 (latency 0으로 맞춰 둔 상태)
async function tapRhythm(page, q, mode = 'exact') {
  if (!q.time) { await page.waitForFunction(() => window.ChoirPitch.question().time, null, { timeout: 5000 }); q = await question(page); }
  let targets = q.onsets.map((o) => q.time.play + o * q.time.s16);
  if (mode === 'skip') targets = targets.slice(1);
  await page.evaluate(async (ts) => {
    const pad = document.getElementById('tap-pad');
    for (const T of ts) {
      while (window.__ctx.currentTime < T) await new Promise((r) => setTimeout(r, 1));
      pad.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    }
  }, targets);
}

// 지금 화면의 문제를 맞히거나(right) 틀림(wrong)
async function answer(page, right = true) {
  const q = await question(page);
  if (q.kind === 'rhythm') { await tapRhythm(page, q, right ? 'exact' : 'skip'); }
  else if (q.kind === 'quality') {
    const want = CHORD_NAMES[q.quality];
    const names = await page.$$eval('#choices .choice-name', (els) => els.map((e) => e.textContent));
    const idx = right ? names.indexOf(want) : names.findIndex((n) => n !== want);
    await page.locator(`#choices .choice >> nth=${idx}`).click();
    await page.click('#btn-check');
  } else {
    const notes = q.kind === 'voice' ? [q.target] : q.notes;
    for (const m of notes) await pressKey(page, right ? m : (m === 60 ? 62 : 60));
    await page.click('#btn-check');
  }
  await page.waitForFunction(() => !document.getElementById('result').hidden, null, { timeout: 20000 });
  return q.kind;
}

(async () => {
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });

  // 1. 오늘 화면
  {
    const { ctx, page, errors } = await openApp(browser);
    check('처음 열면 오늘 화면', await page.isVisible('#screen-today'));
    check('아래 메뉴 보임', await page.isVisible('#tabs'));
    check('주간 목표 0 / 4회', (await page.textContent('#week-count')).includes('0 / 4'));
    const mix = await page.$$eval('#hero-mix li', (els) => els.map((e) => Number(e.textContent.replace(/\D/g, ''))));
    check('5분 연습 구성이 10문제', mix.reduce((a, b) => a + b, 0) === 10, mix.join('+'));
    check('연습 길 미리보기: 지금 위치 = 음정 기초 1', (await page.textContent('#today-unit')).includes('음정 기초') && await page.isVisible('#today-trail .stop.now'));
    check('기록 없을 때 실력 칸은 –', (await page.$$eval('#today-skills em', (e) => e.map((x) => x.textContent))).every((t) => t === '–'));
    check('가로 넘침 없음(오늘)', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    check('오류 없음(오늘)', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // 2. 5분 연습: 10문제 모두 맞힘 → 축하 화면, 주간 기록, 실력
  {
    const { ctx, page, errors } = await openApp(browser, { store: { games: {}, sfx: false, latency: 0 } });
    await page.click('#btn-session');
    check('5분 연습 시작: 진행 막대 보임, 아래 메뉴 숨김', await page.isVisible('#session-bar') && !(await page.isVisible('#tabs')));
    const kinds = [];
    for (let i = 0; i < 10; i++) {
      kinds.push(await answer(page, true));
      const title = await page.textContent('#result-title');
      if (title !== '정답이에요') check(`5분 연습 ${i + 1}번 정답 처리`, false, `${kinds[i]}: ${title} / ${await page.textContent('#feedback')}`);
      await page.click('#btn-next');
      await page.waitForTimeout(80);
    }
    check('문제 종류가 섞여 나옴', new Set(kinds).size >= 3, kinds.join(','));
    check('같은 종류가 연달아 몰리지 않음', kinds.every((k, i) => i < 2 || !(k === kinds[i - 1] && k === kinds[i - 2])), kinds.join(','));
    await page.waitForSelector('#screen-done:not([hidden])');
    await page.waitForTimeout(1500);
    check('축하 화면 점수 10', (await page.textContent('#done-score')) === '10');
    check('정확도 100%', (await page.textContent('#done-acc')) === '100%');
    check('이번 주 1 / 4회', (await page.textContent('#done-goal')).includes('1 / 4'));
    check('실력 변화 표시', (await page.$$('#done-ups .up')).length >= 3);
    await page.click('#done-ok');
    check('확인 → 오늘 화면', await page.isVisible('#screen-today'));
    check('오늘 화면에 주간 기록 반영', (await page.textContent('#week-count')).includes('1 / 4'));
    const skills = await page.$$eval('#today-skills em', (e) => e.map((x) => x.textContent));
    check('실력 기록(음정·화음·박자 100)', skills.slice(0, 3).every((t) => t === '100'), skills.join(','));
    check('오류 없음(5분 연습)', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // 3. 5분 연습: 틀리면 결과 알림, 그만두면 기록 안 됨
  {
    const { ctx, page, errors } = await openApp(browser, { store: { games: {}, sfx: false, latency: 0 } });
    await page.click('#btn-session');
    await answer(page, false);
    const cls = await page.getAttribute('#action-bar', 'class');
    check('틀리면 주황/빨강 결과 알림', /warn|bad/.test(cls) && (await page.textContent('#result-title')) !== '정답이에요', cls);
    check('진행 막대 첫 칸 = 틀림 표시', (await page.getAttribute('#steps i >> nth=0', 'class')) === 'miss');
    await page.click('#btn-quit');
    check('그만두면 오늘 화면', await page.isVisible('#screen-today'));
    check('그만둔 연습은 주간 기록에 안 들어감', (await page.textContent('#week-count')).includes('0 / 4'));
    check('오류 없음(오답)', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // 4. 연습 길
  {
    const { ctx, page, errors } = await openApp(browser);
    await page.click('#tabs button[data-tab="path"]');
    check('연습 길 화면', await page.isVisible('#screen-path'));
    check('단원 10개', (await page.$$('#path-full .unit')).length === 10);
    check('지금 위치 하나', (await page.$$('#path-full .stop.now')).length === 1);
    await page.click('#path-full .stop.now .dot');
    check('정거장 누르면 그 단계 시작', (await page.textContent('#stage-title')).includes('1단계'));
    check('돌아가기 버튼 = 연습 길', (await page.textContent('#btn-menu')).includes('연습 길'));
    await page.click('#btn-menu');
    check('← 누르면 연습 길로', await page.isVisible('#screen-path'));
    check('오류 없음(연습 길)', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // 5. 자유 연습: 네 게임
  {
    const { ctx, page, errors } = await openApp(browser, { store: { games: { pitch: { unlocked: 6, best: {} }, chord: { unlocked: 9, best: {} }, rhythm: { unlocked: 6, best: {} }, firstnote: { unlocked: 6, best: {} } }, sfx: false, latency: 0 }, fakeMic: true });
    await page.click('#tabs button[data-tab="practice"]');
    check('자유 연습 화면, 게임 6개', await page.isVisible('#screen-menu') && (await page.$$('.game-block')).length === 6);
    const start = async (gi, si) => {
      await page.evaluate(([gi, si]) => document.querySelectorAll('.game-block')[gi].querySelectorAll('.stage-btn')[si].click(), [gi, si]);
      await page.waitForTimeout(150);
    };
    // 기준음 4단계(두 음, 반음 포함)
    await start(0, 3);
    await page.click('#btn-replay');
    await answer(page, true);
    check('기준음 4단계 정답', (await page.textContent('#result-title')) === '정답이에요');
    await page.click('#btn-menu');
    // 화음 3단계(장·단·감·증), 6단계(가운데 음)
    for (const si of [2, 5]) {
      await start(1, si);
      await page.click('#btn-replay');
      await answer(page, true);
      check(`화음 ${si + 1}단계 정답`, (await page.textContent('#result-title')) === '정답이에요');
      await page.click('#btn-menu');
    }
    // 박자 6단계(두 마디), 정확히 / 한 박 빼기
    await start(2, 5);
    await page.click('#btn-replay');
    await answer(page, true);
    check('박자 6단계 정확히 → 정답', (await page.textContent('#result-title')) === '정답이에요', await page.textContent('#feedback'));
    await page.click('#btn-next');
    await answer(page, false);
    check('박자 한 박 빼면 "놓친 박"', (await page.textContent('#feedback')).includes('놓친 박'));
    await page.click('#btn-menu');
    // 첫 음 잡기 1단계: 정확히 / +80센트
    await start(3, 0);
    for (const [cents, want] of [[0, '정답이에요'], [80, '아깝네요']]) {
      await page.click('#btn-sing');
      await page.waitForFunction(() => document.getElementById('sing-status').classList.contains('live'), null, { timeout: 15000 });
      const q = await question(page);
      await page.evaluate(([f]) => window.__sing(f, 0.3), [440 * Math.pow(2, (q.target - 69) / 12) * Math.pow(2, cents / 1200)]);
      await page.waitForFunction(() => !document.getElementById('result').hidden, null, { timeout: 15000 });
      await page.evaluate(() => window.__sing(100, 0));
      check(`첫 음 ${cents ? '+80센트' : '정확히'} → ${want}`, (await page.textContent('#result-title')) === want, await page.textContent('#feedback'));
      if (!cents) await page.click('#btn-next');
    }
    await page.click('#btn-menu');
    check('가로 넘침 없음(자유 연습)', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    check('오류 없음(자유 연습)', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // 7. 화면 점검 (가장 좁은 320px): 원이 찌그러지지 않는지, 12px보다 작은 글자, 흰 글자 대비
  {
    const ctx = await browser.newContext({ viewport: { width: 320, height: 568 }, isMobile: true, hasTouch: true });
    await ctx.addInitScript(([key, value]) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem(key, value); sessionStorage.setItem('seeded', '1'); } window.confirm = () => true;
      const AC = window.AudioContext; window.AudioContext = function (...a) { const c = new AC(...a); window.__ctx = c; return c; }; window.AudioContext.prototype = AC.prototype; },
      [STORE, JSON.stringify({ games: { pitch: { unlocked: 3, best: { 1: 9 } }, chord: { unlocked: 2, best: {} } }, sfx: false, latency: 0, skills: { pitch: { s: 72, n: 9 }, chord: { s: 40, n: 9 }, rhythm: { s: null, n: 0 }, sing: { s: null, n: 0 } }, sessions: [] })]);
    const page = await ctx.newPage();
    await page.goto(PAGE);
    await page.waitForTimeout(300);
    const look = () => page.evaluate(() => {
      const bad = [];
      const shown = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; };
      document.querySelectorAll('body *').forEach((el) => {
        if (!shown(el) || el.closest('svg')) return;
        const cs = getComputedStyle(el); const r = el.getBoundingClientRect();
        if (cs.borderRadius === '50%' && Math.abs(r.width - r.height) > 0.75) bad.push(`원이 찌그러짐 ${el.className} ${r.width.toFixed(1)}×${r.height.toFixed(1)}`);
        const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
        if (own && parseFloat(cs.fontSize) < 12) bad.push(`작은 글자 ${cs.fontSize} "${el.textContent.trim().slice(0, 12)}"`);
      });
      if (document.documentElement.scrollWidth > innerWidth) bad.push('가로 넘침');
      return [...new Set(bad)];
    });
    const screens = [];
    screens.push(['오늘', await look()]);
    await page.click('#tabs button[data-tab="path"]'); await page.waitForTimeout(200); screens.push(['연습 길', await look()]);
    await page.click('#tabs button[data-tab="practice"]'); screens.push(['자유 연습', await look()]);
    await page.evaluate(() => document.querySelectorAll('.game-block')[0].querySelectorAll('.stage-btn')[2].click());
    await page.waitForTimeout(200); screens.push(['기준음 문제', await look()]);
    await page.click('#btn-menu');
    await page.click('#tabs button[data-tab="today"]');
    await page.click('#btn-session');
    for (let i = 0; i < 10; i++) { await answer(page, i % 3 !== 0); if (i === 0) screens.push(['결과 알림', await look()]); await page.click('#btn-next'); await page.waitForTimeout(60); }
    await page.waitForSelector('#screen-done:not([hidden])'); await page.waitForTimeout(1300);
    screens.push(['축하 화면', await look()]);
    for (const [name, bad] of screens) check(`화면 점검 320px · ${name}`, bad.length === 0, bad.join(' | '));
    // 흰 글자를 얹는 토마토 버튼 대비 4.5:1 이상
    const ratio = await page.evaluate(() => {
      const lum = (c) => c.match(/\d+/g).slice(0, 3).map(Number).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
      const bg = lum(getComputedStyle(document.getElementById('done-ok')).backgroundColor);
      return (1.05) / (bg + 0.05);
    });
    check('토마토 버튼 위 흰 글자 대비 4.5:1 이상', ratio >= 4.5, ratio.toFixed(2));
    await ctx.close();
  }

  // 8. 악보 게임: 성부 고르기, 받아쓰기·리듬·틀린 음, 계명창·내 파트 부르기(가짜 마이크)
  {
    const open = { pitch: { unlocked: 6, best: {} }, read: { unlocked: 6, best: {} }, score: { unlocked: 6, best: {} } };
    const { ctx, page, errors } = await openApp(browser, { store: { games: open, sfx: false, latency: 0 }, fakeMic: true });
    check('오늘 화면에 "내 성부" 고르기', (await page.textContent('#today-part')).includes('성부를 골라 주세요'));
    await page.click('#tabs button[data-tab="practice"]');
    const start = async (title, si) => {
      await page.evaluate(([title, si]) => {
        const block = [...document.querySelectorAll('.game-block')].find((x) => x.querySelector('h2').textContent === title);
        block.querySelectorAll('.stage-btn')[si].click();
      }, [title, si]);
      await page.waitForTimeout(200);
    };
    const sq = () => page.evaluate(() => { const q = window.ChoirPitch.question(); return { a: q.a, b: q.b, ans: q.ans, wrong: q.wrong, pick: q.pick }; });

    await start('악보로 듣기', 0);
    check('성부를 안 골랐으면 성부 고르기 화면', await page.isVisible('#screen-part'));
    await page.click('.part-opt[data-p="T2"]');
    check('성부 고르면 바로 그 단계 시작', await page.isVisible('#screen-game') && (await page.textContent('#stage-title')).includes('음정 받아쓰기'));
    check('악보가 보이고 건반은 숨김', await page.isVisible('#score-box svg') && !(await page.isVisible('#keyboard')));
    // 음정 받아쓰기: ▲▼로 정답 자리에
    let q = await sq();
    check('고르기 전에는 확인 버튼 꺼짐', await page.isDisabled('#btn-check'));
    const steps = q.b - q.a;
    for (let k = 0; k < Math.abs(steps); k++) await page.click(steps > 0 ? '#sc-up' : '#sc-down');
    await page.click('#btn-check');
    check('음정 받아쓰기 정답', (await page.textContent('#result-title')) === '정답이에요', await page.textContent('#feedback'));
    await page.click('#btn-next');
    q = await sq();
    await page.click('#sc-sheet svg', { position: { x: 40, y: 40 } }); // 오선을 눌러 놓기
    let picked = (await sq()).pick;
    check('오선을 누르면 음표가 놓임', picked != null, String(picked));
    if (picked === q.b) await page.click('#sc-down');
    await page.click('#btn-check');
    check('다른 자리면 오답과 정답 표시', (await page.textContent('#result-title')) !== '정답이에요' && (await page.textContent('#feedback')).startsWith('정답:'));
    await page.click('#btn-menu');
    // 리듬 받아쓰기
    await start('악보로 듣기', 3);
    await page.click('#btn-replay');
    q = await sq();
    await page.click(`.sc-opt >> nth=${q.ans}`);
    await page.click('#btn-check');
    check('리듬 받아쓰기 정답', (await page.textContent('#result-title')) === '정답이에요');
    await page.click('#btn-menu');
    // 틀린 음 찾기
    await start('악보로 듣기', 5);
    q = await sq();
    await page.click(`#sc-chips .chip >> nth=${q.wrong}`);
    await page.click('#btn-check');
    check('틀린 음 찾기 정답', (await page.textContent('#result-title')) === '정답이에요');
    check('채점 뒤 비교 듣기 버튼', await page.isVisible('#sc-orig') && await page.isVisible('#sc-heard'));
    await page.click('#btn-menu');
    // 부르기: 악보대로 따라 부름(wrong 번째 음만 80센트 높게)
    const sing = (wrong) => page.evaluate((wrong) => new Promise((done) => {
      const q = window.ChoirPitch.question();
      const tick = () => {
        if (!window.__sing || q.songAt == null) return setTimeout(tick, 15);
        const t = window.__ctx.currentTime - q.songAt - q.lat;
        const i = q.notes.findIndex((n) => t >= n.t0 + 0.04 && t < n.t1 - 0.03);
        if (i >= 0) window.__sing(440 * Math.pow(2, (q.notes[i].m + (i === wrong ? 0.8 : 0) - 69) / 12), 0.3); else window.__sing(200, 0);
        if (!document.getElementById('result').hidden || t > q.total + 1) { window.__sing(200, 0); return done(); }
        setTimeout(tick, 10);
      };
      tick();
    }), wrong);
    const waitResult = () => page.waitForFunction(() => !document.getElementById('result').hidden, null, { timeout: 25000 });
    await start('악보 보고 부르기', 1);
    check('부르기: 악보 보기·노래방 보기 전환', (await page.$$('.sc-views .chip')).length === 2);
    await page.click('#sc-go');
    await sing(-1);
    await waitResult();
    check('계명창 악보대로 부르면 통과', (await page.textContent('#result-title')) === '통과!', await page.textContent('#feedback'));
    check('음정 정확률 표시', (await page.textContent('#sc-acc')).endsWith('%'), await page.textContent('#sc-acc'));
    check('목소리 선이 악보 위에 그려짐', (await page.$$('#sc-sheet svg g.live path')).length >= 5);
    await page.click('.sc-views .chip >> nth=1');
    check('노래방 보기로 바꾸면 음정 막대', (await page.$$('#sc-sheet svg rect[rx]')).length >= 7);
    await page.click('.sc-views .chip >> nth=0');
    await page.click('#btn-menu');
    await start('악보 보고 부르기', 5);
    await page.click('#sc-go');
    await sing(2);
    await waitResult();
    check('도전 단계: 한 음 틀리면 탈락', (await page.textContent('#feedback')).startsWith('탈락') && (await page.textContent('#result-title')) !== '통과!', await page.textContent('#feedback'));
    await page.click('#btn-menu');
    await start('악보 보고 부르기', 3);
    check('화음 속 내 파트: 내 성부 안내', (await page.textContent('#sc-status')).includes('테너 2'));
    await page.click('#sc-go');
    await sing(-1);
    await waitResult();
    check('내 파트를 맞게 부르면 통과', (await page.textContent('#result-title')) === '통과!', await page.textContent('#feedback'));
    check('채점 뒤 "네 성부 함께 듣기"', (await page.textContent('#btn-replay')) === '네 성부 함께 듣기' && await page.isVisible('#btn-replay'));
    await page.click('#btn-menu');
    check('자유 연습에 내 성부 표시', (await page.textContent('#game-list .part-btn')).includes('테너 2'));
    check('가로 넘침 없음(악보 게임)', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    check('오류 없음(악보 게임)', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // 6. 예전 기록 옮기기 (기준음 청음만 있던 첫 버전 형식)
  {
    const { ctx, page } = await openApp(browser, { store: { unlocked: 3, best: { 1: 9, 2: 8 }, sfx: true } });
    await page.click('#tabs button[data-tab="practice"]');
    const metas = await page.$$eval('.game-block:first-child .stage-btn', (bs) => bs.map((b) => (b.disabled ? 'L' : 'O')));
    check('예전 기록: 기준음 3단계까지 열림', metas.slice(0, 4).join('') === 'OOOL', metas.join(''));
    await ctx.close();
  }

  await browser.close();
  console.log(results.join('\n'));
  console.log(failed ? `\n${failed}개 실패` : `\n모두 통과 (${results.length}개)`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
