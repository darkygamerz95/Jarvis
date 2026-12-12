import { db } from "../database.ts";

export interface MemoryRecord {
  id: number;
  category: string;
  key: string;
  value: string;
  importance: number;
  created_at: string;
  updated_at: string;
}

export interface NoteRecord {
  id: number;
  title: string;
  content: string;
  tags: string;
  created_at: string;
  updated_at: string;
}

export interface TaskRecord {
  id: number;
  title: string;
  type: string;
  due_at: string | null;
  completed: number;
  created_at: string;
}

export interface ProactiveAlert {
  id: string;
  type: "battery" | "reminder" | "briefing" | "routine";
  severity: "info" | "warning";
  title: string;
  message: string;
}

export function listMemories(): MemoryRecord[] {
  return db
    .prepare("SELECT * FROM memories ORDER BY importance DESC, updated_at DESC")
    .all() as unknown as MemoryRecord[];
}

export function createMemory(
  category: string,
  key: string,
  value: string,
  importance = 3
): MemoryRecord {
  const safeImp = Math.min(5, Math.max(1, Number(importance) || 3));
  const info = db
    .prepare("INSERT INTO memories (category, key, value, importance) VALUES (?, ?, ?, ?)")
    .run(category || "fact", key.trim(), value.trim(), safeImp);
  return db
    .prepare("SELECT * FROM memories WHERE id = ?")
    .get(info.lastInsertRowid) as unknown as MemoryRecord;
}

export function updateMemory(
  id: number,
  patch: { category?: string; key?: string; value?: string; importance?: number }
): MemoryRecord | null {
  const existing = db
    .prepare("SELECT * FROM memories WHERE id = ?")
    .get(id) as unknown as MemoryRecord | undefined;
  if (!existing) return null;

  const category = patch.category?.trim() || existing.category;
  const key = patch.key?.trim() || existing.key;
  const value = patch.value?.trim() || existing.value;
  const importance =
    typeof patch.importance === "number"
      ? Math.min(5, Math.max(1, patch.importance))
      : existing.importance;

  db.prepare(
    "UPDATE memories SET category = ?, key = ?, value = ?, importance = ?, updated_at = datetime('now') WHERE id = ?"
  ).run(category, key, value, importance, id);

  return db
    .prepare("SELECT * FROM memories WHERE id = ?")
    .get(id) as unknown as MemoryRecord;
}

export function deleteMemory(id: number): void {
  db.prepare("DELETE FROM memories WHERE id = ?").run(id);
}

export function listNotes(): NoteRecord[] {
  return db
    .prepare("SELECT * FROM notes ORDER BY updated_at DESC")
    .all() as unknown as NoteRecord[];
}

export function createNote(title: string, content: string, tags = ""): NoteRecord {
  const cleanTitle = title.trim() || content.trim().slice(0, 40) || "Untitled Note";
  const info = db
    .prepare("INSERT INTO notes (title, content, tags) VALUES (?, ?, ?)")
    .run(cleanTitle, content.trim(), tags.trim());
  return db
    .prepare("SELECT * FROM notes WHERE id = ?")
    .get(info.lastInsertRowid) as unknown as NoteRecord;
}

export function updateNote(
  id: number,
  patch: { title?: string; content?: string; tags?: string }
): NoteRecord | null {
  const existing = db
    .prepare("SELECT * FROM notes WHERE id = ?")
    .get(id) as unknown as NoteRecord | undefined;
  if (!existing) return null;

  db.prepare(
    "UPDATE notes SET title = ?, content = ?, tags = ?, updated_at = datetime('now') WHERE id = ?"
  ).run(
    patch.title?.trim() || existing.title,
    patch.content?.trim() || existing.content,
    typeof patch.tags === "string" ? patch.tags.trim() : existing.tags,
    id
  );
  return db.prepare("SELECT * FROM notes WHERE id = ?").get(id) as unknown as NoteRecord;
}

export function deleteNote(id: number): void {
  db.prepare("DELETE FROM notes WHERE id = ?").run(id);
}

export function searchNotes(query: string): NoteRecord[] {
  const clean = query.trim().toLowerCase();
  if (!clean) return listNotes().slice(0, 8);
  const pattern = `%${clean}%`;
  return db
    .prepare(
      `SELECT * FROM notes
       WHERE LOWER(title) LIKE ? OR LOWER(content) LIKE ? OR LOWER(tags) LIKE ?
       ORDER BY updated_at DESC LIMIT 10`
    )
    .all(pattern, pattern, pattern) as unknown as NoteRecord[];
}

export function listTasks(): TaskRecord[] {
  return db
    .prepare("SELECT * FROM tasks ORDER BY completed ASC, id DESC")
    .all() as unknown as TaskRecord[];
}

export function createTask(title: string, type = "task", dueAt: string | null = null): TaskRecord {
  const info = db
    .prepare("INSERT INTO tasks (title, type, due_at) VALUES (?, ?, ?)")
    .run(title.trim(), type.trim() || "task", dueAt);
  return db
    .prepare("SELECT * FROM tasks WHERE id = ?")
    .get(info.lastInsertRowid) as unknown as TaskRecord;
}

export function recordAppLaunch(appName: string, packageName = ""): void {
  const cleanName = appName.trim();
  if (!cleanName) return;
  const key = cleanName.toLowerCase();
  db.prepare(
    `INSERT INTO app_usage (app_key, app_name, package_name, launch_count, last_launched_at)
     VALUES (?, ?, ?, 1, datetime('now'))
     ON CONFLICT(app_key) DO UPDATE SET
       app_name = excluded.app_name,
       package_name = CASE WHEN excluded.package_name != '' THEN excluded.package_name ELSE app_usage.package_name END,
       launch_count = app_usage.launch_count + 1,
       last_launched_at = datetime('now')`
  ).run(key, cleanName, packageName.trim());
}

export function getFrequentApps(limit = 8): Array<{
  app_name: string;
  package_name: string;
  launch_count: number;
  last_launched_at: string;
}> {
  return db
    .prepare(
      "SELECT app_name, package_name, launch_count, last_launched_at FROM app_usage ORDER BY launch_count DESC, last_launched_at DESC LIMIT ?"
    )
    .all(limit) as Array<{
    app_name: string;
    package_name: string;
    launch_count: number;
    last_launched_at: string;
  }>;
}

export function getBrainContext() {
  const memories = db
    .prepare(
      "SELECT category, key, value, importance FROM memories ORDER BY importance DESC, updated_at DESC LIMIT 16"
    )
    .all() as Array<{ category: string; key: string; value: string; importance: number }>;

  const recentTurns = db
    .prepare("SELECT role, content FROM conversations ORDER BY id DESC LIMIT 12")
    .all()
    .reverse() as Array<{ role: string; content: string }>;

  const pendingTasks = db
    .prepare("SELECT id, title, type, due_at FROM tasks WHERE completed = 0 ORDER BY id DESC LIMIT 8")
    .all() as Array<{ id: number; title: string; type: string; due_at: string | null }>;

  const recentNotes = db
    .prepare("SELECT id, title, content, tags FROM notes ORDER BY updated_at DESC LIMIT 6")
    .all() as Array<{ id: number; title: string; content: string; tags: string }>;

  const contacts = db
    .prepare("SELECT name, phone, whatsapp, email FROM contacts LIMIT 25")
    .all() as Array<{ name: string; phone: string; whatsapp: string; email: string }>;

  const smartDevices = db
    .prepare("SELECT name, room, state FROM smart_devices LIMIT 20")
    .all() as Array<{ name: string; room: string; state: string }>;

  const routines = db
    .prepare("SELECT id, name, trigger_phrase, enabled FROM smart_routines WHERE enabled = 1 LIMIT 10")
    .all() as Array<{ id: number; name: string; trigger_phrase: string; enabled: number }>;

  const frequentApps = getFrequentApps(6);

  return {
    memories,
    recentTurns,
    pendingTasks,
    recentNotes,
    contacts,
    smartDevices,
    routines,
    frequentApps,
  };
}

export function getProactiveBriefing(telemetry: {
  batteryLevel?: number | null;
  isCharging?: boolean | null;
  temperatureC?: number | null;
}): {
  summary: string;
  alerts: ProactiveAlert[];
  pendingTasks: TaskRecord[];
  recentNotesCount: number;
  routinesCount: number;
} {
  const pendingTasks = db
    .prepare("SELECT * FROM tasks WHERE completed = 0 ORDER BY id DESC LIMIT 10")
    .all() as unknown as TaskRecord[];

  const notesCountRow = db.prepare("SELECT COUNT(*) as c FROM notes").get() as { c: number };
  const routines = db
    .prepare("SELECT name, trigger_phrase FROM smart_routines WHERE enabled = 1")
    .all() as Array<{ name: string; trigger_phrase: string }>;
  const projects = db
    .prepare("SELECT key, value FROM memories WHERE category IN ('project', 'routine', 'preference') ORDER BY importance DESC LIMIT 4")
    .all() as Array<{ key: string; value: string }>;

  const alerts: ProactiveAlert[] = [];

  if (
    typeof telemetry.batteryLevel === "number" &&
    telemetry.batteryLevel <= 20 &&
    telemetry.isCharging !== true
  ) {
    alerts.push({
      id: "battery-low",
      type: "battery",
      severity: "warning",
      title: "Battery Low",
      message: `Battery is at ${telemetry.batteryLevel}% and not charging. Consider enabling Battery Saver.`,
    });
  }

  if (typeof telemetry.temperatureC === "number" && telemetry.temperatureC >= 42) {
    alerts.push({
      id: "thermal-high",
      type: "battery",
      severity: "warning",
      title: "Thermal Warning",
      message: `Device temperature is ${telemetry.temperatureC}°C. Close background tasks if lagging.`,
    });
  }

  if (pendingTasks.length > 0) {
    const topTitles = pendingTasks
      .slice(0, 3)
      .map((t) => `${t.title}${t.due_at ? ` (${t.due_at})` : ""}`)
      .join(", ");
    alerts.push({
      id: "tasks-pending",
      type: "reminder",
      severity: "info",
      title: `${pendingTasks.length} Pending Item${pendingTasks.length === 1 ? "" : "s"}`,
      message: topTitles,
    });
  }

  const parts: string[] = [];
  if (pendingTasks.length > 0) {
    parts.push(
      `You have ${pendingTasks.length} open task${pendingTasks.length === 1 ? "" : "s"}, starting with ${pendingTasks[0].title}.`
    );
  } else {
    parts.push("You have no pending reminders right now.");
  }

  if (typeof telemetry.batteryLevel === "number") {
    parts.push(
      `Battery is at ${telemetry.batteryLevel}%${telemetry.isCharging ? " and charging" : ""}.`
    );
  }

  if (projects.length > 0) {
    parts.push(`Active context: ${projects[0].key} — ${projects[0].value}.`);
  }

  if (notesCountRow.c > 0) {
    parts.push(`${notesCountRow.c} saved note${notesCountRow.c === 1 ? "" : "s"} ready.`);
  }

  return {
    summary: parts.join(" "),
    alerts,
    pendingTasks,
    recentNotesCount: notesCountRow.c,
    routinesCount: routines.length,
  };
}
