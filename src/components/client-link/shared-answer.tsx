"use client";

import { MessageContent } from "@/components/chat/message-content";

/** An answer on the page behind a link, drawn in the reader's browser: what draws it there (components/chat/answer-block.tsx) turns, opens and counts. */
export function SharedAnswer({ content }: { content: string }) {
  return <MessageContent content={content} />;
}
