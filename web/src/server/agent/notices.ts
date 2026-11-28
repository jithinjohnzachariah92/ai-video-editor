/** Studio notices in a conversation: kept in its history and shown live (e.g. "Render finished"). */
import { now, type Notice } from "@/server/agent/agentEvents";
import { appendConversation } from "@/server/agent/conversationLog";
import { conversationKey, type Conversation } from "@/server/agent/conversations";
import { publish } from "@/server/agent/eventBus";
import { logger } from "@/server/logging/logger";

export const postNotice = (c: Conversation, notice: Notice): void => {
  const key = conversationKey(c);
  const event = { at: now(), kind: "notice" as const, ...notice };
  appendConversation(c, event);
  publish(key, event);
  logger.info(`studio ${key}`, notice.text);
};
