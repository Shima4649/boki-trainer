/* ==========================================================
   簿記トレーナー 共通エンジン
   問題データ（questions/*.js）を読み込み、解答欄の表示・採点・保存を行います。
   使い方は CLAUDE.md の「問題データの書き方」を参照してください。
   ========================================================== */
(function () {
  "use strict";

  const state = { subject: "", srsDefaults: null, textbook: "テキスト", questions: [], reg: {}, packInfo: [] };

  /* ---------- 小さな道具 ---------- */
  const esc = s => String(s).replace(/[&<>"']/g, c =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = v => typeof v === "number" ? v.toLocaleString("ja-JP") : String(v);
  const isBlank = v => v !== null && typeof v === "object" && Object.prototype.hasOwnProperty.call(v, "b");

  /* 全角数字・カンマ・「円」を正規化。空なら null、数字でなければ NaN */
  function toNum(s) {
    if (s == null) return null;
    s = String(s)
      .replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
      .replace(/[－ー−]/g, "-")
      .replace(/[,，円\s]/g, "");
    if (s === "") return null;
    if (/^\(.*\)$|^△/.test(s)) s = "-" + s.replace(/[()△]/g, ""); // (100) や △100 はマイナス
    const n = Number(s);
    return isNaN(n) ? NaN : n;
  }
  const normText = s => String(s == null ? "" : s).replace(/[\s　]/g, "");

  function matches(input, answer) {
    if (typeof answer === "number") return toNum(input) === answer;
    return normText(input) === normText(answer);
  }

  /* ---------- 1つのセル（値・文字・空欄） ---------- */
  let seq = 0;
  function cell(q, v) {
    if (v == null || v === "") return "";
    if (isBlank(v)) {
      const key = q.id + ":b" + (seq++);
      const num = typeof v.b === "number";
      state.reg[q.id].blanks.push({ key, answer: v.b });
      return `<span class="bk-slot"><input class="bk-blank${num ? " bk-num" : ""}" data-key="${key}"` +
        `${num ? ' inputmode="numeric"' : ""} autocomplete="off" aria-label="空欄"><span class="bk-fix"></span></span>`;
    }
    return typeof v === "number" ? `<span class="bk-num">${fmt(v)}</span>` : esc(v);
  }

  /* ---------- ブロックの描画 ---------- */
  function block(q, b) {
    let inner = "";
    switch (b.type) {
      case "text":
        inner = `<div class="bk-text">${esc(b.text).replace(/\n/g, "<br>")}</div>`; break;
      case "row":
        return `<div class="bk-row">${b.items.map(it => block(q, it)).join("")}</div>`;
      case "table":     inner = table(q, b); break;
      case "taccount":  inner = taccount(q, b); break;
      case "statement": inner = statement(q, b); break;
      case "journal":   inner = journal(q, b); break;
      default: inner = `<div class="bk-text">（未対応の形式: ${esc(b.type)}）</div>`;
    }
    const cap = b.caption && b.type !== "taccount" && b.type !== "statement"
      ? `<div class="bk-caption">${esc(b.caption)}</div>` : "";
    const unit = b.unit ? `<div class="bk-unit">（単位：${esc(b.unit)}）</div>` : "";
    return `<div class="bk-block">${cap}${unit}${inner}</div>`;
  }

  function table(q, b) {
    const head = (b.head || []).map(r => "<tr>" + r.map(h => {
      const o = (h !== null && typeof h === "object") ? h : { t: h };
      return `<th${o.colspan ? ` colspan="${o.colspan}"` : ""}${o.rowspan ? ` rowspan="${o.rowspan}"` : ""}>${esc(o.t == null ? "" : o.t)}</th>`;
    }).join("") + "</tr>").join("");
    const labelCols = b.labelCols == null ? 1 : b.labelCols;
    const body = b.rows.map(r => {
      const cells = Array.isArray(r) ? r : r.cells;
      const cls = !Array.isArray(r) && r.sum ? ' class="bk-sum"' : "";
      return `<tr${cls}>` + cells.map((c, i) =>
        `<td class="${i < labelCols ? "bk-lbl" : "bk-val"}">${cell(q, c)}</td>`).join("") + "</tr>";
    }).join("");
    return `<div class="bk-scroll"><table class="bk-table">${head ? `<thead>${head}</thead>` : ""}<tbody>${body}</tbody></table></div>`;
  }

  function taccount(q, b) {
    const n = Math.max(b.left.length, b.right.length);
    let rows = "";
    for (let i = 0; i < n; i++) {
      const L = b.left[i] || [], R = b.right[i] || [];
      rows += `<tr><td class="bk-tl">${cell(q, L[0])}</td><td class="bk-ta">${cell(q, L[1])}</td>` +
        `<td class="bk-tl bk-tsplit">${cell(q, R[0])}</td><td class="bk-ta">${cell(q, R[1])}</td></tr>`;
    }
    if (b.total) {
      rows += `<tr class="bk-ttotal"><td></td><td class="bk-ta">${cell(q, b.total[0])}</td>` +
        `<td class="bk-tsplit"></td><td class="bk-ta">${cell(q, b.total[1])}</td></tr>`;
    }
    return `<div class="bk-scroll"><table class="bk-tacc"><caption>${esc(b.caption || "")}</caption><tbody>${rows}</tbody></table></div>`;
  }

  function statement(q, b) {
    const rows = b.rows.map(r => {
      const cls = [r.sum ? "bk-sum" : "", r.head ? "bk-head" : ""].join(" ").trim();
      return `<tr${cls ? ` class="${cls}"` : ""}><td style="padding-left:${0.5 + (r.i || 0) * 1.3}em">${cell(q, r.l)}</td>` +
        `<td class="bk-val">${cell(q, r.in)}</td><td class="bk-val">${cell(q, r.out)}</td></tr>`;
    }).join("");
    return `<div class="bk-scroll"><table class="bk-stmt"><caption>${esc(b.caption || "")}</caption><tbody>${rows}</tbody></table></div>`;
  }

  /* 仕訳の1行：勘定科目・金額とも手入力 */
  function journalRow() {
    const acc = '<input class="bk-acc" autocomplete="off" aria-label="勘定科目">';
    const amt = '<input class="bk-amt bk-num" inputmode="numeric" autocomplete="off" aria-label="金額">';
    return `<tr><td>${acc}</td><td>${amt}</td><td>${acc}</td><td>${amt}</td></tr>`;
  }
  function journal(q, b) {
    const id = q.id + ":j" + (seq++);
    state.reg[q.id].journals.push({ id, answer: b.answer });
    return `<div class="bk-scroll"><table class="bk-table bk-journal" data-j="${id}">` +
      `<thead><tr><th style="width:30%">借方科目</th><th style="width:20%">金額</th><th style="width:30%">貸方科目</th><th style="width:20%">金額</th></tr></thead>` +
      `<tbody>${journalRow().repeat(b.rows || 3)}</tbody></table></div>` +
      `<button type="button" class="bk-btn is-small" data-addrow="${id}">＋ 行を追加</button>` +
      `<div class="bk-jfix" data-jfix="${id}"></div>`;
  }

  /* ---------- テキストの参考ページ ---------- */
  /* page: 29 / "29-31" / [29, 45] のどれでも書ける */
  function pageList(q) {
    if (q.page == null || q.page === "") return [];
    return (Array.isArray(q.page) ? q.page : [q.page]).map(v => String(v).replace(/^p\.?\s*/i, "").trim()).filter(Boolean);
  }
  function pageLabel(q) {
    const list = pageList(q);
    return list.length ? `${esc(q.textbook || state.textbook)} p.${list.map(esc).join("、p.")}` : "";
  }
  /* 論点ごとのページ範囲：数字なら「p.29〜45」、それ以外は列挙 */
  function pageRange(qs) {
    const all = qs.flatMap(pageList);
    if (!all.length) return "－";
    const nums = all.flatMap(v => (v.match(/\d+/g) || []).map(Number));
    if (nums.length && all.every(v => /^\d+(\s*[-〜~－]\s*\d+)?$/.test(v))) {
      const lo = Math.min(...nums), hi = Math.max(...nums);
      return lo === hi ? `p.${lo}` : `p.${lo}〜${hi}`;
    }
    return [...new Set(all)].map(v => "p." + esc(v)).join("、");
  }

  /* ---------- 問題カード ---------- */
  function card(q, no) {
    state.reg[q.id] = { blanks: [], journals: [] };
    seq = 0;
    const data = (q.data || []).map(b => block(q, b)).join("");
    const sheet = (q.sheet || []).map(b => block(q, b)).join("");
    return `<section class="bk-card" id="card-${esc(q.id)}" data-q="${esc(q.id)}">
      <div class="bk-qhead"><span class="bk-qno">問${no}</span><span class="bk-qtitle">${esc(q.title || "")}</span>
        ${q.topic ? `<span class="bk-tag">${esc(q.topic)}</span>` : ""}
        ${q.pack ? `<span class="bk-tag" title="${esc(q.pack)}">個人用</span>` : ""}
        ${pageList(q).length ? `<span class="bk-ref">${pageLabel(q)}</span>` : ""}<span class="bk-mark"></span></div>
      ${q.text ? `<div class="bk-qtext">${esc(q.text).replace(/\n/g, "<br>")}</div>` : ""}
      ${data}
      <div class="bk-sheet"><div class="bk-sheet-label">解答欄</div>${sheet}</div>
      <div class="bk-actions">
        <button type="button" class="bk-btn is-primary" data-grade="${esc(q.id)}">この問題を採点</button>
        <button type="button" class="bk-btn bk-only-review" data-giveup="${esc(q.id)}">わからない（答えを見る）</button>
        <button type="button" class="bk-btn bk-only-list" data-clear="${esc(q.id)}">クリア</button>
      </div>
      ${q.note || pageList(q).length ? `<div class="bk-note" hidden>${q.note ? esc(q.note).replace(/\n/g, "<br>") : ""}${
        pageList(q).length ? `<div class="bk-note-ref">復習するときは ${pageLabel(q)} を確認しましょう。</div>` : ""}</div>` : ""}
    </section>`;
  }

  /* ---------- 採点 ---------- */
  function gradeJournal(cardEl, j) {
    const tbl = cardEl.querySelector(`[data-j="${j.id}"]`);
    const d = {}, c = {}; let invalid = false;
    tbl.querySelectorAll("tbody tr").forEach(tr => {
      const [daEl, dvEl, caEl, cvEl] = tr.querySelectorAll("input");
      const da = normText(daEl.value), ca = normText(caEl.value);
      const dn = toNum(dvEl.value), cn = toNum(cvEl.value);
      if (Number.isNaN(dn) || Number.isNaN(cn)) invalid = true;
      if (da || dn) d[da] = (d[da] || 0) + (dn || 0);
      if (ca || cn) c[ca] = (c[ca] || 0) + (cn || 0);
    });
    const toMap = list => list.reduce((m, [a, v]) => (m[normText(a)] = (m[normText(a)] || 0) + v, m), {});
    const same = (a, b) => {
      const ka = Object.keys(a), kb = Object.keys(b);
      return ka.length === kb.length && ka.every(k => a[k] === b[k]);
    };
    const ok = !invalid && same(d, toMap(j.answer.debit)) && same(c, toMap(j.answer.credit));
    tbl.classList.toggle("is-ok", ok);
    tbl.classList.toggle("is-ng", !ok);
    const fix = cardEl.querySelector(`[data-jfix="${j.id}"]`);
    if (ok) { fix.innerHTML = ""; return true; }
    const n = Math.max(j.answer.debit.length, j.answer.credit.length);
    let rows = "";
    for (let i = 0; i < n; i++) {
      const a = j.answer.debit[i] || ["", ""], b = j.answer.credit[i] || ["", ""];
      rows += `<tr><td>${esc(a[0])}</td><td class="bk-val">${a[1] === "" ? "" : fmt(a[1])}</td>` +
        `<td>${esc(b[0])}</td><td class="bk-val">${b[1] === "" ? "" : fmt(b[1])}</td></tr>`;
    }
    fix.innerHTML = `<strong style="color:var(--bk-ng)">正解の仕訳</strong>
      <table class="bk-table"><thead><tr><th>借方科目</th><th>金額</th><th>貸方科目</th><th>金額</th></tr></thead><tbody>${rows}</tbody></table>`;
    return false;
  }

  function gradeQuestion(q) {
    const r = state.reg[q.id];
    const el = document.getElementById("card-" + q.id);
    let ok = 0, total = 0;
    r.blanks.forEach(bl => {
      const input = el.querySelector(`[data-key="${bl.key}"]`);
      const good = matches(input.value, bl.answer);
      total++; if (good) ok++;
      input.classList.toggle("is-ok", good);
      input.classList.toggle("is-ng", !good);
      input.nextElementSibling.textContent = good ? "" : "正解 " + fmt(bl.answer);
    });
    r.journals.forEach(j => { total++; if (gradeJournal(el, j)) ok++; });
    const all = ok === total;
    el.classList.toggle("is-ok", all);
    el.classList.toggle("is-ng", !all);
    const mark = el.querySelector(".bk-mark");
    mark.className = "bk-mark " + (all ? "is-ok" : "is-ng");
    mark.textContent = all ? "○ 完答" : `× ${ok} / ${total}`;
    const note = el.querySelector(".bk-note");
    if (note) note.hidden = false;
    const toc = document.querySelector(`.bk-toc a[href="#card-${q.id}"]`);
    if (toc) { toc.classList.toggle("is-ok", all); toc.classList.toggle("is-ng", !all); }
    return { ok, total, all };
  }

  /* 問題一覧の採点は自由練習。学習記録（出題スケジュール）は変えない */
  function gradeAll() {
    let full = 0, ok = 0, total = 0;
    state.questions.forEach(q => {
      const r = gradeQuestion(q);
      ok += r.ok; total += r.total; if (r.all) full++;
    });
    const pct = total ? Math.round(ok / total * 100) : 0;
    document.getElementById("bk-score").textContent =
      `完答 ${full} / ${state.questions.length} 問 ・ 正答率 ${pct}%（${ok} / ${total}）`;
  }

  function clearQuestion(id, silent) {
    const el = document.getElementById("card-" + id);
    el.querySelectorAll("input").forEach(i => { i.value = ""; i.classList.remove("is-ok", "is-ng"); });
    el.querySelectorAll(".bk-fix, .bk-jfix").forEach(f => { f.innerHTML = ""; });
    el.querySelectorAll(".bk-journal").forEach(t => t.classList.remove("is-ok", "is-ng"));
    el.classList.remove("is-ok", "is-ng");
    const mark = el.querySelector(".bk-mark"); mark.className = "bk-mark"; mark.textContent = "";
    const note = el.querySelector(".bk-note"); if (note) note.hidden = true;
    const toc = document.querySelector(`.bk-toc a[href="#card-${id}"]`);
    if (toc) toc.classList.remove("is-ok", "is-ng");
    if (!silent) save();
  }

  /* ---------- 入力内容の保存（このブラウザ内のみ） ---------- */
  const PREFIX = "boki-trainer:";
  const storageKey = () => PREFIX + state.subject;
  function readJSON(key, fallback) {
    try { const v = JSON.parse(localStorage.getItem(key) || "null"); return v == null ? fallback : v; }
    catch (e) { return fallback; }
  }
  function writeJSON(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* 保存できない環境では何もしない */ }
  }
  function save() {
    const data = { blanks: {}, journals: {} };
    document.querySelectorAll("input.bk-blank").forEach(i => { if (i.value) data.blanks[i.dataset.key] = i.value; });
    document.querySelectorAll(".bk-journal").forEach(t => {
      data.journals[t.dataset.j] = [...t.querySelectorAll("tbody tr")].map(tr =>
        [...tr.querySelectorAll("input")].map(e => e.value));
    });
    writeJSON(storageKey(), data);
  }
  function load() {
    const data = readJSON(storageKey(), null);
    if (!data) return;
    Object.entries(data.blanks || {}).forEach(([k, v]) => {
      const i = document.querySelector(`input.bk-blank[data-key="${CSS.escape(k)}"]`);
      if (i) i.value = v;
    });
    Object.entries(data.journals || {}).forEach(([id, rows]) => {
      const t = document.querySelector(`.bk-journal[data-j="${CSS.escape(id)}"]`);
      if (!t) return;
      const tbody = t.querySelector("tbody");
      while (tbody.children.length < rows.length) tbody.insertAdjacentHTML("beforeend", journalRow());
      rows.forEach((vals, r) => {
        // 保存時と同じく文書順（借方科目・借方金額・貸方科目・貸方金額）で戻す
        tbody.children[r].querySelectorAll("input")
          .forEach((e, k) => { e.value = vals[k] == null ? "" : vals[k]; });
      });
    });
  }


  /* ==========================================================
     個人用の問題ファイル（JSON）
     サイトには置かず、各端末の「設定・記録」タブから読み込む。
     読み込んだ問題はこのブラウザの localStorage にだけ保存され、
     サイト内の問題（questions/*.js）のあとに並ぶ。形式は CLAUDE.md を参照。
     ========================================================== */
  const PACK_APP = "boki-trainer-questions";
  const packKey = () => PREFIX + "packs:" + state.subject;
  const isPackKey = k => k.startsWith(PREFIX + "packs:");
  function getPacks() {
    const v = readJSON(packKey(), []);
    return Array.isArray(v) ? v : [];
  }

  /* 問題ファイルを検査する。問題があれば errors に理由を入れる */
  function checkPack(obj) {
    const errors = [];
    if (!obj || typeof obj !== "object") return { errors: ["JSON の形式ではありません。"] };
    if (obj.app !== PACK_APP) errors.push(`"app": "${PACK_APP}" がありません（学習記録のファイルではありませんか？）。`);
    if (obj.subject !== state.subject) errors.push(`この科目（${state.subject}）用のファイルではありません（subject: ${obj.subject || "なし"}）。`);
    if (!obj.id || typeof obj.id !== "string") errors.push("ファイルの id がありません。");
    if (!Array.isArray(obj.questions) || !obj.questions.length) errors.push("questions に問題がありません。");
    if (errors.length) return { errors };

    const builtIn = new Set(state.questions.filter(q => !q.pack).map(q => q.id));
    const others = new Set(getPacks().filter(p => p.id !== obj.id).flatMap(p => (p.questions || []).map(q => q.id)));
    const seen = new Set();
    obj.questions.forEach((q, i) => {
      const where = `${i + 1}問目${q && q.id ? `（${q.id}）` : ""}`;
      if (!q || typeof q.id !== "string" || !q.id) { errors.push(`${where}：id がありません。`); return; }
      if (seen.has(q.id)) errors.push(`${where}：ファイル内で id が重複しています。`);
      if (builtIn.has(q.id)) errors.push(`${where}：サイト内の問題と id が重複しています。`);
      if (others.has(q.id)) errors.push(`${where}：別の問題ファイルと id が重複しています。`);
      seen.add(q.id);
      if (!Array.isArray(q.sheet) || !q.sheet.length) { errors.push(`${where}：解答欄（sheet）がありません。`); return; }
      try {
        card(q, 0);
        const r = state.reg[q.id];
        if (!r.blanks.length && !r.journals.length) errors.push(`${where}：空欄 {"b": 正解} も仕訳もありません。`);
        r.journals.forEach(j => {
          if (!j.answer || !Array.isArray(j.answer.debit) || !Array.isArray(j.answer.credit))
            errors.push(`${where}：仕訳の answer に debit と credit が必要です。`);
        });
      } catch (e) {
        errors.push(`${where}：表示できません（${e.message}）。`);
      } finally {
        delete state.reg[q.id];
      }
    });
    return { errors };
  }

  function importPack(file) {
    const msg = document.getElementById("bk-pack-msg");
    const reader = new FileReader();
    reader.onload = () => {
      let obj;
      try { obj = JSON.parse(reader.result); }
      catch (e) { msg.textContent = "JSON として読めませんでした：" + e.message; return; }
      const { errors } = checkPack(obj);
      if (errors.length) {
        msg.innerHTML = "読み込めませんでした。<br>" + errors.slice(0, 10).map(esc).join("<br>") +
          (errors.length > 10 ? `<br>ほか ${errors.length - 10} 件` : "");
        return;
      }
      const packs = getPacks();
      const old = packs.find(p => p.id === obj.id);
      if (old && !confirm(`「${old.name || old.id}」を新しい内容（${obj.questions.length}問）に置き換えます。学習記録はそのまま残ります。よろしいですか？`)) return;
      const pack = {
        id: obj.id, name: obj.name || obj.id, textbook: obj.textbook || "",
        importedAt: Date.now(), questions: obj.questions
      };
      const next = packs.filter(p => p.id !== obj.id).concat(pack);
      try { localStorage.setItem(packKey(), JSON.stringify(next)); }
      catch (e) { msg.textContent = "このブラウザに保存できませんでした（容量不足の可能性があります）。"; return; }
      location.reload();
    };
    reader.readAsText(file);
  }

  function removePack(id) {
    const packs = getPacks();
    const p = packs.find(x => x.id === id);
    if (!p || !confirm(`「${p.name || p.id}」をこのブラウザから削除しますか？（学習記録は残るので、読み込み直せば続きから学習できます）`)) return;
    writeJSON(packKey(), packs.filter(x => x.id !== id));
    location.reload();
  }

  /* 起動時：保存してある問題ファイルの問題を、サイト内の問題のあとに追加する */
  function loadPacks() {
    getPacks().forEach(p => {
      let added = 0, skipped = 0;
      (p.questions || []).forEach(q => {
        if (!q || !q.id || state.questions.some(x => x.id === q.id)) { skipped++; return; }
        const copy = Object.assign({}, q, { pack: p.name || p.id });
        if (p.textbook && !copy.textbook) copy.textbook = p.textbook;
        state.questions.push(copy);
        added++;
      });
      state.packInfo.push({ id: p.id, name: p.name || p.id, importedAt: p.importedAt, added, skipped });
    });
  }

  function packSectionHTML() {
    const rows = state.packInfo.map(p =>
      `<tr><td class="bk-lbl">${esc(p.name)}</td><td class="bk-val">${p.added}問${p.skipped ? `<br><small>（id 重複で${p.skipped}問除外）</small>` : ""}</td>` +
      `<td>${p.importedAt ? mdLabel(p.importedAt) : "－"}</td>` +
      `<td><button type="button" class="bk-btn is-small" data-pack-remove="${esc(p.id)}">削除</button></td></tr>`).join("");
    return `<section class="bk-card">
        <div class="bk-qhead"><span class="bk-qtitle">個人用の問題ファイル</span><span class="bk-tag">この科目・この端末</span></div>
        ${rows ? `<div class="bk-scroll"><table class="bk-table">
          <thead><tr><th>ファイル</th><th>問題数</th><th>読み込み日</th><th></th></tr></thead>
          <tbody>${rows}</tbody></table></div>` : `<p class="bk-sub">まだ読み込んでいません。</p>`}
        <div class="bk-actions">
          <label class="bk-btn is-primary">問題ファイルを読み込む<input type="file" accept=".json,application/json,text/plain" id="bk-pack-import" hidden></label>
          <span class="bk-sub" id="bk-pack-msg"></span>
        </div>
        <p class="bk-sub">問題ファイル（.json）は、このブラウザの中にだけ保存され、サイトには公開されません。スマホとパソコンなど、使う端末ごとに一度ずつ読み込んでください。同じファイルの新しい版を読み込むと置き換わり、学習記録はそのまま引き継がれます。</p>
      </section>`;
  }

  /* ==========================================================
     能動的想起 × 間隔反復（Anki と同じ SM-2 系のスケジューラ）

     1. 能動的想起：答えを見ずに解答欄を埋め、答え合わせをする。
     2. 自己評価：解答と解説を確認し「もう一度／難しい／正解／簡単」を選ぶ。
     3. 間隔反復：評価と問題ごとの「易しさ」から次の出題日時を計算する。
        新しい問題と間違えた問題は、数分後にもう一度（学習ステップ）出題する。
     ========================================================== */

  /* 初期値（Anki の標準設定とほぼ同じ）。設定画面で変えた値が優先されます */
  const SRS_DEFAULTS = {
    newPerDay: 10,        // 1日に出す新しい問題の数
    learnSteps: [1, 10],  // 学習ステップ（分）：新しい問題を短い間隔で繰り返す
    relearnSteps: [10],   // 再学習ステップ（分）：忘れた問題を短い間隔で繰り返す
    graduatingIvl: 1,     // 卒業間隔（日）：学習ステップを終えたときの最初の間隔
    easyIvl: 4,           // 簡単間隔（日）：学習中に「簡単」を選んだときの間隔
    startEase: 250,       // 初期易しさ（%）：正解のたびに間隔をこの倍率で伸ばす
    easyBonus: 130,       // 簡単ボーナス（%）
    hardFactor: 120,      // 難しいの倍率（%）
    maxIvl: 365,          // 最大間隔（日）
    learnAhead: 20        // 先取り学習（分）：他に問題がないとき、この時間内の学習中問題を先に出す
  };
  const SETTINGS_KEY = PREFIX + "srs-settings";   // 全科目共通
  const srsKey = () => PREFIX + "srs:" + state.subject;
  const RATINGS = [
    { r: 1, label: "もう一度", cls: "is-again" },
    { r: 2, label: "難しい", cls: "is-hard" },
    { r: 3, label: "正解", cls: "is-good" },
    { r: 4, label: "簡単", cls: "is-easy" }
  ];
  const STATE_LABEL = { new: "新規", learning: "学習中", relearning: "再学習", review: "復習" };

  const MIN = 60000, DAY = 86400000;
  const pad = n => String(n).padStart(2, "0");
  const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const dayKey = (t = Date.now()) => ymd(new Date(t));
  const dayStart = (t = Date.now()) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
  const addDays = (t, n) => { const d = new Date(dayStart(t)); d.setDate(d.getDate() + n); return d.getTime(); };
  const todayEnd = () => addDays(Date.now(), 1) - 1;
  const mdLabel = t => { const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()}`; };
  const hmLabel = t => { const d = new Date(t); return `${d.getHours()}:${pad(d.getMinutes())}`; };

  function getSettings() {
    const s = Object.assign({}, SRS_DEFAULTS, state.srsDefaults || {}, readJSON(SETTINGS_KEY, {}));
    ["learnSteps", "relearnSteps"].forEach(k => { if (!Array.isArray(s[k])) s[k] = SRS_DEFAULTS[k].slice(); });
    return s;
  }

  const getSrs = () => normalizeSrs(readJSON(srsKey(), {}));
  function normalizeSrs(s) {
    s.cards = s.cards || {};
    s.newLog = s.newLog || {};
    // 旧形式（日付文字列の due）の記録を読み替える
    Object.values(s.cards).forEach(c => {
      if (typeof c.due !== "string") return;
      const p = v => { const [y, m, d] = v.split("-").map(Number); return new Date(y, m - 1, d).getTime(); };
      const due = p(c.due), last = c.last ? p(c.last) : dayStart();
      Object.assign(c, {
        state: "review", step: 0, ivl: Math.max(1, Math.round((due - last) / DAY)), ease: 2.5, due,
        reps: (c.ok || 0) + (c.ng || 0), lapses: 0, again: c.ng || 0, last
      });
    });
    return s;
  }

  /* ---------- 学習記録の統合（自動同期と「記録を読み込む」で使う） ----------
     問題ごとに、最後に学習した日時（last）が新しいほうを残す。
     resetAt … この科目の記録を消した日時。これより前の記録は、別の端末に残っていても復活させない。
     restored … ファイルから戻した日時。消したあとに自分で読み込んだ記録は残す。
     first … その問題を初めて学習した日時。今日の新しい問題の数を、端末をまたいで数えるために使う。 */
  function newerCard(a, b) {
    if (!a || !b) return a || b;
    const order = [(a.last || 0) - (b.last || 0), (a.reps || 0) - (b.reps || 0), stable(a) < stable(b) ? -1 : 1];
    const c = Object.assign({}, (order.find(n => n) || 1) > 0 ? a : b);
    const firsts = [a.first, b.first].filter(Boolean);
    if (firsts.length) c.first = Math.min(...firsts);
    const restored = Math.max(a.restored || 0, b.restored || 0);
    if (restored) c.restored = restored;
    return c;
  }
  function mergeSrs(a, b) {
    [a, b] = [a, b].map(x => normalizeSrs(JSON.parse(JSON.stringify(x || {}))));
    const resetAt = Math.max(a.resetAt || 0, b.resetAt || 0);
    const out = { cards: {}, newLog: {} };
    if (resetAt) out.resetAt = resetAt;
    const alive = c => c && (!resetAt || Math.max(c.last || 0, c.restored || 0) > resetAt) ? c : null;
    new Set([...Object.keys(a.cards), ...Object.keys(b.cards)]).forEach(id => {
      const c = newerCard(alive(a.cards[id]), alive(b.cards[id]));
      if (c) out.cards[id] = c;
    });
    // 新しい問題の数：両方の端末で学習した日は、多いほうの件数と、その日に始めた問題数の大きいほうを使う
    [a, b].filter(x => (x.resetAt || 0) === resetAt).forEach(x =>
      Object.entries(x.newLog).forEach(([day, n]) => { out.newLog[day] = Math.max(out.newLog[day] || 0, n); }));
    const started = {};
    Object.values(out.cards).forEach(c => { if (c.first) { const d = dayKey(c.first); started[d] = (started[d] || 0) + 1; } });
    const oldest = dayKey(Date.now() - 30 * DAY);
    Object.entries(started).forEach(([day, n]) => { out.newLog[day] = Math.max(out.newLog[day] || 0, n); });
    Object.keys(out.newLog).forEach(day => { if (day < oldest) delete out.newLog[day]; });
    return out;
  }
  /* 設定は、あとから変えたほうをまるごと使う。日時が同じなら b */
  function mergeSettings(a, b) {
    if (!a || !b) return a || b || null;
    return (a.updatedAt || 0) > (b.updatedAt || 0) ? a : b;
  }
  /* 項目の順番に左右されない文字列にする（同じ内容かどうかの比較用） */
  function stable(v) {
    return JSON.stringify(v, (k, x) => x && typeof x === "object" && !Array.isArray(x)
      ? Object.fromEntries(Object.entries(x).sort(([m], [n]) => m < n ? -1 : 1)) : x);
  }
  /* この端末で学習記録や設定が変わったことを知らせる（assets/sync.js が受け取る） */
  const notifyRecords = () => document.dispatchEvent(new CustomEvent("boki:records"));

  /* 評価 rating（1〜4）を付けたあとの記録を返す（元の記録は変えない） */
  function schedule(c0, rating, now, st) {
    const c = Object.assign({ state: "new", step: 0, ivl: 0, ease: st.startEase / 100, reps: 0, lapses: 0, again: 0 },
      c0 ? JSON.parse(JSON.stringify(c0)) : {});
    c.reps++; c.last = now;
    if (rating === 1) c.again++;
    const inMin = m => now + Math.round(m * MIN);
    const cap = d => Math.min(Math.max(Math.round(d), 1), st.maxIvl);
    const toReview = ivl => { c.state = "review"; c.step = 0; c.ivl = cap(ivl); c.due = addDays(now, c.ivl); };

    if (c.state === "new") { c.state = "learning"; c.step = 0; }

    if (c.state === "learning" || c.state === "relearning") {
      const learning = c.state === "learning";
      const steps = learning ? st.learnSteps : st.relearnSteps;
      const doneIvl = learning ? st.graduatingIvl : c.ivl;
      if (rating === 1) {
        c.step = 0;
        steps.length ? (c.due = inMin(steps[0])) : toReview(doneIvl);
      } else if (rating === 2) {
        if (!steps.length) toReview(doneIvl);
        else c.due = inMin(c.step === 0 && steps.length > 1 ? (steps[0] + steps[1]) / 2 : steps[Math.min(c.step, steps.length - 1)]);
      } else if (rating === 3) {
        if (c.step + 1 < steps.length) { c.step++; c.due = inMin(steps[c.step]); }
        else toReview(doneIvl);
      } else {
        toReview(learning ? st.easyIvl : c.ivl + 1);
      }
      return c;
    }

    // 復習中の問題
    const overdue = Math.max(0, Math.floor((dayStart(now) - dayStart(c.due)) / DAY));
    if (rating === 1) {
      c.lapses++;
      c.ease = Math.max(1.3, c.ease - 0.2);
      c.ivl = 1;
      if (st.relearnSteps.length) { c.state = "relearning"; c.step = 0; c.due = inMin(st.relearnSteps[0]); }
      else c.due = addDays(now, 1);
      return c;
    }
    const hard = cap(Math.max(c.ivl + 1, c.ivl * st.hardFactor / 100));
    const good = cap(Math.max(hard + 1, (c.ivl + overdue / 2) * c.ease));
    const easy = cap(Math.max(good + 1, (c.ivl + overdue) * c.ease * st.easyBonus / 100));
    if (rating === 2) { c.ease = Math.max(1.3, c.ease - 0.15); toReview(hard); }
    else if (rating === 3) toReview(good);
    else { c.ease += 0.15; toReview(easy); }
    return c;
  }

  /* 次の出題までの長さを「10分」「3日」「1.5か月」のように表す */
  function ivlLabel(c, now) {
    if (c.state === "learning" || c.state === "relearning") {
      const m = Math.max(1, Math.round((c.due - now) / MIN));
      return m < 60 ? `${m}分` : `${Math.round(m / 60)}時間`;
    }
    const d = c.ivl, f = v => v.toFixed(1).replace(/\.0$/, "");
    return d < 30 ? `${d}日` : d < 365 ? `${f(d / 30)}か月` : `${f(d / 365)}年`;
  }

  /* 出題の順番：期限の来た学習中 → 今日が期限の復習 → 新しい問題 → 先取りの学習中 */
  function pickNext(now) {
    const st = getSettings(), srs = getSrs(), cards = srs.cards;
    const order = new Map(state.questions.map((q, i) => [q.id, i]));
    const byDue = (a, b) => cards[a.id].due - cards[b.id].due || order.get(a.id) - order.get(b.id);
    const isLearn = q => cards[q.id] && (cards[q.id].state === "learning" || cards[q.id].state === "relearning");
    const learnNow = state.questions.filter(q => isLearn(q) && cards[q.id].due <= now).sort(byDue);
    if (learnNow.length) return { id: learnNow[0].id, kind: cards[learnNow[0].id].state };
    const rev = state.questions.filter(q => cards[q.id] && cards[q.id].state === "review" && cards[q.id].due <= todayEnd()).sort(byDue);
    if (rev.length) return { id: rev[0].id, kind: "review" };
    const room = st.newPerDay - (srs.newLog[dayKey(now)] || 0);
    const fresh = state.questions.find(q => !cards[q.id]);
    if (room > 0 && fresh) return { id: fresh.id, kind: "new" };
    const ahead = state.questions.filter(q => isLearn(q) && cards[q.id].due <= now + st.learnAhead * MIN).sort(byDue);
    if (ahead.length) return { id: ahead[0].id, kind: cards[ahead[0].id].state };
    return null;
  }

  /* Anki と同じ「新規・学習中・復習」の残り件数 */
  function queueCounts(now) {
    const st = getSettings(), srs = getSrs(), cards = srs.cards;
    let learn = 0, rev = 0;
    state.questions.forEach(q => {
      const c = cards[q.id];
      if (!c) return;
      if ((c.state === "learning" || c.state === "relearning") && c.due <= now + st.learnAhead * MIN) learn++;
      if (c.state === "review" && c.due <= todayEnd()) rev++;
    });
    const fresh = state.questions.filter(q => !cards[q.id]).length;
    const nw = Math.max(0, Math.min(fresh, st.newPerDay - (srs.newLog[dayKey(now)] || 0)));
    return { nw, learn, rev, total: nw + learn + rev };
  }

  function updateBadge() {
    const b = document.getElementById("bk-due-badge");
    if (!b) return;
    const n = queueCounts(Date.now()).total;
    b.textContent = n;
    b.hidden = n === 0;
  }

  /* ---------- 復習モード ---------- */
  const review = { current: null, kind: null, done: 0, timer: null };

  function countsHTML(n) {
    return `<span class="bk-cnt is-new" title="新規">新規 ${n.nw}</span>` +
      `<span class="bk-cnt is-learn" title="学習中">学習中 ${n.learn}</span>` +
      `<span class="bk-cnt is-rev" title="復習">復習 ${n.rev}</span>`;
  }

  function nextReview() {
    clearTimeout(review.timer);
    document.querySelectorAll(".bk-rating-box").forEach(x => x.remove());
    document.querySelectorAll(".bk-card.is-current").forEach(c => c.classList.remove("is-current"));
    const panel = document.getElementById("bk-review-panel");
    const now = Date.now();
    const pick = pickNext(now);
    updateBadge();
    if (!pick) {
      review.current = null;
      const srs = getSrs();
      const learnLater = Object.values(srs.cards)
        .filter(c => (c.state === "learning" || c.state === "relearning") && c.due > now).map(c => c.due).sort((a, b) => a - b);
      const revLater = Object.values(srs.cards).filter(c => c.state === "review" && c.due > todayEnd())
        .map(c => c.due).sort((a, b) => a - b);
      let msg;
      if (learnLater.length && learnLater[0] <= todayEnd()) {
        msg = `学習中の問題があと ${learnLater.length} 問あります。次は <strong>${hmLabel(learnLater[0])}</strong> ごろに出題します（このページを開いたままなら自動で表示します）。`;
        review.timer = setTimeout(() => {
          if (document.getElementById("bk-app").dataset.mode === "review" && !review.current) nextReview();
        }, Math.max(1000, learnLater[0] - now - getSettings().learnAhead * MIN + 1000));
      } else {
        msg = revLater.length ? `次の復習は <strong>${mdLabel(revLater[0])}</strong> です。` : "まだ学習記録がありません。";
      }
      panel.innerHTML = `<div class="bk-review-done"><strong>今日の分は終わりました。</strong>${review.done ? `（${review.done}回解答）` : ""}<br>${msg}
        <div class="bk-actions"><button type="button" class="bk-btn" data-mode-go="list">問題一覧へ</button>
        <button type="button" class="bk-btn" data-mode-go="settings">学習記録を見る</button></div></div>`;
      return;
    }
    review.current = pick.id;
    review.kind = pick.kind;
    const q = state.questions.find(x => x.id === pick.id);
    clearQuestion(q.id);
    const el = document.getElementById("card-" + q.id);
    el.classList.add("is-current");
    el.querySelectorAll("[data-grade], [data-giveup]").forEach(b => { b.hidden = false; });
    panel.innerHTML = `<div class="bk-review-head">
        <span class="bk-tag">${STATE_LABEL[pick.kind]}</span>
        <span class="bk-counts">${countsHTML(queueCounts(now))}</span>
      </div>
      <div class="bk-review-guide" id="bk-review-guide">答えを見ずに、まず自分の力で解答欄を埋めてから「この問題を採点」を押してください。</div>`;
    window.scrollTo({ top: 0 });
    const first = el.querySelector("input");
    if (first) first.focus({ preventScroll: true });
  }

  function ratingButtons(q, onlyAgain) {
    const st = getSettings(), now = Date.now();
    const c = getSrs().cards[q.id];
    return RATINGS.map(x => {
      const after = schedule(c, x.r, now, st);
      const hide = onlyAgain && x.r > 1 ? " hidden" : "";
      return `<button type="button" class="bk-rate ${x.cls}" data-rate="${x.r}"${hide}>` +
        `<span class="bk-rate-ivl">${ivlLabel(after, now)}</span><span class="bk-rate-label">${x.label}</span>` +
        `<span class="bk-rate-key">${x.r}</span></button>`;
    }).join("");
  }

  function afterReviewGrade(q, r) {
    const el = document.getElementById("card-" + q.id);
    el.querySelectorAll("[data-grade], [data-giveup]").forEach(b => { b.hidden = true; });
    const guide = document.getElementById("bk-review-guide");
    const ok = r.all;
    const head = ok
      ? `<div class="bk-review-msg is-ok">○ 完答です。どのくらい楽に思い出せましたか？</div>`
      : `<div class="bk-review-msg is-ng">× ${r.ok} / ${r.total}。正解と解説を確認してから「もう一度」を押してください。</div>`;
    const override = ok ? "" :
      `<button type="button" class="bk-link" data-override>入力ミスなどで、実質的には正解だった</button>`;
    const box = `<div class="bk-rating-box">${head}<div class="bk-ratings">${ratingButtons(q, !ok)}</div>${override}</div>`;
    guide.outerHTML = box;
    el.insertAdjacentHTML("beforeend", box);
  }

  function rate(rating) {
    const id = review.current;
    if (!id) return;
    const st = getSettings(), srs = getSrs(), now = Date.now();
    const isNew = !srs.cards[id];
    if (isNew) srs.newLog[dayKey(now)] = (srs.newLog[dayKey(now)] || 0) + 1;
    srs.cards[id] = schedule(srs.cards[id], rating, now, st);
    if (isNew) srs.cards[id].first = now;
    Object.keys(srs.newLog).forEach(k => { if (k < dayKey(now - 30 * DAY)) delete srs.newLog[k]; });
    writeJSON(srsKey(), srs);
    notifyRecords();
    review.done++;
    review.current = null;
    nextReview();
  }

  /* ---------- 設定・学習記録 ---------- */
  function renderSettings() {
    const st = getSettings(), srs = getSrs(), now = Date.now();
    const rows = state.questions.map((q, i) => {
      const c = srs.cards[q.id];
      const name = `<td class="bk-lbl">問${i + 1} ${esc(q.title || "")}${q.pack ? " <small>（個人用）</small>" : ""}</td>`;
      if (!c) return `<tr>${name}<td>新規</td><td>－</td><td>－</td><td>－</td><td class="bk-val">0</td><td class="bk-val">0</td></tr>`;
      const learning = c.state === "learning" || c.state === "relearning";
      const dueTxt = c.due <= now ? "今すぐ" : learning ? `${hmLabel(c.due)}` :
        c.due <= todayEnd() ? "今日" : `${mdLabel(c.due)}`;
      return `<tr>${name}<td>${STATE_LABEL[c.state]}</td><td>${learning ? "－" : ivlLabel(c, now)}</td>` +
        `<td class="bk-val">${Math.round(c.ease * 100)}%</td><td>${dueTxt}</td>` +
        `<td class="bk-val">${c.reps}</td><td class="bk-val">${c.again}</td></tr>`;
    }).join("");
    const num = (id, label, val, help) => `<label>${label}<input id="${id}" value="${val}" inputmode="numeric"><small>${help}</small></label>`;
    document.getElementById("bk-settings").innerHTML = `
      <section class="bk-card">
        <div class="bk-qhead"><span class="bk-qtitle">学習のしかた</span></div>
        <ol class="bk-howto">
          <li><strong>能動的想起：</strong>「今日の学習」で出題された問題を、答えを見ずに解きます。</li>
          <li><strong>答え合わせ：</strong>自動採点で正解と解説を確認します。</li>
          <li><strong>自己評価：</strong>思い出しやすさを4段階で選びます。ボタンの上に、次に出題されるまでの時間が出ます。<br>
            もう一度＝間違えた・思い出せなかった　難しい＝なんとか正解　正解＝少し考えて正解　簡単＝すぐ正解</li>
          <li><strong>間隔反復：</strong>評価に応じて、覚えている問題ほど間隔が長くなり、苦手な問題ほど頻繁に出題されます。</li>
        </ol>
        <p class="bk-sub">評価ボタンはキーボードの 1〜4 でも押せます。問題一覧での練習は学習記録に影響しません。</p>
      </section>
      <section class="bk-card">
        <div class="bk-qhead"><span class="bk-qtitle">設定</span><span class="bk-tag">全科目共通</span></div>
        <div class="bk-form">
          ${num("bk-set-new", "1日に出す新しい問題の数", st.newPerDay, "新しい問題を増やしすぎると、数日後の復習が多くなります。")}
        </div>
        <details class="bk-details">
          <summary>詳細設定（Anki と同じ項目。ふつうは変更不要です）</summary>
          <div class="bk-form">
            ${num("bk-set-learn", "学習ステップ（分）", st.learnSteps.join(" "), "新しい問題を、その日のうちにこの間隔で繰り返します。空白区切り。")}
            ${num("bk-set-relearn", "再学習ステップ（分）", st.relearnSteps.join(" "), "「もう一度」を選んだ復習問題を、この間隔で繰り返します。空にすると翌日に回します。")}
            ${num("bk-set-grad", "卒業間隔（日）", st.graduatingIvl, "学習ステップを終えたあと、最初の復習までの日数。")}
            ${num("bk-set-easyivl", "簡単間隔（日）", st.easyIvl, "新しい問題で「簡単」を選んだときの日数。")}
            ${num("bk-set-ease", "初期易しさ（%）", st.startEase, "「正解」のたびに間隔をこの倍率で伸ばします。問題ごとに評価で上下します（最低130%）。")}
            ${num("bk-set-bonus", "簡単ボーナス（%）", st.easyBonus, "「簡単」を選んだときの追加の倍率。")}
            ${num("bk-set-hard", "難しいの倍率（%）", st.hardFactor, "「難しい」を選んだときの間隔の伸び。")}
            ${num("bk-set-max", "最大間隔（日）", st.maxIvl, "これより長い間隔にはしません。")}
          </div>
        </details>
        <div class="bk-actions">
          <button type="button" class="bk-btn is-primary" data-settings="save">設定を保存</button>
          <button type="button" class="bk-btn" data-settings="default">初期値に戻す</button>
          <span class="bk-sub" id="bk-settings-msg"></span>
        </div>
      </section>
      <div id="bk-sync"></div>
      ${packSectionHTML()}
      <section class="bk-card">
        <div class="bk-qhead"><span class="bk-qtitle">学習記録</span><span class="bk-tag">この科目</span></div>
        <div class="bk-scroll"><table class="bk-table">
          <thead><tr><th>問題</th><th>状態</th><th>間隔</th><th>易しさ</th><th>次回</th><th>回答回数</th><th>もう一度</th></tr></thead>
          <tbody>${rows}</tbody></table></div>
        <div class="bk-actions">
          <button type="button" class="bk-btn" data-settings="export">記録を書き出す</button>
          <label class="bk-btn">記録を読み込む<input type="file" accept="application/json,.json" id="bk-import" hidden></label>
          <button type="button" class="bk-btn" data-settings="reset">この科目の記録を消す</button>
        </div>
        <p class="bk-sub">記録はこのブラウザに保存されます。別の端末で続けるときは、書き出したファイルをその端末で読み込んでください（全科目の記録と設定がまとめて移ります。問題ごとに新しいほうの記録が残るので、両方の端末で学習していても消えません。個人用の問題ファイルは含まれないので、別に読み込んでください）。</p>
      </section>`;
    document.dispatchEvent(new CustomEvent("boki:settings")); // 自動同期の欄は assets/sync.js が描く
  }

  function saveSettings() {
    const msg = document.getElementById("bk-settings-msg");
    const half = v => v.replace(/[０-９．]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0));
    const list = id => half(document.getElementById(id).value).split(/[,，、\s]+/).filter(Boolean).map(Number);
    const one = id => Number(half(document.getElementById(id).value).trim());
    const s = {
      newPerDay: one("bk-set-new"), learnSteps: list("bk-set-learn"), relearnSteps: list("bk-set-relearn"),
      graduatingIvl: one("bk-set-grad"), easyIvl: one("bk-set-easyivl"), startEase: one("bk-set-ease"),
      easyBonus: one("bk-set-bonus"), hardFactor: one("bk-set-hard"), maxIvl: one("bk-set-max")
    };
    const bad = [];
    if (!Number.isInteger(s.newPerDay) || s.newPerDay < 0) bad.push("新しい問題の数");
    if (!s.learnSteps.length || s.learnSteps.some(n => !(n > 0))) bad.push("学習ステップ");
    if (s.relearnSteps.some(n => !(n > 0))) bad.push("再学習ステップ");
    if (!Number.isInteger(s.graduatingIvl) || s.graduatingIvl < 1) bad.push("卒業間隔");
    if (!Number.isInteger(s.easyIvl) || s.easyIvl < 1) bad.push("簡単間隔");
    if (!(s.startEase >= 130)) bad.push("初期易しさ（130以上）");
    if (!(s.easyBonus >= 100)) bad.push("簡単ボーナス（100以上）");
    if (!(s.hardFactor >= 100)) bad.push("難しいの倍率（100以上）");
    if (!Number.isInteger(s.maxIvl) || s.maxIvl < 1) bad.push("最大間隔");
    if (bad.length) { msg.textContent = "入力を確認してください：" + bad.join("、"); return; }
    s.updatedAt = Date.now();
    writeJSON(SETTINGS_KEY, s);
    notifyRecords();
    renderSettings(); updateBadge();
    document.getElementById("bk-settings-msg").textContent = "保存しました。";
  }

  function exportRecords() {
    const data = {};
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(PREFIX) && !isPackKey(k)) data[k] = localStorage.getItem(k); // 問題ファイルは含めない
    }
    const blob = new Blob([JSON.stringify({ app: "boki-trainer", version: 2, exportedAt: new Date().toISOString(), data }, null, 2)],
      { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `boki-trainer-${dayKey()}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  function importRecords(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const obj = JSON.parse(reader.result);
        if (obj.app !== "boki-trainer" || !obj.data) throw new Error();
        if (!confirm("読み込んだ記録を、このブラウザの記録に統合します。問題ごとに新しいほうの記録が残ります。よろしいですか？")) return;
        const now = Date.now();
        Object.entries(obj.data).forEach(([k, v]) => {
          if (!k.startsWith(PREFIX) || isPackKey(k)) return;
          if (k === SETTINGS_KEY) {
            writeJSON(k, mergeSettings(readJSON(k, null), JSON.parse(v)));
          } else if (k.startsWith(PREFIX + "srs:")) {
            const mine = readJSON(k, {}), file = normalizeSrs(JSON.parse(v) || {});
            delete file.resetAt;
            Object.values(file.cards).forEach(c => { if (mine.resetAt && (c.last || 0) <= mine.resetAt) c.restored = now; });
            writeJSON(k, mergeSrs(mine, file));
          } else if (localStorage.getItem(k) == null) {
            localStorage.setItem(k, v); // 入力途中の解答は、この端末にないときだけ戻す
          }
        });
        location.reload();
      } catch (e) { alert("記録ファイルを読み込めませんでした。"); }
    };
    reader.readAsText(file);
  }

  /* ---------- 論点別の目次（問題一覧の上の表） ---------- */
  function topicGroups() {
    const groups = new Map();
    state.questions.forEach((q, i) => {
      const t = q.topic || "その他";
      if (!groups.has(t)) groups.set(t, []);
      groups.get(t).push({ q, no: i + 1 });
    });
    return [...groups.entries()];
  }

  function tocHTML() {
    const rows = topicGroups().map(([topic, list], gi) =>
      `<tr><th scope="row" class="bk-toc-topic">${esc(topic)}</th>` +
      `<td class="bk-toc-count">${list.length}問</td>` +
      `<td class="bk-toc-page">${pageRange(list.map(x => x.q))}</td>` +
      `<td class="bk-toc-links">${list.map(x =>
        `<a href="#card-${esc(x.q.id)}" title="${esc(x.q.title || "")}${pageList(x.q).length ? "（p." + pageList(x.q).map(esc).join("、p.") + "）" : ""}">問${x.no}</a>`).join("")}</td>` +
      `<td class="bk-toc-status" data-topic-index="${gi}"></td></tr>`).join("");
    return `<nav class="bk-toc" aria-label="論点別の問題一覧"><div class="bk-scroll"><table class="bk-toc-table">
      <thead><tr><th>論点</th><th>問題数</th><th>${esc(state.textbook)}</th><th>問題</th><th>学習状況</th></tr></thead>
      <tbody>${rows}</tbody>
      <tfoot><tr><th scope="row">合計</th><td class="bk-toc-count">${state.questions.length}問</td><td colspan="3"></td></tr></tfoot>
      </table></div></nav>`;
  }

  /* 学習状況の列：未学習・学習中・復習中の件数 */
  function updateTocStatus() {
    const cards = getSrs().cards;
    topicGroups().forEach(([, list], gi) => {
      const cell = document.querySelector(`.bk-toc-status[data-topic-index="${gi}"]`);
      if (!cell) return;
      let nw = 0, learn = 0, rev = 0;
      list.forEach(({ q }) => {
        const c = cards[q.id];
        if (!c) nw++;
        else if (c.state === "review") rev++;
        else learn++;
      });
      cell.innerHTML = [
        nw ? `<span class="bk-cnt is-new">未学習 ${nw}</span>` : "",
        learn ? `<span class="bk-cnt is-learn">学習中 ${learn}</span>` : "",
        rev ? `<span class="bk-cnt is-rev">復習 ${rev}</span>` : ""
      ].join("");
    });
  }

  /* ---------- 画面の切り替え ---------- */
  function setMode(mode) {
    const app = document.getElementById("bk-app");
    app.dataset.mode = mode;
    clearTimeout(review.timer);
    review.current = null;
    document.querySelectorAll(".bk-tabs [data-mode-go]").forEach(b =>
      b.classList.toggle("is-active", b.dataset.modeGo === mode));
    document.getElementById("bk-review-panel").hidden = mode !== "review";
    document.getElementById("bk-settings").hidden = mode !== "settings";
    document.querySelector(".bk-bar").hidden = mode !== "list";
    document.querySelectorAll(".bk-rating-box").forEach(e => e.remove());
    document.querySelectorAll("[data-grade]").forEach(b => { b.hidden = false; });
    document.querySelectorAll(".bk-card.is-current").forEach(c => c.classList.remove("is-current"));
    if (mode === "review") nextReview();
    if (mode === "settings") renderSettings();
    if (mode === "list") updateTocStatus();
    history.replaceState(null, "", mode === "list" ? location.pathname : "#" + mode);
    updateBadge();
    window.scrollTo({ top: 0 });
  }

  /* 統合で記録が変わったとき、解いている途中の問題はそのままにして表示を更新する */
  function refreshAfterMerge() {
    const mode = document.getElementById("bk-app").dataset.mode;
    updateBadge();
    if (mode === "list") updateTocStatus();
    if (mode === "settings") {
      const fields = [...document.querySelectorAll("#bk-settings .bk-form input")];
      if (!fields.some(e => e === document.activeElement || e.value !== e.defaultValue)) renderSettings();
    }
    if (mode !== "review") return;
    const el = review.current && document.getElementById("card-" + review.current);
    if (el && (el.querySelector(".bk-rating-box") || [...el.querySelectorAll("input")].some(e => e.value))) return;
    const pick = pickNext(Date.now());
    if ((pick && pick.id) !== review.current) nextReview();
    else if (pick) document.querySelector("#bk-review-panel .bk-counts").innerHTML = countsHTML(queueCounts(Date.now()));
  }

  /* ---------- 公開 API ---------- */
  const Boki = {
    /** 空欄 { b: 正解 } を作る */
    blank: v => ({ b: v }),
    /** 科目の設定。subject はローカル保存のキーになるので変更しないこと。
        srs に SRS_DEFAULTS と同じ名前の項目を渡すと、この科目の初期値を変えられる。
        textbook に参考ページの前に付ける名前（初期値「テキスト」）を指定できる */
    setup(opts) {
      state.subject = opts.subject;
      state.srsDefaults = opts.srs || null;
      state.textbook = opts.textbook || "テキスト"; // 参考ページの前に付ける名前
    },
    /** 問題の追加（questions/*.js から呼ぶ） */
    add(...qs) {
      qs.forEach(q => {
        if (!q.id) throw new Error("問題には id が必要です");
        if (state.questions.some(x => x.id === q.id)) throw new Error("id が重複しています: " + q.id);
        state.questions.push(q);
      });
    },
    /** 学習記録と設定の読み取り・統合（assets/sync.js から使う）。入力途中の解答と個人用の問題は含めない */
    records: {
      subject: () => state.subject,
      read: () => ({ srs: getSrs(), settings: readJSON(SETTINGS_KEY, null) }),
      merge: (a, b) => ({ srs: mergeSrs(a.srs, b.srs), settings: mergeSettings(a.settings, b.settings) }),
      same: (a, b) => stable(a) === stable(b),
      /** 受け取った記録を、この端末の今の記録に統合して保存する */
      apply(remote) {
        const before = Boki.records.read(), after = Boki.records.merge(before, remote);
        if (Boki.records.same(before, after)) return;
        writeJSON(srsKey(), after.srs);
        if (after.settings) writeJSON(SETTINGS_KEY, after.settings);
        refreshAfterMerge();
      }
    },
    /** 画面の描画 */
    start(rootId) {
      const root = document.getElementById(rootId);
      root.classList.add("bk-app");
      root.id = "bk-app";
      loadPacks();
      const toc = tocHTML();
      root.innerHTML = `
        <nav class="bk-tabs">
          <button type="button" data-mode-go="review">今日の学習 <span class="bk-badge" id="bk-due-badge" hidden></span></button>
          <button type="button" data-mode-go="list">問題一覧（自由練習）</button>
          <button type="button" data-mode-go="settings">設定・記録</button>
        </nav>
        <div class="bk-review-panel" id="bk-review-panel" hidden></div>
        ${toc}
        <div class="bk-cards">${state.questions.map((q, i) => card(q, i + 1)).join("")}</div>
        <div id="bk-settings" hidden></div>`;

      const bar = document.createElement("div");
      bar.className = "bk-bar";
      bar.innerHTML = `<span class="bk-score" id="bk-score"></span>
        <button type="button" class="bk-btn is-primary" id="bk-grade-all">全問採点</button>
        <button type="button" class="bk-btn" id="bk-clear-all">すべてクリア</button>`;
      root.after(bar);

      const inReview = id => root.dataset.mode === "review" && review.current === id;
      root.addEventListener("click", e => {
        const t = e.target.closest("button, label") || e.target;
        const d = t.dataset || {};
        if (d.grade) {
          const q = state.questions.find(x => x.id === d.grade);
          const r = gradeQuestion(q);
          if (inReview(q.id)) afterReviewGrade(q, r);
        }
        if (d.giveup && inReview(d.giveup)) {
          const q = state.questions.find(x => x.id === d.giveup);
          afterReviewGrade(q, gradeQuestion(q));
        }
        if (d.rate) rate(Number(d.rate));
        if (t.hasAttribute && t.hasAttribute("data-override")) {
          document.querySelectorAll(".bk-rating-box [data-rate]").forEach(b => { b.hidden = false; });
          document.querySelectorAll("[data-override]").forEach(b => b.remove());
        }
        if (d.clear) clearQuestion(d.clear);
        if (d.addrow) {
          document.querySelector(`[data-j="${CSS.escape(d.addrow)}"] tbody`)
            .insertAdjacentHTML("beforeend", journalRow());
        }
        if (d.modeGo) setMode(d.modeGo);
        if (d.settings === "save") saveSettings();
        if (d.settings === "default") {
          writeJSON(SETTINGS_KEY, { updatedAt: Date.now() }); // 日時だけ残し、ほかの端末にも初期値を伝える
          notifyRecords();
          renderSettings(); updateBadge();
          document.getElementById("bk-settings-msg").textContent = "初期値に戻しました。";
        }
        if (d.settings === "export") exportRecords();
        if (d.packRemove) removePack(d.packRemove);
        if (d.settings === "reset" && confirm("この科目の学習記録をすべて消しますか？（設定は残ります。自動同期を使っている場合は、ほかの端末の記録も消えます）")) {
          writeJSON(srsKey(), { cards: {}, newLog: {}, resetAt: Date.now() }); // 消した日時を残し、同期で復活させない
          notifyRecords();
          renderSettings(); updateBadge();
        }
      });
      // 評価はキーボードの 1〜4 でも選べる（入力欄にいるときは除く）
      document.addEventListener("keydown", e => {
        if (root.dataset.mode !== "review" || !review.current) return;
        if (e.target.matches("input, textarea, select") || e.ctrlKey || e.metaKey || e.altKey) return;
        const b = document.querySelector(`.bk-rating-box [data-rate="${e.key}"]:not([hidden])`);
        if (b) { e.preventDefault(); b.click(); }
      });
      root.addEventListener("change", e => {
        if (e.target.id === "bk-import" && e.target.files[0]) importRecords(e.target.files[0]);
        if (e.target.id === "bk-pack-import" && e.target.files[0]) { importPack(e.target.files[0]); e.target.value = ""; }
      });
      root.querySelector(".bk-cards").addEventListener("input", save);
      root.querySelector(".bk-cards").addEventListener("change", save);
      document.getElementById("bk-grade-all").addEventListener("click", gradeAll);
      document.getElementById("bk-clear-all").addEventListener("click", () => {
        if (!confirm("すべての解答を消去しますか？（学習記録は消えません）")) return;
        state.questions.forEach(q => clearQuestion(q.id, true));
        document.getElementById("bk-score").textContent = "";
        save();
      });
      load();
      const m = location.hash.replace("#", "");
      setMode(m === "list" || m === "settings" ? m : "review");
      document.dispatchEvent(new CustomEvent("boki:ready"));
    }
  };

  window.Boki = Boki;
})();
