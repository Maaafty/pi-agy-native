import type { Context, Message, ToolResultMessage, UserMessage } from "@earendil-works/pi-ai";
import type { SessionState } from "./session.js";
import { canContinue } from "./session.js";

export interface PromptPlan {
  prompt: string;
  conversationId?: string;
  continuing: boolean;
}

export function buildPrompt(context: Context, state: SessionState | undefined): PromptPlan {
  if (canContinue(state, context)) {
    const unsynced = context.messages.slice(state!.expectedPrefixCount);
    return {
      prompt: continuationPrompt(unsynced),
      conversationId: state!.conversationId,
      continuing: true,
    };
  }

  return {
    prompt: seedPrompt(context),
    continuing: false,
  };
}

function seedPrompt(context: Context): string {
  if (context.messages.length === 1 && context.messages[0]?.role === "user") {
    return renderMessage(context.messages[0], false);
  }
  if (context.messages.length === 0) return "";
  return [
    "Conversation context from the host UI follows. Continue naturally from it and handle the latest user request.",
    ...context.messages.map((message) => renderMessage(message)),
  ].join("\n\n");
}

function continuationPrompt(messages: readonly Message[]): string {
  if (messages.length === 0) return "Continue from the current Antigravity conversation and respond to the latest Pi request.";
  if (messages.length === 1 && messages[0]?.role === "user") {
    return renderMessage(messages[0], false);
  }
  return [
    "The Pi host has additional conversation context since your previous turn. Incorporate it before handling the latest request:",
    ...messages.map((message) => renderMessage(message)),
  ].join("\n\n");
}

function renderMessage(message: Message, withLabel = true): string {
  const label = message.role === "toolResult" ? `TOOL RESULT (${message.toolName})` : message.role.toUpperCase();
  let body = "";
  if (message.role === "user") {
    body = renderUserContent(message.content);
  } else if (message.role === "assistant") {
    body = message.content.map((block) => {
      if (block.type === "text") return block.text;
      if (block.type === "thinking") return `[thinking omitted from execution instructions]\n${block.thinking}`;
      return `[Pi tool call: ${block.name} ${JSON.stringify(block.arguments)}]`;
    }).join("\n");
  } else {
    body = renderUserContent(message.content);
  }
  return withLabel ? `[${label}]\n${body}` : body;
}

function renderUserContent(content: UserMessage["content"] | ToolResultMessage["content"]): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return String(content ?? "");
  return content.map((part) => {
    if (part?.type === "text") return String(part.text ?? "");
    if (part?.type === "image") return `[image omitted by pi-agy-native: ${part.mimeType ?? "unknown"}]`;
    return "";
  }).filter(Boolean).join("\n");
}
