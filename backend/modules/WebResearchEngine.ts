import net from "node:net";
import type { GoogleGenAI } from "@google/genai";

export interface ResearchSource {
  uri: string;
  title?: string;
}

export interface WebResearchResult {
  answer: string;
  sources: ResearchSource[];
  verifiedWithSearch: boolean;
  mode: "search" | "news" | "weather" | "fact_check" | "summary";
}

export function validateExternalHttpUrl(rawUrl: string): URL {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("Only http and https schemes are supported.");
  }
  const hostname = parsed.hostname.toLowerCase();
  if (
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "::1" ||
    hostname.endsWith(".local")
  ) {
    throw new Error(
      "Server proxy blocks loopback/local hostnames. Use a public HTTPS URL."
    );
  }
  if (net.isIPv4(hostname)) {
    const parts = hostname.split(".").map(Number);
    if (
      parts[0] === 10 ||
      parts[0] === 127 ||
      (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) ||
      (parts[0] === 192 && parts[1] === 168) ||
      (parts[0] === 169 && parts[1] === 254)
    ) {
      throw new Error("Server proxy blocks private/link-local IP addresses.");
    }
  }
  return parsed;
}

export function inferResearchMode(query: string): WebResearchResult["mode"] {
  const lower = query.toLowerCase();
  if (/\b(weather|forecast|rain|humidity|temperature outside)\b/.test(lower)) return "weather";
  if (/\b(news|headlines|breaking|top stories|today in)\b/.test(lower)) return "news";
  if (/\b(fact check|is it true|verify whether|debunk|did .+ really)\b/.test(lower)) return "fact_check";
  if (/\b(summarize|summary|research|brief me on|explain)\b/.test(lower)) return "summary";
  return "search";
}

export async function runWebResearch(params: {
  ai: GoogleGenAI;
  query: string;
  mode?: WebResearchResult["mode"];
  withRetry: <T>(fn: () => Promise<T>, maxRetries?: number) => Promise<T>;
}): Promise<WebResearchResult> {
  const { ai, query, withRetry } = params;
  const mode = params.mode || inferResearchMode(query);

  const modePrompt =
    mode === "fact_check"
      ? "Fact-check the claim using live web search. State clearly whether verified sources support, contradict, or cannot confirm it. Distinguish verified findings from uncertainty."
      : mode === "news"
        ? "Summarize the latest verified news clearly in 2 to 4 crisp spoken-friendly sentences."
        : mode === "weather"
          ? "Report current verified weather conditions concisely (temperature, conditions, rain chance if relevant) in 1 to 2 short sentences."
          : "Provide an accurate, concise research summary based on live search results in 2 to 4 spoken-friendly sentences. Never fabricate citations or unverified claims.";

  const callSearch = (model: string, enableSearch: boolean) =>
    ai.models.generateContent({
      model,
      contents: query,
      config: {
        systemInstruction: `You are J.A.R.V.I.S. Web Intelligence. ${modePrompt}`,
        ...(enableSearch ? { tools: [{ googleSearch: {} }] } : {}),
      },
    });

  let response;
  let usedSearch = true;
  try {
    response = await withRetry(() => callSearch("gemini-4-hydrogen", true), 1);
  } catch {
    try {
      usedSearch = false;
      response = await withRetry(() => callSearch("gemini-4-hydrogen", false), 0);
    } catch {
      usedSearch = false;
      response = await withRetry(() => callSearch("gemini-3.5-flash-lite", false), 0);
    }
  }

  const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
  const sources: ResearchSource[] = chunks
    .map((c: { web?: { uri?: string; title?: string } }) => c.web)
    .filter((w): w is { uri: string; title?: string } => Boolean(w?.uri));

  const verifiedWithSearch = usedSearch && sources.length > 0;
  let answer = response.text?.trim() || "No grounded information was returned.";
  if (!verifiedWithSearch && !/unverified|general knowledge|could not verify/i.test(answer)) {
    answer = `${answer} (Note: Live web citations were unavailable for this response, so this reflects general knowledge rather than a live search check.)`;
  }

  return {
    answer,
    sources,
    verifiedWithSearch,
    mode,
  };
}
