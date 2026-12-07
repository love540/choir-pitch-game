/* 합창단 청음 연습 · 악보 게임
 * 오선(VexFlow, Bravura 악보 글꼴) 위에서 듣고, 고르고, 부른다.
 * - 음정 받아쓰기(dict): 들은 둘째 음을 오선에 놓기
 * - 리듬 받아쓰기(rdict): 들은 리듬의 악보 고르기
 * - 틀린 음 찾기(diff): 악보와 다르게 연주된 음 찾기
 * - 계명창(solfa), 화음 속 내 파트(mypart): 마이크로 부르면 악보 위(라이브 악보)나
 *   흐르는 음정 막대(노래방 보기)에 내 목소리 선이 실시간으로 그려지고, 음표마다 채점한다.
 * game.js가 ChoirScore(core)를 불러 쓴다. 소리·마이크·진행 기록은 core가 맡는다.
 */
(function () {
  'use strict';

  window.ChoirScore = function (core) {
    const V = window.Vex && window.Vex.Flow;
    const $ = (s) => document.querySelector(s);
    const NS = 'http://www.w3.org/2000/svg';
    const INK = '#1f2a44', MUTE = '#a3a9b7', MINT = '#2ec4b6', MINT_D = '#137a70', AMBER = '#f08c00', AMBER_D = '#a35b00', TOM = '#d23f24', NAVY = '#3a4560';
    const FONT = 'Noto Sans KR, -apple-system, sans-serif';
    const KEYS = ['c', 'c#', 'd', 'd#', 'e', 'f', 'f#', 'g', 'g#', 'a', 'a#', 'b'];
    const SOL = ['도', '도♯', '레', '레♯', '미', '파', '파♯', '솔', '솔♯', '라', '라♯', '시'];
    const SCALE = [0, 2, 4, 5, 7, 9, 11];
    const BEATS = { q: 1, 8: 0.5, h: 2, w: 4, qd: 1.5, qr: 1, '8r': 0.5 };
    const pick = (a) => a[Math.floor(Math.random() * a.length)];
    const reduceMotion = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    // ---------- 성부 ----------
    // clef: 보이는 음자리표, shift: 악보에 적는 음 = 실제 음 + shift (테너는 한 옥타브 위에 적고 '8'을 붙임)
    const PARTS = {
      S: { name: '소프라노', set: 'SATB', clef: 'treble', shift: 0, tonic: 60, range: '도4 ~ 솔5', clefName: '높은음자리표' },
      A: { name: '알토', set: 'SATB', clef: 'treble', shift: 0, tonic: 60, range: '솔3 ~ 도5', clefName: '높은음자리표' },
      T1: { name: '테너 1', set: 'TTBB', clef: 'treble8', shift: 12, tonic: 48, range: '레3 ~ 솔4', clefName: '8 붙은 높은음자리표' },
      T2: { name: '테너 2', set: 'TTBB', clef: 'treble8', shift: 12, tonic: 48, range: '도3 ~ 파4', clefName: '8 붙은 높은음자리표' },
      Bar: { name: '바리톤', set: 'TTBB', clef: 'bass', shift: 0, tonic: 48, range: '솔2 ~ 레4', clefName: '낮은음자리표' },
      B: { name: '베이스', set: 'TTBB', clef: 'bass', shift: 0, tonic: 48, range: '미2 ~ 도4', clefName: '낮은음자리표' },
    };
    const partOf = () => PARTS[core.part()] || PARTS.S;
    const vfClef = (c) => (c === 'bass' ? 'bass' : 'treble');
    const degMidi = (tonic, d) => tonic + 12 * Math.floor(d / 7) + SCALE[((d % 7) + 7) % 7];
    const solName = (m) => SOL[((Math.round(m) % 12) + 12) % 12];

    // 오선 위 높이: 음 하나를 '몇 번째 자리(선·칸)'인지로 바꿈. 반음은 그 사이.
    const STEP = [0, 0.5, 1, 1.5, 2, 3, 3.5, 4, 4.5, 5, 5.5, 6, 7];
    const stepsOf = (m) => { const o = Math.floor(m / 12) - 1, pc = m - (o + 1) * 12, i = Math.floor(pc); return o * 7 + STEP[i] + (STEP[i + 1] - STEP[i]) * (pc - i); };
    const BOTTOM = { treble: 30, bass: 18 }; // 맨 아래 줄: 미4, 솔2
    const yOf = (stave, clef, written) => stave.getYForNote(1) - (stepsOf(written) - BOTTOM[vfClef(clef)]) * stave.getSpacingBetweenLines() / 2;
    const keyOf = (m) => `${KEYS[m % 12]}/${Math.floor(m / 12) - 1}`;

    const add = (parent, tag, attrs, text) => {
      const e = document.createElementNS(NS, tag);
      Object.entries(attrs).forEach(([k, v]) => e.setAttribute(k, v));
      if (text != null) e.textContent = text;
      parent.appendChild(e);
      return e;
    };
    const label = (parent, x, y, text, { size = 13, weight = 700, fill = INK, anchor = 'middle' } = {}) =>
      add(parent, 'text', { x, y, 'text-anchor': anchor, 'font-size': size, 'font-weight': weight, 'font-family': FONT, fill }, text);

    // VexFlow 그림판: 칸 폭에 맞춰 늘고 줄게
    function surface(el, W, H, aria) {
      el.innerHTML = '';
      const r = new V.Renderer(el, V.Renderer.Backends.SVG);
      r.resize(W, H);
      const c = r.getContext();
      const svg = c.svg;
      svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
      svg.removeAttribute('width'); svg.removeAttribute('height');
      svg.style.width = '100%'; svg.style.height = 'auto'; svg.style.display = 'block';
      svg.setAttribute('role', 'img');
      if (aria) svg.setAttribute('aria-label', aria);
      el.style.width = ''; el.style.height = '';
      c.setFillStyle(INK); c.setStrokeStyle(INK);
      return c;
    }
    function staveClef(st, clef, withTime = true) {
      if (clef === 'treble8') st.addClef('treble', 'default', '8vb'); else st.addClef(vfClef(clef));
      if (withTime) st.addTimeSignature('4/4');
      return st;
    }
    function vfNote(written, dur, { clef = 'treble', color = INK, stem } = {}) {
      const base = dur === 'qd' ? 'q' : dur;
      const n = new V.StaveNote({ keys: [keyOf(written)], duration: base, clef: vfClef(clef), ...(stem ? { stem_direction: stem } : { auto_stem: true }) });
      if (KEYS[written % 12].includes('#')) n.addModifier(new V.Accidental('#'), 0);
      if (dur === 'qd') V.Dot.buildAndAttach([n], { all: true });
      n.setStyle({ fillStyle: color, strokeStyle: color });
      return n;
    }
    const headX = (n) => (n.getNoteHeadBeginX() + n.getNoteHeadEndX()) / 2;
    const noScore = (el) => { el.innerHTML = '<p class="score-fail">악보 그림을 불러오지 못했어요. 페이지를 새로 고쳐 주세요.</p>'; };

    // ---------- 선율 악보 (두 마디) ----------
    // notes: [{ m: 실제 음, dur, label }], colors: 음표 색
    function drawMelody(el, notes, { colors = [], labels = true, aria = '', sub = null, tall = false } = {}) {
      const p = partOf();
      const W = 360, H = sub || tall ? 178 : 156;
      const c = surface(el, W, H, aria);
      const s1 = staveClef(new V.Stave(4, 18, 200), p.clef);
      const s2 = new V.Stave(204, 18, 152);
      s2.setEndBarType(V.Barline.type.END);
      s1.setContext(c).draw(); s2.setContext(c).draw();
      let beats = 0, cut = notes.length;
      for (let i = 0; i < notes.length; i++) { if (beats >= 4) { cut = i; break; } beats += BEATS[notes[i].dur]; }
      const vf = notes.map((n, i) => vfNote(n.m + p.shift, n.dur, { clef: p.clef, color: colors[i] || INK }));
      V.Formatter.FormatAndDraw(c, s1, vf.slice(0, cut));
      V.Formatter.FormatAndDraw(c, s2, vf.slice(cut));
      const ly = s1.getYForLine(4) + 42;
      const g = add(c.svg, 'g', {});
      if (labels) notes.forEach((n, i) => label(g, headX(vf[i]), ly, n.label || solName(n.m), { size: 15, fill: colors[i] === MUTE ? MUTE : INK }));
      if (sub) notes.forEach((n, i) => { if (sub[i]) label(g, headX(vf[i]), ly + 19, sub[i].text, { size: 13, fill: sub[i].fill }); });
      const endX = s2.getX() + s2.getWidth() - 8;
      const stOf = (i) => (i < cut ? s1 : s2);
      return {
        c, svg: c.svg, W, H, vf, ly, endX, top: 8, bottom: ly - 16,
        heads: vf.map(headX),
        spans: vf.map((n, i) => [n.getNoteHeadEndX() + 3, i + 1 < vf.length ? vf[i + 1].getNoteHeadBeginX() - 5 : endX]),
        yAt: (i, m) => yOf(stOf(i), p.clef, m + p.shift),
      };
    }

    // ---------- 네 성부 큰보표 ----------
    const LAYOUT = {
      SATB: { S: [0, 1], A: [0, -1], T: [1, 1], B: [1, -1] }, // [보표(0 위, 1 아래), 기둥 방향]
      TTBB: { T1: [0, 1], T2: [0, -1], Bar: [1, 1], B: [1, -1] },
    };
    function drawChorale(el, q, { result = null, aria = '' } = {}) {
      const set = q.set, lay = LAYOUT[set], topClef = set === 'SATB' ? 'treble' : 'treble8';
      const shiftOf = (v) => (set === 'TTBB' && lay[v][0] === 0 ? 12 : 0);
      const clefOf = (v) => (lay[v][0] === 0 ? topClef : 'bass');
      const W = 360, H = 250;
      const c = surface(el, W, H, aria);
      // 마디 나누기: 4박씩
      const bars = [];
      let cur = [], beats = 0;
      q.chords.forEach((ch, i) => { cur.push(i); beats += ch.beats; if (beats >= 4) { bars.push(cur); cur = []; beats = 0; } });
      if (cur.length) bars.push(cur);
      const left = 30, extra = 64, avail = W - left - 6;
      const base = (avail - extra) / bars.length;
      let x = left;
      const heads = [], staves = [];
      bars.forEach((idx, b) => {
        const w = base + (b === 0 ? extra : 0);
        const ts = new V.Stave(x, 8, w), bs = new V.Stave(x, 118, w);
        if (b === 0) { staveClef(ts, topClef); staveClef(bs, 'bass'); }
        if (b === bars.length - 1) { ts.setEndBarType(V.Barline.type.END); bs.setEndBarType(V.Barline.type.END); }
        ts.setContext(c).draw(); bs.setContext(c).draw();
        if (b === 0) {
          new V.StaveConnector(ts, bs).setType('brace').setContext(c).draw();
          new V.StaveConnector(ts, bs).setType('singleLeft').setContext(c).draw();
        }
        new V.StaveConnector(ts, bs).setType(b === bars.length - 1 ? 'boldDoubleRight' : 'singleRight').setContext(c).draw();
        const voices = Object.keys(lay).map((v) => {
          const col = v !== q.voice ? MUTE : result ? null : INK;
          const notes = idx.map((i) => vfNote(q.chords[i].v[v] + shiftOf(v), q.chords[i].beats === 4 ? 'w' : 'h', {
            clef: clefOf(v), stem: lay[v][1],
            color: col || (result[i] ? (result[i].ok ? MINT_D : AMBER) : INK),
          }));
          return { v, notes, voice: new V.Voice({ num_beats: 4, beat_value: 4 }).addTickables(notes) };
        });
        const top = voices.filter((o) => lay[o.v][0] === 0), bot = voices.filter((o) => lay[o.v][0] === 1);
        new V.Formatter().joinVoices(top.map((o) => o.voice)).joinVoices(bot.map((o) => o.voice))
          .format(voices.map((o) => o.voice), ts.getNoteEndX() - ts.getNoteStartX() - 14);
        top.forEach((o) => o.voice.draw(c, ts));
        bot.forEach((o) => o.voice.draw(c, bs));
        const mine = voices.find((o) => o.v === q.voice);
        idx.forEach((i, k) => { heads[i] = mine.notes[k]; staves[i] = lay[q.voice][0] === 0 ? ts : bs; });
        x += w;
      });
      const g = add(c.svg, 'g', {});
      q.chords.forEach((ch, i) => label(g, headX(heads[i]), H - 6, ch.name, { size: 14, weight: 800 }));
      const endX = W - 12;
      const myClef = clefOf(q.voice), myShift = shiftOf(q.voice);
      return {
        c, svg: c.svg, W, H, endX, top: 4, bottom: H - 22, heads: heads.map(headX),
        spans: heads.map((n, i) => [n.getNoteHeadEndX() + 4, i + 1 < heads.length ? heads[i + 1].getNoteHeadBeginX() - 6 : endX]),
        yAt: (i, m) => yOf(staves[i], myClef, m + myShift),
      };
    }

    // ---------- 리듬 악보 (한 마디, 한 줄 높이) ----------
    function drawRhythm(el, pat, color = INK) {
      const W = 300, H = 84;
      const c = surface(el, W, H, '리듬 악보');
      const st = new V.Stave(4, 0, 292).addTimeSignature('4/4');
      st.setEndBarType(V.Barline.type.END);
      st.setContext(c).draw();
      const notes = pat.map((d) => {
        const rest = d.endsWith('r');
        const n = new V.StaveNote({ keys: ['b/4'], duration: rest ? d : d === 'qd' ? 'q' : d, stem_direction: 1 });
        if (d === 'qd') V.Dot.buildAndAttach([n], { all: true });
        n.setStyle({ fillStyle: color, strokeStyle: color });
        return n;
      });
      const beams = V.Beam.generateBeams(notes.filter((n) => !n.isRest()), { stem_direction: 1, groups: [new V.Fraction(1, 4)] });
      V.Formatter.FormatAndDraw(c, st, notes);
      beams.forEach((b) => { b.setStyle({ fillStyle: color, strokeStyle: color }); b.setContext(c).draw(); });
    }

    // ---------- 문제 상자 ----------
    const box = () => $('#score-box');
    let q = null;
    let lastKey = '';
    function setStatus(text, cls = '') {
      const el = $('#sc-status');
      if (!el) return;
      el.textContent = text;
      el.className = 'sc-status' + (cls ? ' ' + cls : '');
    }

    // =========================================================
    // 1) 음정 받아쓰기
    // =========================================================
    function makeDict(stage) {
      const p = partOf();
      let a, b, key;
      do {
        a = pick([0, 1, 2, 3, 4]);
        const k = 1 + Math.floor(Math.random() * stage.maxStep);
        b = a + (Math.random() < 0.5 ? -k : k);
        key = `${a},${b}`;
      } while (b < -3 || b > 8 || key === lastKey);
      lastKey = key;
      return { kind: 'dict', tonic: p.tonic, a, b, m1: degMidi(p.tonic, a), m2: degMidi(p.tonic, b), pick: null };
    }
    function renderDict() {
      const el = box();
      const graded = q.graded;
      el.innerHTML = `<div class="sc-sheet tap" id="sc-sheet"></div>
        <div class="sc-tools">
          <button type="button" class="sc-step" id="sc-down" aria-label="한 칸 내리기"><svg viewBox="0 0 20 20"><path d="M5 8l5 5 5-5"/></svg></button>
          <p class="sc-picked" id="sc-picked"></p>
          <button type="button" class="sc-step" id="sc-up" aria-label="한 칸 올리기"><svg viewBox="0 0 20 20"><path d="M5 12l5-5 5 5"/></svg></button>
        </div>`;
      drawDict();
      $('#sc-up').addEventListener('click', () => nudge(1));
      $('#sc-down').addEventListener('click', () => nudge(-1));
      $('#sc-up').disabled = $('#sc-down').disabled = graded;
      updatePicked();
    }
    function drawDict() {
      const el = $('#sc-sheet');
      if (!V) return noScore(el);
      const p = partOf();
      const W = 240, H = 166;
      const c = surface(el, W, H, '음정 받아쓰기 악보');
      const st = staveClef(new V.Stave(6, 22, 228), p.clef, false);
      st.setContext(c).draw();
      const n1 = vfNote(q.m1 + p.shift, 'h', { clef: p.clef });
      const g = q.graded;
      const second = q.pick == null && !g ? new V.GhostNote({ duration: 'h' })
        : vfNote((g ? q.m2 : degMidi(q.tonic, q.pick)) + p.shift, 'h', { clef: p.clef, color: g ? MINT_D : TOM });
      const voice = new V.Voice({ num_beats: 4, beat_value: 4 }).addTickables([n1, second]);
      new V.Formatter().joinVoices([voice]).format([voice], 160);
      voice.draw(c, st);
      const ly = st.getYForLine(4) + 50;
      const lg = add(c.svg, 'g', {});
      label(lg, headX(n1), ly, `첫 음 ${solName(q.m1)}`, { size: 13 });
      const x2 = second instanceof V.GhostNote ? null : headX(second);
      if (g) {
        label(lg, x2, ly, `정답 ${solName(q.m2)}`, { size: 13, fill: MINT_D });
        if (q.pick != null && q.pick !== q.b) { // 고른 자리를 점선 음표로 겹쳐 보여 줌
          const m = degMidi(q.tonic, q.pick), x = x2 + 18, y = yOf(st, p.clef, m + p.shift);
          add(lg, 'ellipse', { cx: x, cy: y, rx: 6.2, ry: 4.6, transform: `rotate(-20 ${x} ${y})`, fill: 'none', stroke: AMBER, 'stroke-width': 2, 'stroke-dasharray': '3 2' });
          label(lg, x2, ly + 18, `고른 음 ${solName(m)}`, { size: 12, fill: AMBER_D });
        }
      } else if (q.pick == null) {
        add(lg, 'text', { x: 172, y: st.getYForLine(0) - 14, 'text-anchor': 'middle', 'font-size': 12, 'font-weight': 700, 'font-family': FONT, fill: TOM }, '여기 오선을 눌러 음표 놓기');
        add(lg, 'rect', { x: 128, y: st.getYForLine(0) - 6, width: 88, height: st.getYForLine(4) - st.getYForLine(0) + 12, rx: 8, fill: '#ffc83d', 'fill-opacity': 0.18, stroke: '#e8ab14', 'stroke-dasharray': '4 3' });
      }
      const svg = c.svg;
      q.layout = { st, W, svg, clef: p.clef, shift: p.shift };
      if (!g) {
        svg.addEventListener('click', (e) => {
          const r = svg.getBoundingClientRect();
          const y = (e.clientY - r.top) * (W / r.width);
          const half = st.getSpacingBetweenLines() / 2;
          const written = BOTTOM[vfClef(p.clef)] + Math.round((st.getYForNote(1) - y) / half);
          const d = written - (p.shift ? 7 : 0) - stepsOf(q.tonic);
          setPick(Math.max(-5, Math.min(11, d)));
        });
      }
    }
    function setPick(d) {
      if (q.graded) return;
      q.pick = d;
      core.tone(degMidi(q.tonic, d), 0.6);
      drawDict();
      updatePicked();
      core.ready(true);
    }
    const nudge = (k) => setPick(Math.max(-5, Math.min(11, (q.pick == null ? q.a : q.pick) + k)));
    function updatePicked() {
      const el = $('#sc-picked');
      if (!el) return;
      el.innerHTML = q.pick == null ? '<span>오선을 누르거나 ▲▼로 놓아요</span>' : `고른 음 <b>${solName(degMidi(q.tonic, q.pick))}</b>`;
    }

    // =========================================================
    // 2) 리듬 받아쓰기
    // =========================================================
    const PATS = {
      basic: [['q', '8', '8', 'q', 'q'], ['8', '8', 'q', 'q', 'q'], ['q', 'q', '8', '8', 'q'], ['h', 'q', 'q'], ['q', 'q', 'h'], ['8', '8', '8', '8', 'h'], ['q', '8', '8', 'h'], ['8', '8', 'q', '8', '8', 'q']],
      adv: [['qd', '8', 'q', 'q'], ['q', 'qr', '8', '8', 'q'], ['8r', '8', 'q', 'q', 'q'], ['q', 'qd', '8', 'q'], ['qr', 'q', '8', '8', 'q'], ['qd', '8', 'h'], ['8', '8', 'qr', 'qd', '8'], ['q', '8r', '8', 'h']],
    };
    function makeRdict(stage) {
      const pats = PATS[stage.set];
      let idx;
      do { idx = pats.map((_, i) => i).sort(() => Math.random() - 0.5).slice(0, 3); } while (idx.join() === lastKey);
      lastKey = idx.join();
      return { kind: 'rdict', pats: idx.map((i) => pats[i]), ans: Math.floor(Math.random() * 3), pick: null, bpm: stage.bpm || 84 };
    }
    function renderRdict() {
      const el = box();
      el.innerHTML = '<div class="sc-opts" id="sc-opts"></div>';
      q.pats.forEach((pat, i) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'sc-opt';
        b.setAttribute('aria-label', `${i + 1}번 리듬`);
        b.innerHTML = `<b>${i + 1}</b><span></span>`;
        if (q.graded) b.classList.add(i === q.ans ? 'good' : i === q.pick ? 'bad' : 'dim');
        else if (i === q.pick) b.classList.add('selected');
        if (V) drawRhythm(b.querySelector('span'), pat, q.graded && i === q.ans ? MINT_D : INK); else noScore(b.querySelector('span'));
        b.addEventListener('click', () => {
          if (q.graded) { playRhythm(pat); return; }
          q.pick = i;
          core.ready(true);
          renderRdict();
        });
        $('#sc-opts').appendChild(b);
      });
    }
    function playRhythm(pat) {
      const ctx = core.audio(), b = 60 / q.bpm;
      let t = ctx.currentTime + 0.12;
      for (let i = 0; i < 4; i++) core.click(t + i * b, i === 0, 0.25);
      t += 4 * b;
      for (let i = 0; i < 4; i++) core.click(t + i * b, i === 0, 0.06);
      pat.forEach((d) => { if (!d.endsWith('r')) core.tone(72, BEATS[d] * b * 0.8, t, 0.5); t += BEATS[d] * b; });
      return t - ctx.currentTime;
    }

    // =========================================================
    // 3) 틀린 음 찾기
    // =========================================================
    const MEL_RHYTHM = ['q', 'q', 'q', 'q', 'q', 'q', 'h'];
    function walk(stage, len) {
      const [lo, hi] = stage.degs || [-1, 7];
      const TRIAD = [-3, 0, 2, 4, 7];
      for (let tries = 0; tries < 400; tries++) {
        const out = [pick([0, 2, 4].filter((x) => x >= lo && x <= hi))];
        for (let i = 1; i < len - 1; i++) {
          const d = out[i - 1];
          const steps = stage.leap ? [-4, -3, -2, -1, 1, 2, 3, 4] : hi - lo >= 4 ? [-2, -1, -1, 1, 1, 2] : [-1, 1];
          const cands = steps.map((s) => d + s).filter((x) => x >= lo && x <= hi && (Math.abs(x - d) <= 1 || (TRIAD.includes(x) && TRIAD.includes(d))));
          if (!cands.length) break;
          out.push(pick(cands));
        }
        if (out.length !== len - 1) continue;
        const prev = out[len - 2];
        if (Math.abs(prev) > 2 || prev === 0) continue; // 끝 음 도로 자연스럽게
        out.push(0);
        if (new Set(out).size < Math.min(3, hi - lo + 1)) continue;
        return out;
      }
      return [2, 1, 0, 1, 2, 1, 0];
    }
    function makeDiff(stage) {
      const p = partOf();
      const degs = walk({ degs: [-1, 7], leap: true }, 7);
      const wrong = 1 + Math.floor(Math.random() * 5);
      const gap = stage.gap;
      const cand = [degs[wrong] + gap, degs[wrong] - gap].filter((x) => x >= -3 && x <= 9);
      const heardDeg = pick(cand);
      const notes = degs.map((d, i) => ({ m: degMidi(p.tonic, d), dur: MEL_RHYTHM[i] }));
      return { kind: 'diff', notes, wrong, heard: degMidi(p.tonic, heardDeg), pick: null, bpm: 96 };
    }
    function renderDiff() {
      const el = box();
      el.innerHTML = '<div class="sc-sheet tap" id="sc-sheet"></div><div class="sc-chips" id="sc-chips" aria-label="음표 고르기"></div>' +
        (q.graded ? '<div class="sc-after"><button type="button" id="sc-orig">악보대로 듣기</button><button type="button" id="sc-heard">연주된 대로 듣기</button></div>' : '');
      const sheet = $('#sc-sheet');
      const colors = q.notes.map((_, i) => {
        if (q.graded && i === q.wrong) return AMBER;
        if (i === q.pick) return q.graded ? MUTE : TOM;
        return INK;
      });
      if (V) {
        const r = drawMelody(sheet, q.notes, { colors, aria: '틀린 음 찾기 악보', tall: q.graded });
        const g = add(r.svg, 'g', {});
        if (q.pick != null && !q.graded) {
          const x = r.heads[q.pick];
          const hl = add(g, 'rect', { x: x - 15, y: 6, width: 30, height: r.ly - 18, rx: 8, fill: '#ffc83d', 'fill-opacity': 0.3 });
          r.svg.insertBefore(hl, r.svg.firstChild);
        }
        if (q.graded) {
          const x = r.heads[q.wrong] + 17, y = r.yAt(q.wrong, q.heard);
          add(g, 'ellipse', { cx: x, cy: y, rx: 6.2, ry: 4.6, transform: `rotate(-20 ${x} ${y})`, fill: 'none', stroke: AMBER, 'stroke-width': 2, 'stroke-dasharray': '3 2' });
          label(g, r.heads[q.wrong], r.ly + 20, `들린 음 ${solName(q.heard)}`, { size: 12, fill: AMBER_D });
        }
        if (!q.graded) {
          r.svg.addEventListener('click', (e) => {
            const rc = r.svg.getBoundingClientRect(), x = (e.clientX - rc.left) * r.W / rc.width;
            let best = 0;
            r.heads.forEach((hx, i) => { if (Math.abs(hx - x) < Math.abs(r.heads[best] - x)) best = i; });
            if (Math.abs(r.heads[best] - x) < 28) chooseDiff(best);
          });
        }
      } else noScore(sheet);
      $('#sc-chips').innerHTML = q.notes.map((n, i) => `<button class="chip" type="button" data-i="${i}" aria-pressed="${i === q.pick}" ${q.graded ? 'disabled' : ''}>${i + 1}</button>`).join('');
      $('#sc-chips').querySelectorAll('.chip').forEach((b) => b.addEventListener('click', () => chooseDiff(Number(b.dataset.i))));
      if (q.graded) {
        $('#sc-orig').addEventListener('click', () => playMel(q.notes, null));
        $('#sc-heard').addEventListener('click', () => playMel(q.notes, [q.wrong, q.heard]));
      }
    }
    function chooseDiff(i) {
      if (q.graded) return;
      q.pick = i;
      core.ready(true);
      renderDiff();
    }
    function playMel(notes, swap) {
      const ctx = core.audio(), b = 60 / (q.bpm || 96);
      let t = ctx.currentTime + 0.1;
      notes.forEach((n, i) => { core.tone(swap && i === swap[0] ? swap[1] : n.m, BEATS[n.dur] * b * 0.92, t); t += BEATS[n.dur] * b; });
      return t - ctx.currentTime;
    }

    // =========================================================
    // 4) 부르기: 계명창 · 화음 속 내 파트
    // =========================================================
    // 화음 진행(남성 4부 TTBB 실제 음). 혼성 4부(SATB)는 S=T1+12, A=Bar+12, T=T2, B=B로 만든다.
    const TTBB = {
      I: { T1: 64, T2: 60, Bar: 55, B: 48 },
      vi: { T1: 64, T2: 60, Bar: 57, B: 45 },
      IV: { T1: 65, T2: 60, Bar: 57, B: 41 },
      V: { T1: 62, T2: 59, Bar: 55, B: 43 },
      Iend: { T1: 60, T2: 60, Bar: 52, B: 48 },
    };
    const PROGS = {
      short: [['I', 2], ['IV', 2], ['V', 2], ['Iend', 2]],
      long: [['I', 2], ['vi', 2], ['IV', 2], ['V', 2], ['Iend', 4]],
    };
    const voicing = (set, name) => {
      const t = TTBB[name];
      return set === 'TTBB' ? { ...t } : { S: t.T1 + 12, A: t.Bar + 12, T: t.T2, B: t.B };
    };

    function timeline(notes, bpm) {
      const beat = 60 / bpm;
      let t = 0;
      notes.forEach((n) => { n.t0 = t; t += n.beats * beat; n.t1 = t; });
      return t;
    }
    function makeSolfa(stage) {
      const p = partOf();
      let degs, key;
      do { degs = walk(stage, 7); key = degs.join(); } while (key === lastKey);
      lastKey = key;
      const notes = degs.map((d, i) => { const m = degMidi(p.tonic, d); return { m, dur: MEL_RHYTHM[i], beats: BEATS[MEL_RHYTHM[i]], label: solName(m) }; });
      const bpm = stage.bpm || 72;
      const total = timeline(notes, bpm);
      return { kind: 'solfa', notes, others: [], bpm, total, tol: stage.tol || 50, strict: !!stage.strict, tonic: p.tonic, state: 'idle' };
    }
    function makeMypart(stage) {
      const pk = core.part() || 'S';
      const p = PARTS[pk];
      const set = p.set;
      const chords = PROGS[stage.prog].map(([name, beats]) => ({ name: name === 'Iend' ? 'I' : name, beats, v: voicing(set, name) }));
      const voice = pk;
      const notes = chords.map((ch) => ({ m: ch.v[voice], beats: ch.beats, dur: ch.beats === 4 ? 'w' : 'h', label: solName(ch.v[voice]) }));
      const bpm = stage.bpm || 72;
      const total = timeline(notes, bpm);
      const others = Object.keys(LAYOUT[set]).filter((v) => v !== voice).map((v) => ({ v, notes: chords.map((ch, i) => ({ m: ch.v[v], t0: notes[i].t0, t1: notes[i].t1 })) }));
      return { kind: 'mypart', set, voice, chords, notes, others, bpm, total, tol: stage.tol || 50, strict: false, tonic: p.tonic, state: 'idle' };
    }

    // 부르는 중 상태
    let run = null;
    const VIEWS = [['score', '악보 보기'], ['roll', '노래방 보기']];
    function renderSing() {
      const el = box();
      const view = V ? core.view() : 'roll';
      el.innerHTML = `<div class="sc-views" role="group" aria-label="보기 고르기">${VIEWS.map(([k, n]) => `<button type="button" class="chip" data-v="${k}" aria-pressed="${k === view}" ${!V && k === 'score' ? 'disabled' : ''}>${n}</button>`).join('')}</div>
        <div class="sc-stats" id="sc-stats"><div><b id="sc-acc">–</b><small>음정 정확률</small></div><div><b id="sc-time">–</b><small>들어가는 박자</small></div><div><b id="sc-run">–</b><small>연속 성공</small></div></div>
        <div class="sc-sheet live" id="sc-sheet"></div>
        <p class="sc-status" id="sc-status" role="status" aria-live="polite"></p>
        <button class="primary sc-go" type="button" id="sc-go"></button>`;
      el.querySelectorAll('.sc-views .chip').forEach((b) => b.addEventListener('click', () => {
        core.setView(b.dataset.v);
        el.querySelectorAll('.sc-views .chip').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        q.base = null;
        drawLive();
      }));
      $('#sc-go').addEventListener('click', startSing);
      q.base = null;
      drawLive();
      updateStats();
      const go = $('#sc-go');
      if (q.graded) { go.hidden = true; return; }
      go.textContent = core.hasMic() ? '시작' : '시작 (마이크 켜기)';
      setStatus(q.kind === 'mypart'
        ? `${partOf().name} 파트가 진하게 보여요. 시작하면 화음과 첫 음을 들려준 뒤, 예비박 4번 다음부터 다른 성부와 함께 불러요.`
        : '시작하면 으뜸화음과 첫 음을 들려줘요. 예비박 4번 다음부터 악보를 계이름으로 불러요.');
    }

    // 지금 보기(악보/노래방)를 그림. now: 노래 시작부터 흐른 초(없으면 끝난 그림)
    function drawLive(now = null) {
      const sheet = $('#sc-sheet');
      if (!sheet) return;
      const view = V ? core.view() : 'roll';
      if (view === 'roll') return drawRoll(sheet, now);
      // 악보 보기: 악보는 음표 채점이 바뀔 때만 다시 그리고, 목소리 선·진행선은 위에 겹쳐 그림
      const res = run && run.q === q ? run.res : q.res || [];
      const key = `${q.graded ? 'g' : ''}${res.filter(Boolean).length}`;
      if (!q.base || q.baseKey !== key || q.baseView !== 'score') {
        const sub = q.graded ? q.notes.map((n, i) => res[i] && { text: res[i].voiced ? `${res[i].cents > 0 ? '+' : ''}${res[i].cents}` : '소리 없음', fill: res[i].ok ? MINT_D : AMBER_D }) : null;
        if (q.kind === 'mypart') q.base = drawChorale(sheet, q, { result: res.length ? res : null, aria: '네 성부 악보' });
        else q.base = drawMelody(sheet, q.notes, { colors: q.notes.map((_, i) => (res[i] ? (res[i].ok ? MINT_D : AMBER) : INK)), aria: '계명창 악보', sub });
        if (q.kind === 'mypart' && q.graded) {
          const g = add(q.base.svg, 'g', {});
          q.notes.forEach((n, i) => { const r = res[i]; if (r) label(g, q.base.heads[i], q.base.H - 24, r.voiced ? `${r.cents > 0 ? '+' : ''}${r.cents}` : '–', { size: 12, fill: r.ok ? MINT_D : AMBER_D }); });
        }
        q.baseKey = key;
        q.baseView = 'score';
        q.liveG = add(q.base.svg, 'g', { class: 'live' });
      }
      overlayScore(now);
    }
    // 시간 → 악보 위 가로 위치
    function xAt(L, t) {
      const ns = q.notes;
      if (t <= ns[0].t0) return L.spans[0][0];
      for (let i = 0; i < ns.length; i++) {
        if (t < ns[i].t1) { const [x0, x1] = L.spans[i]; return x0 + (x1 - x0) * ((t - ns[i].t0) / (ns[i].t1 - ns[i].t0)); }
      }
      return L.endX;
    }
    const noteAt = (t) => { const ns = q.notes; for (let i = 0; i < ns.length; i++) if (t < ns[i].t1) return Math.max(0, i); return ns.length - 1; };
    const framesOf = () => (run && run.q === q ? run.frames : q.frames || []);
    // 목소리 높이: 옥타브와 상관없이 그 음표 근처로 접어서 그림(남녀가 다른 옥타브로 불러도 됨)
    const near = (target, cents) => target + Math.max(-400, Math.min(400, cents)) / 100;
    // 목소리(f.p: 음 번호, 소수)와 목표 음의 차이(센트), 옥타브는 접음
    const cf = (f, m) => ((((f.p - m) * 100 + 600) % 1200) + 1200) % 1200 - 600;
    function voicePaths(frames, toXY, colorOf) {
      const segs = [];
      let seg = null, prev = null;
      frames.forEach((f) => {
        if (f.p == null || f.t < -0.15 || f.t > q.total + 0.1) { seg = null; prev = null; return; }
        const i = noteAt(f.t);
        if (!seg || f.t - prev.t > 0.09 || prev.i !== i) { seg = { i, pts: [] }; segs.push(seg); }
        seg.pts.push(toXY(f, i));
        prev = { t: f.t, i };
      });
      return segs.filter((s) => s.pts.length > 1).map((s) => ({ d: 'M' + s.pts.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L'), color: colorOf(s.i) }));
    }
    function overlayScore(now) {
      const L = q.base, g = q.liveG;
      if (!L || !g) return;
      g.innerHTML = '';
      const res = run && run.q === q ? run.res : q.res || [];
      const frames = framesOf().filter((f) => now == null || f.t <= now);
      voicePaths(frames, (f, i) => [xAt(L, f.t), L.yAt(i, near(q.notes[i].m, cf(f, q.notes[i].m)))], (i) => (res[i] ? (res[i].ok ? MINT_D : AMBER) : NAVY))
        .forEach((p) => add(g, 'path', { d: p.d, fill: 'none', stroke: p.color, 'stroke-width': 3, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
      if (now != null && now < q.total) {
        const x = xAt(L, Math.max(0, now));
        add(g, 'line', { x1: x, x2: x, y1: L.top, y2: L.bottom, stroke: TOM, 'stroke-width': 2.5 });
        const last = frames[frames.length - 1];
        if (last && last.p != null && now - last.t < 0.12 && now >= 0) { const i = noteAt(last.t); add(g, 'circle', { cx: x, cy: L.yAt(i, near(q.notes[i].m, cf(last, q.notes[i].m))), r: 5.5, fill: TOM, stroke: '#fff', 'stroke-width': 2 }); }
      }
    }

    // 노래방 보기: 음 높이는 위아래, 시간은 오른쪽에서 왼쪽으로 흐르는 막대
    function drawRoll(sheet, now) {
      q.baseView = 'roll';
      q.base = null;
      const fit = now == null; // 끝난 뒤에는 한 화면에 전체
      const W = 360, H = 230, padL = 34;
      const res = run && run.q === q ? run.res : q.res || [];
      const all = q.notes.map((n) => n.m).concat(...q.others.map((o) => o.notes.map((n) => n.m)));
      const lo = Math.min(...all) - 2, hi = Math.max(...all) + 2, rowH = (H - 20) / (hi - lo + 1);
      const yP = (p) => 10 + (hi - p + 0.5) * rowH;
      const pps = fit ? (W - padL - 14) / q.total : 70;
      const t = now == null ? 0 : now;
      const nowX = fit ? padL + 6 : padL + 92;
      const xT = (s) => nowX + (s - t) * pps;
      let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="노래방 보기: 음정 막대와 내 목소리 선" style="width:100%;height:auto;display:block">`;
      for (let p = lo; p <= hi; p++) {
        const black = [1, 3, 6, 8, 10].includes(p % 12);
        s += `<rect x="${padL}" y="${(yP(p) - rowH / 2).toFixed(1)}" width="${W - padL}" height="${rowH.toFixed(1)}" fill="${black ? '#f6f0e2' : '#fffdf7'}"/>`;
        if (!black && (rowH >= 16 || [0, 4, 7].includes(p % 12))) s += `<text x="${padL - 5}" y="${(yP(p) + 4).toFixed(1)}" text-anchor="end" font-size="${Math.min(12, rowH + 3).toFixed(0)}" font-weight="700" fill="#5d6579" font-family="${FONT}">${SOL[p % 12]}${p % 12 === 0 ? Math.floor(p / 12) - 1 : ''}</text>`;
      }
      const beat = 60 / q.bpm;
      for (let k = 0; k * beat <= q.total + 0.01; k++) { const x = xT(k * beat); if (x >= padL && x <= W) s += `<line x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="6" y2="${H - 6}" stroke="${k % 4 === 0 ? '#e3d7bd' : '#efe6d3'}" stroke-width="${k % 4 === 0 ? 1.5 : 1}"/>`; }
      const bar = (n, h, fill, stroke, sw) => {
        const x0 = Math.max(padL, xT(n.t0) + 1), x1 = Math.min(W, xT(n.t1) - 2);
        if (x1 <= x0) return '';
        return `<rect x="${x0.toFixed(1)}" y="${(yP(n.m) - rowH * h / 2).toFixed(1)}" width="${(x1 - x0).toFixed(1)}" height="${(rowH * h).toFixed(1)}" rx="${(rowH * h / 2).toFixed(1)}" fill="${fill}"${stroke ? ` stroke="${stroke}" stroke-width="${sw}"` : ''}/>`;
      };
      q.others.forEach((o) => o.notes.forEach((n) => { s += bar(n, 0.64, '#c9cfdb', null, 0).replace('/>', ' opacity=".6"/>'); }));
      let labels = '';
      q.notes.forEach((n, i) => {
        const r = res[i], active = now != null && now >= n.t0 && now < n.t1;
        const fill = r ? (r.ok ? MINT : '#ffd7a0') : '#fff';
        const stroke = r ? (r.ok ? '#1e9c90' : AMBER) : active ? TOM : INK;
        s += bar(n, 0.84, fill, stroke, 2);
        const x0 = Math.max(padL, xT(n.t0) + 1), x1 = Math.min(W, xT(n.t1) - 2);
        if (x1 - x0 > 18 && rowH >= 11) labels += `<text x="${(x0 + 7).toFixed(1)}" y="${(yP(n.m) + 4).toFixed(1)}" font-size="11" font-weight="800" fill="${INK}" paint-order="stroke" stroke="#fff" stroke-width="3" font-family="${FONT}">${n.label}</text>`;
      });
      const frames = framesOf().filter((f) => now == null || f.t <= now);
      voicePaths(frames, (f, i) => [Math.max(padL, xT(f.t)), yP(near(q.notes[i].m, cf(f, q.notes[i].m)))], (i) => (res[i] ? (res[i].ok ? MINT_D : AMBER) : NAVY))
        .forEach((p) => { s += `<path d="${p.d}" fill="none" stroke="${p.color}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`; });
      s += labels;
      if (!fit) {
        s += `<line x1="${nowX}" x2="${nowX}" y1="4" y2="${H - 4}" stroke="${TOM}" stroke-width="2.5"/>`;
        const last = frames[frames.length - 1];
        if (last && last.p != null && now - last.t < 0.12) s += `<circle cx="${nowX}" cy="${yP(near(q.notes[noteAt(last.t)].m, cf(last, q.notes[noteAt(last.t)].m))).toFixed(1)}" r="6" fill="${TOM}" stroke="#fff" stroke-width="2"/>`;
        // 노래 시작 전: 남은 예비박
        if (now < 0) s += `<text x="${nowX + 10}" y="28" font-size="20" font-weight="800" fill="${TOM}" font-family="${FONT}">${Math.ceil(-now / beat)}</text>`;
      }
      s += '</svg>';
      sheet.innerHTML = s;
    }

    function updateStats() {
      const res = (run && run.q === q ? run.res : q.res || []).filter(Boolean);
      const el = $('#sc-acc');
      if (!el) return;
      if (!res.length) { $('#sc-acc').textContent = '–'; $('#sc-time').textContent = '–'; $('#sc-run').textContent = '–'; return; }
      const voiced = res.filter((r) => r.voiced);
      el.textContent = `${Math.round(res.reduce((a, r) => a + r.ratio, 0) / res.length * 100)}%`;
      const ons = voiced.filter((r) => r.onset != null);
      $('#sc-time').textContent = ons.length ? `±${Math.round(ons.reduce((a, r) => a + Math.abs(r.onset), 0) / ons.length * 1000)}ms` : '–';
      let k = 0;
      for (const r of res) { if (r.ok) k++; else break; }
      $('#sc-run').textContent = `${k} / ${q.notes.length}`;
    }

    // 음표 하나 채점: 처음 끌어올리는 0.15초는 빼고, 소리 난 순간의 몇 %가 ±tol 안에 있었나
    function judge(i) {
      const n = q.notes[i];
      const win = run.frames.filter((f) => f.t >= n.t0 + 0.15 && f.t <= n.t1 - 0.06);
      const voicedF = win.filter((f) => f.p != null);
      const voiced = win.length > 0 && voicedF.length >= win.length * 0.4;
      const inTol = voicedF.filter((f) => Math.abs(cf(f, n.m)) <= q.tol);
      const cs = voicedF.map((f) => cf(f, n.m)).sort((a, b) => a - b);
      const cents = cs.length ? Math.round(cs[Math.floor(cs.length / 2)]) : 0;
      const ratio = voicedF.length ? inTol.length / voicedF.length : 0;
      // 들어간 박자: 음표 시작 앞뒤 0.3초 안에서 처음 이 음 근처(±tol*2)에 닿은 순간
      // (앞 음과 같은 높이면 들어간 순간을 알 수 없으니 재지 않음)
      const prevSame = i > 0 && q.notes[i - 1].m === n.m;
      const first = prevSame ? null : run.frames.find((f) => f.t >= n.t0 - 0.3 && f.t <= n.t0 + 0.45 && f.p != null && Math.abs(cf(f, n.m)) <= q.tol * 2);
      return { voiced, ratio: voiced ? ratio : 0, cents, ok: voiced && ratio >= 0.6, onset: first ? first.t - n.t0 : null };
    }

    async function startSing() {
      if (q.graded || (run && run.q === q)) return;
      const go = $('#sc-go');
      go.disabled = true;
      try { await core.ensureMic(); } catch (e) {
        go.disabled = false;
        setStatus('마이크를 쓸 수 없어요. 아이폰은 설정 → Safari → 마이크에서 "허용"으로 바꾼 뒤 다시 눌러 주세요.', 'bad');
        return;
      }
      stop();
      const ctx = core.audio();
      const beat = 60 / q.bpm;
      let t = ctx.currentTime + 0.15;
      // 조성 알려 주기: 화음(계명창은 으뜸화음, 내 파트는 네 성부 첫 화음) → 내 첫 음
      if (q.kind === 'mypart') core.chord(Object.values(q.chords[0].v), 1.3, t);
      else core.chord([q.tonic, q.tonic + 4, q.tonic + 7], 1.3, t);
      core.tone(q.notes[0].m, 1.0, t + 1.5);
      const countAt = t + 2.8;
      const songStart = countAt + 4 * beat;
      const lat = core.latency();
      q.frames = [];
      q.songAt = songStart; q.lat = lat; // 테스트에서 노래 시각을 맞추려고
      run = { q, songStart, lat, frames: q.frames, res: [], next: 0, sched: 0, timer: 0, raf: 0, ended: false, failed: -1 };
      q.state = 'sing';
      go.hidden = true;
      setStatus('조성과 첫 음을 들어 보세요', 'live');
      // 박(딸깍)과 다른 성부 반주는 조금씩 앞서 예약(탈락하면 바로 멈출 수 있게)
      const events = [];
      for (let k = 0; k < 4; k++) events.push({ at: countAt + k * beat, fn: (a) => core.click(a, k === 0, 0.3) });
      for (let k = 0; k * beat < q.total - 0.01; k++) events.push({ at: songStart + k * beat, fn: (a) => core.click(a, k % 4 === 0, q.kind === 'mypart' ? 0.05 : 0.1) });
      if (q.kind === 'mypart') q.chords.forEach((ch, i) => events.push({ at: songStart + q.notes[i].t0, fn: (a) => core.chord(q.others.map((o) => o.notes[i].m), (q.notes[i].t1 - q.notes[i].t0) * 0.95, a, 0.7) }));
      events.sort((x, y) => x.at - y.at);
      run.events = events;
      const sr = ctx.sampleRate;
      run.timer = setInterval(() => {
        const nowCtx = ctx.currentTime;
        while (run.sched < events.length && events[run.sched].at < nowCtx + 0.25) { const e = events[run.sched++]; if (e.at > nowCtx - 0.02) e.fn(Math.max(e.at, nowCtx + 0.005)); }
        const songT = nowCtx - songStart - lat;
        if (songT > -4 * beat && songT < 0) setStatus(`${Math.ceil(-songT / beat)}`, 'count');
        else if (songT >= 0 && songT < q.total && !run.started) { run.started = true; setStatus(q.kind === 'mypart' ? '내 파트를 불러요 (아— 또는 계이름)' : '계이름으로 불러요', 'live'); }
        if (songT < -0.4) return;
        const mic = core.mic();
        if (!mic) return;
        mic.an.getFloatTimeDomainData(mic.buf);
        const r = core.detect(mic.buf, sr);
        const ft = songT - 0.02; // 분석 창 가운데 시각
        run.frames.push({ t: ft, p: r ? 69 + 12 * Math.log2(r.freq / 440) : null });
        while (run.next < q.notes.length && ft > q.notes[run.next].t1 + 0.04) {
          run.res[run.next] = judge(run.next);
          if (q.strict && !run.res[run.next].ok && run.failed < 0) run.failed = run.next;
          run.next++;
          updateStats();
        }
        if (run.failed >= 0 || ft > q.total + 0.3) finishSing();
      }, 40);
      const loop = () => {
        if (!run || run.q !== q || run.ended) return;
        drawLive(ctx.currentTime - songStart - lat);
        run.raf = requestAnimationFrame(loop);
      };
      run.raf = requestAnimationFrame(loop);
    }

    function finishSing() {
      const r = run;
      if (!r || r.ended) return;
      r.ended = true;
      clearInterval(r.timer);
      cancelAnimationFrame(r.raf);
      core.stopClicks();
      for (let i = r.next; i < q.notes.length && r.failed < 0; i++) r.res[i] = judge(i);
      q.res = r.res;
      const n = q.notes.length;
      const sung = r.frames.filter((f) => f.t >= 0 && f.t <= q.total);
      const voicedShare = sung.length ? sung.filter((f) => f.p != null).length / sung.length : 0;
      run = null;
      if (r.failed < 0 && voicedShare < 0.2) { // 거의 소리가 없으면 점수에 넣지 않고 다시
        q.state = 'idle';
        q.res = [];
        q.frames = [];
        renderSing();
        $('#sc-go').textContent = '다시 시작';
        setStatus('소리가 잘 안 잡혔어요. 휴대폰을 가까이 두고 조금 더 크게 불러 주세요. (이 문제는 점수에 들어가지 않았어요)', 'bad');
        return;
      }
      q.state = 'done';
      q.graded = true;
      const res = q.res;
      const done = res.filter(Boolean);
      const pass = done.filter((x) => x.ok).length;
      const need = q.strict ? n : Math.ceil(n * 0.7);
      const ok = r.failed < 0 && pass >= need;
      const acc = Math.round(done.reduce((a, x) => a + x.ratio, 0) / Math.max(1, done.length) * 100);
      const bad = res.map((x, i) => [x, i]).filter(([x]) => x && !x.ok);
      const nameOf = (i) => (q.kind === 'mypart' ? `${q.chords[i].name} 화음(${q.notes[i].label})` : `${i + 1}번째 ${q.notes[i].label}`);
      const why = (x) => (!x.voiced ? '소리가 짧았어요' : `${Math.abs(x.cents)}센트 ${x.cents > 0 ? '높았어요' : '낮았어요'}`);
      let text;
      if (r.failed >= 0) text = `탈락! ${nameOf(r.failed)}에서 ${why(res[r.failed])}. 한 번도 안 틀리고 끝까지 가는 도전이에요.`;
      else if (!bad.length) text = `${n}음 모두 맞았어요. 음정 정확률 ${acc}%.`;
      else text = `${n}음 중 ${pass}음 맞음 · 정확률 ${acc}%. ${bad.slice(0, 2).map(([x, i]) => `${nameOf(i)} ${why(x)}`).join(', ')}.`;
      if (q.kind === 'mypart') {
        const lead = q.notes.findIndex((x, i) => x.m % 12 === 11 && res[i] && res[i].voiced && res[i].cents < -15);
        if (lead >= 0) text += ' 이끔음 시는 도로 가려는 음이라 살짝 높게 잡아야 화음이 맑아져요.';
      }
      core.done({ ok, text, cls: ok ? 'good' : pass >= need - 1 ? 'warn' : 'bad' });
      renderSing();
      setStatus(view() === 'roll' ? '막대 색: 민트는 맞음, 주황은 벗어남. "악보 보기"로 바꿔 음표별 센트를 볼 수 있어요.' : '음표 아래 숫자는 몇 센트 어긋났는지예요(+ 높음, − 낮음). "노래방 보기"로 바꿔 볼 수도 있어요.');
    }
    const view = () => (V ? core.view() : 'roll');

    function playAnswer() {
      const ctx = core.audio();
      const t = ctx.currentTime + 0.1;
      q.notes.forEach((n, i) => {
        if (q.kind === 'mypart') core.chord([n.m, ...q.others.map((o) => o.notes[i].m)], (n.t1 - n.t0) * 0.95, t + n.t0);
        else core.tone(n.m, (n.t1 - n.t0) * 0.92, t + n.t0);
      });
      return q.total + 0.3;
    }

    function stop() {
      if (run) {
        clearInterval(run.timer);
        cancelAnimationFrame(run.raf);
        run.ended = true;
        if (run.q && !run.q.graded) { run.q.state = 'idle'; run.q.frames = []; run.q.res = []; }
        run = null;
        core.stopClicks();
      }
    }

    // ---------- game.js에서 부르는 곳 ----------
    const KINDS = ['dict', 'rdict', 'diff', 'solfa', 'mypart'];
    const SING = ['solfa', 'mypart'];
    return {
      PARTS,
      has: (kind) => KINDS.includes(kind),
      sings: (kind) => SING.includes(kind),
      make(stage) {
        stop();
        if (stage.kind === 'dict') q = makeDict(stage);
        else if (stage.kind === 'rdict') q = makeRdict(stage);
        else if (stage.kind === 'diff') q = makeDiff(stage);
        else if (stage.kind === 'solfa') q = makeSolfa(stage);
        else q = makeMypart(stage);
        q.graded = false;
        return q;
      },
      render() {
        if (q.kind === 'dict') renderDict();
        else if (q.kind === 'rdict') renderRdict();
        else if (q.kind === 'diff') renderDiff();
        else renderSing();
      },
      // 문제 소리 (듣는 게임). 걸리는 초를 돌려줌
      play() {
        const ctx = core.audio();
        if (q.kind === 'dict') { const t = ctx.currentTime + 0.08; core.tone(q.m1, 0.9, t); core.tone(q.m2, 0.9, t + 1.15); return 2.2; }
        if (q.kind === 'rdict') return playRhythm(q.pats[q.ans]);
        if (q.kind === 'diff') return playMel(q.notes, [q.wrong, q.heard]);
        return 0;
      },
      grade() {
        q.graded = true;
        let ok, text;
        if (q.kind === 'dict') {
          ok = q.pick === q.b;
          const iv = Math.abs(q.b - q.a) + 1;
          const dir = q.b > q.a ? '위' : '아래';
          text = ok ? `정답이에요! ${solName(q.m1)}에서 ${iv}도 ${dir}, ${solName(q.m2)}` : `정답: ${solName(q.m2)} (${solName(q.m1)}에서 ${iv}도 ${dir})`;
        } else if (q.kind === 'rdict') {
          ok = q.pick === q.ans;
          text = ok ? '정답이에요! 악보를 누르면 그 리듬을 들려줘요.' : `정답은 ${q.ans + 1}번이에요. 악보를 눌러 서로 비교해 들어 보세요.`;
        } else {
          ok = q.pick === q.wrong;
          const m = q.notes[q.wrong].m;
          text = ok ? `정답이에요! ${q.wrong + 1}번째 ${solName(m)}를 ${solName(q.heard)}로 ${q.heard > m ? '높게' : '낮게'} 연주했어요.`
            : `${q.wrong + 1}번째 음이었어요. 악보는 ${solName(m)}인데 ${solName(q.heard)}로 연주됐어요.`;
        }
        this.render();
        return { ok, text };
      },
      afterHint() {
        if (q.kind === 'dict') return '"다시 듣기"로 두 음을 다시 들어 볼 수 있어요.';
        if (q.kind === 'rdict') return '악보를 누르면 그 리듬을 들려줘요.';
        if (q.kind === 'diff') return '두 버튼으로 악보대로와 연주된 대로를 비교해 들어 보세요.';
        return '';
      },
      hint() {
        if (q.kind === 'dict') return '두 음을 듣고, 둘째 음을 오선에 놓으세요. 첫 음은 악보에 있어요. 확인 전까지 바꿀 수 있어요.';
        if (q.kind === 'rdict') return `♩=${q.bpm} · 예비박 4번 뒤 한 마디 리듬이 나와요. 같은 악보를 고르세요.`;
        if (q.kind === 'diff') return '악보와 다르게 연주된 음 하나를 악보나 번호에서 고르세요.';
        if (q.kind === 'mypart') return '이어폰을 권해요(반주가 마이크에 섞이지 않게). 다른 옥타브로 불러도 돼요.';
        return '이어폰을 권해요. 편한 옥타브로 불러도 돼요. 위의 보기 버튼으로 악보와 노래방 화면을 바꿀 수 있어요.';
      },
      playAnswer,
      stop,
      current: () => q,
    };
  };
})();
