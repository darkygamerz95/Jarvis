import { ThinkingLevel, Type, type GoogleGenAI } from "@google/genai";
import { createMemory, createNote, createTask, searchNotes } from "./MemoryManager.ts";
import { runWebResearch } from "./WebResearchEngine.ts";

export type PlannedToolName =
  | "create_reminder"
  | "create_note"
  | "save_memory"
  | "search_notes"
  | "web_research"
  | "generate_study_material"
  | "open_app"
  | "open_website"
  | "open_deep_link"
  | "brightness_control"
  | "dnd_mode"
  | "set_alarm"
  | "draft_email"
  | "share_content"
  | "create_calendar_event"
  | "media_control"
  | "open_file_picker"
  | "post_notification";

export interface PlannedStep {
  stepIndex: number;
  title: string;
  tool: PlannedToolName;
  module: string;
  phase: "server" | "device";
  requiresPermission: string | null;
  requiresConfirmation: boolean;
  params: Record<string, string | number | boolean>;
}

export interface ExecutedPlanStepResult {
  stepIndex: number;
  title: string;
  tool: string;
  phase: "server" | "device";
  status: "executed" | "failed" | "skipped" | "pending_device";
  output: string;
  data?: Record<string, unknown>;
}

export interface TaskPlanOutput {
  goal: string;
  spokenIntro: string;
  steps: PlannedStep[];
  serverResults: ExecutedPlanStepResult[];
  deviceSteps: PlannedStep[];
  studyOutput?: string;
}

const SERVER_TOOLS = new Set<PlannedToolName>([
  "create_reminder",
  "create_note",
  "save_memory",
  "search_notes",
  "web_research",
  "generate_study_material",
]);

export function needsTaskPlan(rawText: string): boolean {
  const lower = rawText.toLowerCase();
  // Detect multi-step goals, routines, or compound instructions
  if (
    /\b(prepare everything|get ready for|plan my|set up my|organize my|study session|morning routine|night routine|bedtime routine|work session)\b/.test(
      lower
    )
  ) {
    return true;
  }
  const actionConnectors = (
    lower.match(/\b(and then|after that|also|plus)\b|,\s*(?:and\s+)?(?:open|set|create|turn|remind|find|summarize|quiz|draft|schedule|check)/g) ||
    []
  ).length;
  if (actionConnectors >= 1 && /\b(open|set|create|remind|note|quiz|summarize|research|brightness|dnd|do not disturb|alarm|email|calendar)\b/.test(lower)) {
    return true;
  }
  return false;
}

function buildOfflineStudyFallbackPlan(goal: string): PlannedStep[] {
  const topicMatch = goal.match(/(?:study(?:ing)?|learn(?:ing)?|revis(?:e|ing)|about|for)\s+(?:my\s+)?(.+?)(?:\s+session|$)/i);
  const topic = topicMatch?.[1]?.replace(/study\s*session/i, "").trim() || "Study Session";
  return [
    {
      stepIndex: 1,
      title: `Create reminder for ${topic}`,
      tool: "create_reminder",
      module: "productivity",
      phase: "server",
      requiresPermission: null,
      requiresConfirmation: false,
      params: { title: `Study session: ${topic}`, type: "reminder" },
    },
    {
      stepIndex: 2,
      title: `Find relevant notes for ${topic}`,
      tool: "search_notes",
      module: "productivity",
      phase: "server",
      requiresPermission: null,
      requiresConfirmation: false,
      params: { query: topic },
    },
    {
      stepIndex: 3,
      title: "Enable Do Not Disturb for focus",
      tool: "dnd_mode",
      module: "device",
      phase: "device",
      requiresPermission: "ACCESS_NOTIFICATION_POLICY",
      requiresConfirmation: false,
      params: { enabled: true },
    },
  ];
}

export async function generateTaskPlan(params: {
  ai: GoogleGenAI | null;
  goal: string;
  contextSummary: string;
  withRetry: <T>(fn: () => Promise<T>, maxRetries?: number) => Promise<T>;
}): Promise<PlannedStep[]> {
  const { ai, goal, contextSummary, withRetry } = params;
  if (!ai) {
    return buildOfflineStudyFallbackPlan(goal);
  }

  const prompt = `Break down the user's multi-step goal into an ordered list of concrete, realistic steps using ONLY supported tools.
Supported tools:
- create_reminder (params: title, dueAt)
- create_note (params: title, content, tags)
- save_memory (params: key, value, category)
- search_notes (params: query)
- web_research (params: query)
- generate_study_material (params: topic, includeQuiz=true)
- open_app (params: appName)
- open_website (params: url)
- open_deep_link (params: url)
- brightness_control (params: percent)
- dnd_mode (params: enabled)
- set_alarm (params: dueAt, title)
- draft_email (params: recipient, subject, body)
- share_content (params: title, text)
- create_calendar_event (params: title, description)
- media_control (params: action [play|pause|next|previous])
- open_file_picker (params: mimeType)
- post_notification (params: title, body)

Rules:
1. Only include steps relevant to the user's request. Keep between 2 and 6 steps.
2. Never invent unsupported capabilities (like silent reboot, private SMS sending without UI/confirmation, or background surveillance).
3. Set requiresConfirmation=true for set_alarm or external communication/calendar actions when appropriate.
4. For study sessions: create a study reminder, search saved notes, generate concise summary + 3-question quick revision quiz (via generate_study_material), and optionally enable Do Not Disturb or open a study app if installed/requested.

User goal: ${goal}
Context: ${contextSummary}`;

  try {
    const response = await withRetry(
      () =>
        ai.models.generateContent({
          model: "gemini-4-hydrogen",
          contents: prompt,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                steps: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      title: { type: Type.STRING },
                      tool: { type: Type.STRING },
                      module: { type: Type.STRING },
                      requiresPermission: { type: Type.STRING },
                      requiresConfirmation: { type: Type.BOOLEAN },
                      appName: { type: Type.STRING },
                      url: { type: Type.STRING },
                      query: { type: Type.STRING },
                      topic: { type: Type.STRING },
                      itemTitle: { type: Type.STRING },
                      content: { type: Type.STRING },
                      dueAt: { type: Type.STRING },
                      recipient: { type: Type.STRING },
                      subject: { type: Type.STRING },
                      enabled: { type: Type.BOOLEAN },
                      percent: { type: Type.NUMBER },
                      action: { type: Type.STRING },
                    },
                    required: ["title", "tool", "module"],
                  },
                },
              },
              required: ["steps"],
            },
          },
        }),
      1
    );

    const parsed = JSON.parse(response.text || "{}") as {
      steps?: Array<Record<string, unknown>>;
    };

    const rawSteps = Array.isArray(parsed.steps) ? parsed.steps : [];
    const allowed = new Set<string>([
      "create_reminder",
      "create_note",
      "save_memory",
      "search_notes",
      "web_research",
      "generate_study_material",
      "open_app",
      "open_website",
      "open_deep_link",
      "brightness_control",
      "dnd_mode",
      "set_alarm",
      "draft_email",
      "share_content",
      "create_calendar_event",
      "media_control",
      "open_file_picker",
      "post_notification",
    ]);

    const normalized: PlannedStep[] = rawSteps
      .filter((s) => allowed.has(String(s.tool || "")))
      .slice(0, 6)
      .map((s, idx) => {
        const tool = String(s.tool) as PlannedToolName;
        const stepParams: Record<string, string | number | boolean> = {};
        if (typeof s.appName === "string" && s.appName) stepParams.appName = s.appName;
        if (typeof s.url === "string" && s.url) stepParams.url = s.url;
        if (typeof s.query === "string" && s.query) stepParams.query = s.query;
        if (typeof s.topic === "string" && s.topic) stepParams.topic = s.topic;
        if (typeof s.itemTitle === "string" && s.itemTitle) stepParams.title = s.itemTitle;
        if (typeof s.content === "string" && s.content) stepParams.content = s.content;
        if (typeof s.dueAt === "string" && s.dueAt) stepParams.dueAt = s.dueAt;
        if (typeof s.recipient === "string" && s.recipient) stepParams.recipient = s.recipient;
        if (typeof s.subject === "string" && s.subject) stepParams.subject = s.subject;
        if (typeof s.enabled === "boolean") stepParams.enabled = s.enabled;
        if (typeof s.percent === "number") stepParams.percent = s.percent;
        if (typeof s.action === "string" && s.action) stepParams.action = s.action;

        return {
          stepIndex: idx + 1,
          title: String(s.title || `Step ${idx + 1}`),
          tool,
          module: String(s.module || "productivity"),
          phase: SERVER_TOOLS.has(tool) ? "server" : "device",
          requiresPermission:
            typeof s.requiresPermission === "string" && s.requiresPermission.trim()
              ? s.requiresPermission.trim()
              : null,
          requiresConfirmation: Boolean(s.requiresConfirmation) || tool === "set_alarm",
          params: stepParams,
        };
      });

    return normalized.length > 0 ? normalized : buildOfflineStudyFallbackPlan(goal);
  } catch {
    return buildOfflineStudyFallbackPlan(goal);
  }
}

export async function executeTaskPlan(params: {
  ai: GoogleGenAI | null;
  goal: string;
  contextSummary: string;
  withRetry: <T>(fn: () => Promise<T>, maxRetries?: number) => Promise<T>;
}): Promise<TaskPlanOutput> {
  const steps = await generateTaskPlan(params);
  const deviceSteps = steps.filter((s) => s.phase === "device");
  const serverSteps = steps.filter((s) => s.phase === "server");
  const studyPieces: Array<{ stepIndex: number; text: string }> = [];

  const serverResults: ExecutedPlanStepResult[] = await Promise.all(
    serverSteps.map(async (step): Promise<ExecutedPlanStepResult> => {
      try {
        if (step.tool === "create_reminder") {
          const title = String(step.params.title || params.goal.slice(0, 60));
          const dueAt = step.params.dueAt ? String(step.params.dueAt) : null;
          const created = createTask(title, "reminder", dueAt);
          return {
            stepIndex: step.stepIndex,
            title: step.title,
            tool: step.tool,
            phase: "server",
            status: "executed",
            output: `Saved reminder "${created.title}".`,
            data: { taskId: created.id },
          };
        }
        if (step.tool === "create_note") {
          const title = String(step.params.title || "Study Note");
          const content = String(step.params.content || params.goal);
          const created = createNote(title, content, "planner");
          return {
            stepIndex: step.stepIndex,
            title: step.title,
            tool: step.tool,
            phase: "server",
            status: "executed",
            output: `Saved note "${created.title}".`,
            data: { noteId: created.id },
          };
        }
        if (step.tool === "save_memory") {
          const key = String(step.params.title || step.params.topic || "Routine Preference");
          const value = String(step.params.content || params.goal);
          const created = createMemory("routine", key, value, 4);
          return {
            stepIndex: step.stepIndex,
            title: step.title,
            tool: step.tool,
            phase: "server",
            status: "executed",
            output: `Saved memory "${created.key}".`,
            data: { memoryId: created.id },
          };
        }
        if (step.tool === "search_notes") {
          const q = String(step.params.query || step.params.topic || "");
          const matches = searchNotes(q);
          const output =
            matches.length > 0
              ? `Found ${matches.length} note(s): ${matches
                  .slice(0, 3)
                  .map((n) => n.title)
                  .join(", ")}.`
              : `No saved notes matched "${q || "your topic"}".`;
          if (matches.length > 0) {
            studyPieces.push({
              stepIndex: step.stepIndex,
              text: `Notes found: ${matches.slice(0, 2).map((n) => `${n.title}: ${n.content.slice(0, 120)}`).join(" | ")}`,
            });
          }
          return {
            stepIndex: step.stepIndex,
            title: step.title,
            tool: step.tool,
            phase: "server",
            status: "executed",
            output,
            data: { count: matches.length },
          };
        }
        if (step.tool === "web_research") {
          const q = String(step.params.query || step.params.topic || params.goal);
          if (!params.ai) {
            return {
              stepIndex: step.stepIndex,
              title: step.title,
              tool: step.tool,
              phase: "server",
              status: "failed",
              output: "Web research requires online Gemini API access.",
            };
          }
          const research = await runWebResearch({
            ai: params.ai,
            query: q,
            withRetry: params.withRetry,
          });
          studyPieces.push({ stepIndex: step.stepIndex, text: research.answer });
          return {
            stepIndex: step.stepIndex,
            title: step.title,
            tool: step.tool,
            phase: "server",
            status: "executed",
            output: research.answer,
            data: { sourcesCount: research.sources.length },
          };
        }
        if (step.tool === "generate_study_material") {
          const topic = String(step.params.topic || step.params.query || params.goal);
          if (!params.ai) {
            return {
              stepIndex: step.stepIndex,
              title: step.title,
              tool: step.tool,
              phase: "server",
              status: "failed",
              output: "Generating summaries and quizzes requires online Gemini access.",
            };
          }
          const studyRes = await params.withRetry(
            () =>
              params.ai!.models.generateContent({
                model: "gemini-4-hydrogen",
                contents: `Prepare a brief, spoken-friendly study overview (3 concise key points) plus 3 quick revision quiz questions (without spoiling answers immediately) for: ${topic}`,
                config: {
                  thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                  systemInstruction:
                    "You are J.A.R.V.I.S. Keep the study overview crisp, structured, and easy to follow.",
                },
              }),
            1
          );
          const text = studyRes.text?.trim() || "Study summary prepared.";
          studyPieces.push({ stepIndex: step.stepIndex, text });
          return {
            stepIndex: step.stepIndex,
            title: step.title,
            tool: step.tool,
            phase: "server",
            status: "executed",
            output: text,
          };
        }
        return {
          stepIndex: step.stepIndex,
          title: step.title,
          tool: step.tool,
          phase: "server",
          status: "skipped",
          output: "Unsupported server step.",
        };
      } catch (err: unknown) {
        return {
          stepIndex: step.stepIndex,
          title: step.title,
          tool: step.tool,
          phase: "server",
          status: "failed",
          output: err instanceof Error ? err.message : "Step execution failed.",
        };
      }
    })
  );

  serverResults.sort((a, b) => a.stepIndex - b.stepIndex);
  studyPieces.sort((a, b) => a.stepIndex - b.stepIndex);

  const completedCount = serverResults.filter((r) => r.status === "executed").length;
  const spokenIntro =
    deviceSteps.length > 0
      ? `Prepared ${completedCount} task step${completedCount === 1 ? "" : "s"} and queued ${deviceSteps.length} device action${deviceSteps.length === 1 ? "" : "s"}.`
      : `Completed ${completedCount} of ${serverResults.length} planned steps.`;

  return {
    goal: params.goal,
    spokenIntro,
    steps,
    serverResults,
    deviceSteps,
    studyOutput: studyPieces.length > 0 ? studyPieces.map((p) => p.text).join("\n\n") : undefined,
  };
}
