import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { getConfig } from '../config/env.js';

let dbInstance = null;

/**
 * Opens or returns the singleton SQLite database connection.
 * Supports `:memory:` or a custom file path for tests.
 */
export function openDatabase(customPath) {
  const dbPath = customPath || getConfig().databasePath;
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA journal_mode = WAL;');
  dbInstance = db;
  return db;
}

export function getDb() {
  if (!dbInstance) {
    return openDatabase();
  }
  return dbInstance;
}

export function setDb(db) {
  dbInstance = db;
}

export function closeDatabase() {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}
