import type {
  AssistantSettings,
  CommandExecutionResult,
  ContactItem,
  ParsedIntentClient,
} from "../types/jarvis";
import type { InlineVisionMode } from "../components/InlineVisionPanel";
import { executeSingleIntent } from "../modules/AndroidActionEngine";

export interface CommandRouterDeps {
  settings: AssistantSettings;
  contacts: ContactItem[];
  onStopSpeaking: () => void;
  onRefreshTelemetry: () => Promise<unknown>;
  onUpdateSettings: (patch: Partial<AssistantSettings>) => Promise<void>;
  onOpenVision: (vision: { mode: InlineVisionMode; prompt: string } | null) => void;
}

/**
 * Central Command Router:
 * Delegates single intents to AndroidActionEngine while preserving the existing CommandRouterDeps interface.
 */
export async function routeAndExecuteCommand(
  parsed: ParsedIntentClient,
  deps: CommandRouterDeps
): Promise<CommandExecutionResult> {
  return executeSingleIntent(parsed, deps);
}
