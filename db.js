// ============================================================
// db.js — SQLite でのデータ保持
//
// GitHub Pages は静的サイトでサーバー側の DB が使えないため、
// ブラウザ内で動く SQLite（sql.js / WebAssembly）を使う。
// DB 本体（バイナリ）は IndexedDB に保存するので、
// ページを閉じてもデータは残る。
// 「書き出し」で .sqlite ファイルとして取り出せて、
// そのファイルは DB Browser for SQLite 等でも開ける。
// ============================================================
"use strict";

const CharaDB = (() => {
  let SQL = null; // sql.js の初期化結果
  let db = null;  // SQLite データベース本体

  // ---- IndexedDB に DB バイナリを保存／復元する ----
  function idbOpen() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open("chara-sheet", 1);
      req.onupgradeneeded = () => req.result.createObjectStore("kv");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  async function idbGet(key) {
    const idb = await idbOpen();
    return new Promise((resolve, reject) => {
      const req = idb.transaction("kv").objectStore("kv").get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }
  async function idbSet(key, value) {
    const idb = await idbOpen();
    return new Promise((resolve, reject) => {
      const tx = idb.transaction("kv", "readwrite");
      tx.objectStore("kv").put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  // ---- テーブル定義 ----
  // characters: キャラ本体（シートの中身は sheet_json に JSON で持つ）
  // scenarios : 通過シナリオ（1キャラに複数）
  // secrets   : 通過シナリオの秘匿情報（通過シナリオとは別枠）
  function createTables() {
    db.run(`
      CREATE TABLE IF NOT EXISTS characters (
        id TEXT PRIMARY KEY,
        system TEXT NOT NULL,
        name TEXT,
        occupation TEXT,
        sheet_json TEXT NOT NULL,
        updated_at TEXT
      );
      CREATE TABLE IF NOT EXISTS scenarios (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        character_id TEXT NOT NULL,
        name TEXT, date TEXT, kp TEXT, result TEXT, memo TEXT,
        sort INTEGER
      );
      CREATE TABLE IF NOT EXISTS secrets (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        character_id TEXT NOT NULL,
        name TEXT, memo TEXT,
        sort INTEGER
      );
    `);
  }

  // ---- 初期化: 保存済み DB があれば復元、なければ新規作成 ----
  async function init() {
    SQL = await initSqlJs({
      locateFile: file =>
        "https://cdnjs.cloudflare.com/ajax/libs/sql.js/1.10.3/" + file,
    });
    const saved = await idbGet("sqlite");
    db = saved ? new SQL.Database(new Uint8Array(saved)) : new SQL.Database();
    createTables();
    await persist();
  }

  // ---- 現在の DB を IndexedDB へ書き戻す ----
  async function persist() {
    await idbSet("sqlite", db.export());
  }

  // ---- 全キャラを読み込む（通過シナリオ・秘匿情報も一緒に） ----
  function loadAll() {
    const chars = [];
    const stmt = db.prepare("SELECT * FROM characters ORDER BY updated_at DESC");
    while (stmt.step()) {
      const row = stmt.getAsObject();
      const c = JSON.parse(row.sheet_json);
      c.scenarios = rowsOf("scenarios", c.id);
      c.secrets = rowsOf("secrets", c.id);
      chars.push(c);
    }
    stmt.free();
    return chars;
  }
  function rowsOf(table, characterId) {
    const rows = [];
    const stmt = db.prepare(
      `SELECT * FROM ${table} WHERE character_id = ? ORDER BY sort`);
    stmt.bind([characterId]);
    while (stmt.step()) rows.push(stmt.getAsObject());
    stmt.free();
    return rows;
  }

  // ---- 1キャラ保存（本体＋通過シナリオ＋秘匿情報をまとめて） ----
  async function saveCharacter(c) {
    const sheet = { ...c };
    delete sheet.scenarios;
    delete sheet.secrets;
    db.run("BEGIN");
    try {
      db.run(
        `INSERT INTO characters (id, system, name, occupation, sheet_json, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           system = excluded.system, name = excluded.name,
           occupation = excluded.occupation, sheet_json = excluded.sheet_json,
           updated_at = excluded.updated_at`,
        [c.id, c.system, c.name, c.occupation, JSON.stringify(sheet), c.updatedAt]);
      db.run("DELETE FROM scenarios WHERE character_id = ?", [c.id]);
      (c.scenarios || []).forEach((s, i) => db.run(
        `INSERT INTO scenarios (character_id, name, date, kp, result, memo, sort)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [c.id, s.name, s.date, s.kp, s.result, s.memo, i]));
      db.run("DELETE FROM secrets WHERE character_id = ?", [c.id]);
      (c.secrets || []).forEach((s, i) => db.run(
        `INSERT INTO secrets (character_id, name, memo, sort) VALUES (?, ?, ?, ?)`,
        [c.id, s.name, s.memo, i]));
      db.run("COMMIT");
    } catch (e) {
      db.run("ROLLBACK");
      throw e;
    }
    await persist();
  }

  // ---- 1キャラ削除 ----
  async function deleteCharacter(id) {
    db.run("DELETE FROM characters WHERE id = ?", [id]);
    db.run("DELETE FROM scenarios WHERE character_id = ?", [id]);
    db.run("DELETE FROM secrets WHERE character_id = ?", [id]);
    await persist();
  }

  // ---- 書き出し: .sqlite ファイルのバイナリを返す ----
  function exportBytes() {
    return db.export();
  }

  // ---- 読み込み: .sqlite ファイルで丸ごと置き換える ----
  async function importBytes(bytes) {
    db = new SQL.Database(new Uint8Array(bytes));
    createTables(); // 古い形式でも壊れないよう不足テーブルを補う
    await persist();
  }

  return { init, loadAll, saveCharacter, deleteCharacter, exportBytes, importBytes };
})();
