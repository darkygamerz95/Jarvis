import { DatabaseSync } from "node:sqlite";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const DATA_DIR = path.resolve(process.cwd(), "data");
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, "jarvis.sqlite");
export const db = new DatabaseSync(DB_PATH);

// Derive an in-memory fallback encryption key if JARVIS_ENCRYPTION_KEY is not set
const ENCRYPTION_SECRET = crypto
  .createHash("sha256")
  .update(process.env.JARVIS_ENCRYPTION_KEY || process.env.GEMINI_API_KEY || crypto.randomBytes(32).toString("hex"))
  .digest();

export function encryptSecret(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", ENCRYPTION_SECRET, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("hex")}:${tag.toString("hex")}:${encrypted.toString("hex")}`;
}

export function decryptSecret(payload: string): string | null {
  try {
    const parts = payload.split(":");
    if (parts.length !== 3) return null;
    const iv = Buffer.from(parts[0], "hex");
    const tag = Buffer.from(parts[1], "hex");
    const encrypted = Buffer.from(parts[2], "hex");
    const decipher = crypto.createDecipheriv("aes-256-gcm", ENCRYPTION_SECRET, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

export function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function initDatabase(): void {
  db.exec(`
    PRAGMA journal_mode = WAL;

    CREATE TABLE IF NOT EXISTS memories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category TEXT NOT NULL DEFAULT 'fact',
      key TEXT NOT NULL,
      value TEXT NOT NULL,
      importance INTEGER NOT NULL DEFAULT 3,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS conversations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      intent TEXT,
      mode TEXT DEFAULT 'cloud',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'task',
      due_at TEXT,
      completed INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      tags TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS command_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      raw_command TEXT NOT NULL,
      intent TEXT NOT NULL,
      target_module TEXT NOT NULL,
      status TEXT NOT NULL,
      requires_confirmation INTEGER NOT NULL DEFAULT 0,
      metadata_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS contacts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      whatsapp TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS smart_devices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entity_id TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      room TEXT NOT NULL DEFAULT 'Living Room',
      type TEXT NOT NULL DEFAULT 'light',
      state TEXT NOT NULL DEFAULT 'off',
      brightness INTEGER NOT NULL DEFAULT 100,
      source TEXT NOT NULL DEFAULT 'local',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS smart_routines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      trigger_phrase TEXT NOT NULL,
      actions_json TEXT NOT NULL DEFAULT '[]',
      enabled INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS smart_hub_config (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      base_url TEXT NOT NULL DEFAULT '',
      encrypted_token TEXT NOT NULL DEFAULT '',
      connected INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS gaming_profiles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      package_name TEXT NOT NULL UNIQUE,
      game_name TEXT NOT NULL,
      target_profile TEXT NOT NULL DEFAULT 'performance',
      dnd_auto INTEGER NOT NULL DEFAULT 1,
      brightness_lock INTEGER NOT NULL DEFAULT 85,
      refresh_rate_target INTEGER NOT NULL DEFAULT 90,
      notes TEXT NOT NULL DEFAULT '',
      total_minutes INTEGER NOT NULL DEFAULT 0,
      last_played_at TEXT
    );

    CREATE TABLE IF NOT EXISTS gaming_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      game_name TEXT NOT NULL,
      duration_minutes INTEGER NOT NULL DEFAULT 0,
      avg_battery_drop INTEGER NOT NULL DEFAULT 0,
      peak_thermal_state TEXT NOT NULL DEFAULT 'Nominal',
      network_rtt_ms INTEGER NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      started_at TEXT NOT NULL DEFAULT (datetime('now')),
      ended_at TEXT
    );

    CREATE TABLE IF NOT EXISTS companion_devices (
      id TEXT PRIMARY KEY,
      device_name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'companion',
      token_hash TEXT NOT NULL,
      paired_at TEXT NOT NULL DEFAULT (datetime('now')),
      last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
      battery_level INTEGER,
      is_charging INTEGER DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'offline'
    );

    CREATE TABLE IF NOT EXISTS companion_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      from_device_id TEXT NOT NULL,
      to_device_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      payload_json TEXT NOT NULL DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'delivered',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS assistant_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS app_usage (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      app_key TEXT NOT NULL UNIQUE,
      app_name TEXT NOT NULL,
      package_name TEXT NOT NULL DEFAULT '',
      launch_count INTEGER NOT NULL DEFAULT 1,
      last_launched_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  // Seed default assistant settings if empty
  const defaultSettings: Record<string, string> = {
    voiceSpeed: "1.0",
    voicePitch: "0.92",
    voiceVolume: "0.9",
    voiceAutoSpeak: "true",
    wakeWordEnabled: "true",
    continuousMode: "false",
    ttsEngine: "auto",
    offlinePriority: "false",
    deviceMode: "master",
    confirmMessages: "true",
    confirmCalls: "true",
    confirmPower: "true",
    confirmCompanion: "true",
    confirmSmartHome: "false",
    proactiveBriefing: "true",
  };

  const insertSetting = db.prepare(
    "INSERT OR IGNORE INTO assistant_settings (key, value) VALUES (?, ?)"
  );
  for (const [k, v] of Object.entries(defaultSettings)) {
    insertSetting.run(k, v);
  }

  // Seed starter game profiles for Android Realme smartphone if empty
  const gameCount = db.prepare("SELECT COUNT(*) as c FROM gaming_profiles").get() as { c: number };
  if (gameCount.c === 0) {
    const insertGame = db.prepare(
      `INSERT INTO gaming_profiles (package_name, game_name, target_profile, dnd_auto, brightness_lock, refresh_rate_target, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    insertGame.run(
      "com.mojang.minecraftpe",
      "Minecraft",
      "performance",
      1,
      85,
      90,
      "Close heavy background apps and cap render distance at 12 chunks for 6 GB RAM stability."
    );
    insertGame.run(
      "com.pubg.imobile",
      "BGMI",
      "performance",
      1,
      90,
      90,
      "Enable Do Not Disturb and switch to 5 GHz Wi-Fi to minimize ping jitter."
    );
    insertGame.run(
      "com.HoYoverse.GenshinImpact",
      "Genshin Impact",
      "balanced",
      1,
      75,
      60,
      "Medium shadows + 60 FPS cap prevents thermal throttling on 6 GB RAM devices."
    );
  }
}

export function getSettingsMap(): Record<string, string> {
  const rows = db.prepare("SELECT key, value FROM assistant_settings").all() as Array<{
    key: string;
    value: string;
  }>;
  const map: Record<string, string> = {};
  for (const r of rows) {
    map[r.key] = r.value;
  }
  return map;
}
