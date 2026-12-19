// ============================================================
// app.js — キャラシート保管場の画面まわり
//
// 対応システム: クトゥルフ神話TRPG 6版（ネクロニカは後日追加）
// データ保存は db.js（SQLite）が担当し、このファイルは
// 一覧画面と編集画面の描画・入力の受け付けだけを行う。
// ============================================================
"use strict";
// キャラ一覧はメモリ上にキャッシュし、保存は SQLite (db.js) へ行う
let cache = [];
const ABILITIES = ["STR","CON","POW","DEX","APP","SIZ","INT","EDU"];
// CoC 6版 技能と初期値（DEX依存は関数で計算）
const SKILLS = [
  ["言いくるめ",5],["医学",5],["運転",20],["応急手当",30],["オカルト",5],
  ["回避",null],["隠す",15],["隠れる",10],["機械修理",20],["聞き耳",25],
  ["クトゥルフ神話",0],["芸術",5],["経理",10],["考古学",1],["コンピューター",1],
  ["忍び歩き",10],["写真術",10],["重機械操作",1],["乗馬",5],["信用",15],
  ["心理学",5],["人類学",1],["水泳",25],["制作",5],["精神分析",1],
  ["生物学",1],["説得",15],["操縦",1],["地質学",1],["跳躍",25],
  ["追跡",10],["電気修理",10],["電子工学",1],["天文学",1],["投擲",25],
  ["登攀",40],["図書館",25],["ナビゲート",10],["値切り",5],["博物学",10],
  ["物理学",1],["変装",1],["法律",5],["ほかの言語",1],["母国語",null],
  ["マーシャルアーツ",1],["目星",25],["薬学",1],["歴史",20],
  ["拳銃",20],["サブマシンガン",15],["ショットガン",30],["マシンガン",15],["ライフル",25],
  ["キック",25],["組み付き",25],["こぶし",50],["頭突き",10],
];

function loadAll() { return cache; }
// 1キャラ分の保存（SQLiteへ）。画面操作を止めないよう待たずに投げる
function persistCharacter(c) {
  c.updatedAt = new Date().toISOString();
  CharaDB.saveCharacter(c).catch(e => console.error(e));
}
// HTMLに埋め込む文字列のエスケープ
function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, c =>
    ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
}
function newCharacter() {
  const abilities = {};
  ABILITIES.forEach(a => abilities[a] = 10);
  return {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    system: "coc6",
    name: "", occupation: "", age: "", sex: "", height: "", weight: "",
    birthplace: "", residence: "", abilities,
    san: "", hp: "", mp: "",
    skills: {}, weapons: "", possessions: "", money: "", memo: "",
    scenarios: [], secrets: [],
    updatedAt: new Date().toISOString(),
  };
}
function derived(c) {
  const a = c.abilities;
  const strSiz = (a.STR || 0) + (a.SIZ || 0);
  const db = strSiz <= 12 ? "-1D6" : strSiz <= 16 ? "-1D4" : strSiz <= 24 ? "0" :
             strSiz <= 32 ? "+1D4" : strSiz <= 40 ? "+1D6" : "+" + (Math.ceil((strSiz - 40) / 16) + 1) + "D6";
  return {
    san: (a.POW || 0) * 5, idea: (a.INT || 0) * 5, luck: (a.POW || 0) * 5,
    knowledge: (a.EDU || 0) * 5,
    hp: Math.ceil(((a.CON || 0) + (a.SIZ || 0)) / 2), mp: a.POW || 0, db,
    occPoints: (a.EDU || 0) * 20, hobbyPoints: (a.INT || 0) * 10,
  };
}
function skillBase(c, name, base) {
  if (name === "回避") return (c.abilities.DEX || 0) * 2;
  if (name === "母国語") return (c.abilities.EDU || 0) * 5;
  return base;
}

// ---------- 一覧 ----------
function renderList() {
  const list = loadAll();
  const app = document.getElementById("app");
  let html = `<div class="row">
      <button id="new">新規作成（CoC 6版）</button>
      <button id="export">書き出し</button>
      <label>読み込み <input type="file" id="import" accept=".sqlite,.db"></label>
    </div>
    <h2>キャラクター一覧</h2>`;
  if (!list.length) html += "<p>まだいません。</p>";
  else {
    html += "<table><tr><th>名前</th><th>システム</th><th>職業</th><th>通過シナリオ</th><th>更新</th><th></th></tr>";
    list.forEach(c => {
      html += `<tr>
        <td><a href="#/c/${c.id}">${esc(c.name) || "（無名）"}</a></td>
        <td>CoC 6版</td><td>${esc(c.occupation)}</td>
        <td class="num">${(c.scenarios || []).length}</td>
        <td>${esc((c.updatedAt || "").slice(0, 10))}</td>
        <td><button data-del="${c.id}">削除</button></td></tr>`;
    });
    html += "</table>";
  }
  app.innerHTML = html;
  document.getElementById("new").onclick = () => {
    const c = newCharacter();
    cache.push(c); persistCharacter(c);
    location.hash = "#/c/" + c.id;
  };
  document.getElementById("export").onclick = () => {
    // SQLite ファイル (.sqlite) として書き出す
    const blob = new Blob([CharaDB.exportBytes()], {type: "application/octet-stream"});
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = "chara-sheet.sqlite"; a.click();
    URL.revokeObjectURL(a.href);
  };
  document.getElementById("import").onchange = e => {
    const file = e.target.files[0]; if (!file) return;
    // .sqlite ファイルで丸ごと置き換える
    file.arrayBuffer().then(async buf => {
      await CharaDB.importBytes(buf);
      cache = CharaDB.loadAll();
      renderList();
    }).catch(() => alert("読み込めませんでした"));
  };
  app.querySelectorAll("[data-del]").forEach(btn => btn.onclick = () => {
    if (!confirm("削除しますか？")) return;
    cache = cache.filter(c => c.id !== btn.dataset.del);
    CharaDB.deleteCharacter(btn.dataset.del).catch(e => console.error(e));
    renderList();
  });
}

// ---------- 編集 ----------
function renderEdit(id) {
  const c = cache.find(x => x.id === id);
  const app = document.getElementById("app");
  if (!c) { app.innerHTML = '<p>見つかりません。<a href="#/">一覧へ</a></p>'; return; }
  const d = derived(c);

  const text = (label, field) =>
    `<tr><th>${label}</th><td><input type="text" data-field="${field}" value="${esc(c[field])}" style="width:100%"></td></tr>`;

  let skillRows = "", occUsed = 0, hobbyUsed = 0, otherUsed = 0;
  SKILLS.forEach(([name, base]) => {
    const s = c.skills[name] || {occ: 0, hobby: 0, other: 0};
    occUsed += +s.occ || 0; hobbyUsed += +s.hobby || 0; otherUsed += +s.other || 0;
    const b = skillBase(c, name, base);
    const total = b + (+s.occ || 0) + (+s.hobby || 0) + (+s.other || 0);
    skillRows += `<tr><th>${name}</th><td class="num">${b}</td>
      <td class="num"><input type="number" data-skill="${name}" data-kind="occ" value="${s.occ || ""}"></td>
      <td class="num"><input type="number" data-skill="${name}" data-kind="hobby" value="${s.hobby || ""}"></td>
      <td class="num"><input type="number" data-skill="${name}" data-kind="other" value="${s.other || ""}"></td>
      <td class="total">${total}</td></tr>`;
  });

  const scenarioRows = (c.scenarios || []).map((s, i) => `<tr>
      <td><input type="text" data-sc="${i}" data-k="name" value="${esc(s.name)}" style="width:100%"></td>
      <td><input type="text" data-sc="${i}" data-k="date" value="${esc(s.date)}" placeholder="2026-01-01"></td>
      <td><input type="text" data-sc="${i}" data-k="kp" value="${esc(s.kp)}"></td>
      <td><input type="text" data-sc="${i}" data-k="result" value="${esc(s.result)}" placeholder="生還など"></td>
      <td><button data-sc-del="${i}">削除</button></td></tr>
    <tr><td colspan="5"><textarea data-sc="${i}" data-k="memo" placeholder="シナリオで経験したこと">${esc(s.memo)}</textarea></td></tr>`).join("");

  const secretRows = (c.secrets || []).map((s, i) => `<tr>
      <td><input type="text" data-sec="${i}" data-k="name" value="${esc(s.name)}" placeholder="シナリオ名" style="width:100%"></td>
      <td><button data-sec-del="${i}">削除</button></td></tr>
    <tr><td colspan="2"><textarea data-sec="${i}" data-k="memo" placeholder="秘匿情報">${esc(s.memo)}</textarea></td></tr>`).join("");

  app.innerHTML = `
    <p><a href="#/">← 一覧へ</a>　<span class="note">入力すると自動で保存されます</span></p>
    <h2>基本情報（CoC 6版）</h2>
    <div class="grid2">
      <table>${text("名前","name")}${text("職業","occupation")}${text("年齢","age")}${text("性別","sex")}</table>
      <table>${text("身長","height")}${text("体重","weight")}${text("出身","birthplace")}${text("居住地","residence")}</table>
    </div>
    <h2>能力値</h2>
    <table>${[0, 4].map(off => `<tr>${ABILITIES.slice(off, off + 4).map(a =>
      `<th class="num">${a}</th><td class="num"><input type="number" data-ability="${a}" value="${c.abilities[a]}"></td>`).join("")}</tr>`).join("")}</table>
    <table>
      <tr><th>SAN</th><td class="num">${d.san}</td><th>現在SAN</th><td class="num"><input type="number" data-field="san" value="${esc(c.san)}"></td></tr>
      <tr><th>耐久力</th><td class="num">${d.hp}</td><th>現在HP</th><td class="num"><input type="number" data-field="hp" value="${esc(c.hp)}"></td></tr>
      <tr><th>MP</th><td class="num">${d.mp}</td><th>現在MP</th><td class="num"><input type="number" data-field="mp" value="${esc(c.mp)}"></td></tr>
      <tr><th>アイデア</th><td class="num">${d.idea}</td><th>幸運</th><td class="num">${d.luck}</td></tr>
      <tr><th>知識</th><td class="num">${d.knowledge}</td><th>DB</th><td class="num">${d.db}</td></tr>
    </table>
    <h2>技能</h2>
    <p>職業技能ポイント ${occUsed} / ${d.occPoints}　趣味技能ポイント ${hobbyUsed} / ${d.hobbyPoints}　その他 ${otherUsed}</p>
    <table><tr><th>技能</th><th class="num">初期値</th><th class="num">職業</th><th class="num">趣味</th><th class="num">その他</th><th class="num">合計</th></tr>
      ${skillRows}</table>
    <h2>武器・所持品・財産</h2>
    <p>武器</p><textarea data-field="weapons">${esc(c.weapons)}</textarea>
    <p>所持品</p><textarea data-field="possessions">${esc(c.possessions)}</textarea>
    <p>財産・収入</p><textarea data-field="money">${esc(c.money)}</textarea>
    <h2>メモ・経歴</h2>
    <textarea data-field="memo" style="min-height:120px">${esc(c.memo)}</textarea>
    <h2>通過シナリオ</h2>
    <table><tr><th>シナリオ名</th><th>日付</th><th>KP</th><th>結果</th><th></th></tr>${scenarioRows}</table>
    <button id="sc-add">通過シナリオを追加</button>
    <h2>通過シナリオの秘匿情報</h2>
    <div class="secret">
      <p class="note">ここは秘匿情報です。普段は隠しておけます。</p>
      <button id="sec-toggle">表示する</button>
      <div id="sec-body" class="hidden">
        <table>${secretRows}</table>
        <button id="sec-add">秘匿情報を追加</button>
      </div>
    </div>`;

  function persist() { persistCharacter(c); }
  app.querySelectorAll("[data-field]").forEach(el => el.oninput = () => { c[el.dataset.field] = el.value; persist(); });
  app.querySelectorAll("[data-ability]").forEach(el => el.oninput = () => {
    c.abilities[el.dataset.ability] = +el.value || 0; persist(); renderEdit(id);
    const again = app.querySelector(`[data-ability="${el.dataset.ability}"]`);
    if (again) { again.focus(); again.select(); }
  });
  app.querySelectorAll("[data-skill]").forEach(el => el.oninput = () => {
    const name = el.dataset.skill;
    c.skills[name] = c.skills[name] || {occ: 0, hobby: 0, other: 0};
    c.skills[name][el.dataset.kind] = +el.value || 0; persist();
    const row = el.closest("tr");
    const base = +row.children[1].textContent;
    const s = c.skills[name];
    row.querySelector(".total").textContent = base + (+s.occ || 0) + (+s.hobby || 0) + (+s.other || 0);
  });
  app.querySelectorAll("[data-sc]").forEach(el => el.oninput = () => {
    c.scenarios[+el.dataset.sc][el.dataset.k] = el.value; persist();
  });
  app.querySelectorAll("[data-sec]").forEach(el => el.oninput = () => {
    c.secrets[+el.dataset.sec][el.dataset.k] = el.value; persist();
  });
  document.getElementById("sc-add").onclick = () => {
    c.scenarios.push({name: "", date: "", kp: "", result: "", memo: ""}); persist(); renderEdit(id);
  };
  app.querySelectorAll("[data-sc-del]").forEach(btn => btn.onclick = () => {
    if (!confirm("削除しますか？")) return;
    c.scenarios.splice(+btn.dataset.scDel, 1); persist(); renderEdit(id);
  });
  document.getElementById("sec-toggle").onclick = e => {
    const body = document.getElementById("sec-body");
    const show = body.classList.toggle("hidden") === false;
    e.target.textContent = show ? "隠す" : "表示する";
  };
  document.getElementById("sec-add").onclick = () => {
    c.secrets.push({name: "", memo: ""}); persist(); renderEdit(id);
    document.getElementById("sec-toggle").click();
  };
  app.querySelectorAll("[data-sec-del]").forEach(btn => btn.onclick = () => {
    if (!confirm("削除しますか？")) return;
    c.secrets.splice(+btn.dataset.secDel, 1); persist(); renderEdit(id);
    document.getElementById("sec-toggle").click();
  });
}

function route() {
  const m = location.hash.match(/^#\/c\/(.+)$/);
  if (m) renderEdit(m[1]); else renderList();
}
window.addEventListener("hashchange", route);
// SQLite を読み込んでから最初の画面を出す
document.getElementById("app").textContent = "読み込み中…";
CharaDB.init().then(() => {
  cache = CharaDB.loadAll();
  route();
}).catch(e => {
  document.getElementById("app").textContent = "データベースの読み込みに失敗しました: " + e;
});
