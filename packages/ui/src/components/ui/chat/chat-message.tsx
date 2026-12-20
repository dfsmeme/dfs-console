"use client";

import type { ReactElement, ReactNode } from "react";
import { ChatMessageFooter } from "./chat-message-layout";

// dfs: Only outgoing messages use this layout. The caller supplies the bubble or card.
export function ChatMessage({
  children,
  footer,
  label,
}: {
  children: ReactNode;
  footer?: ReactNode;
  label: string;
}): ReactElement {
  return (
    <article
      data-slot="chat-message"
      data-align="end"
      aria-label={label}
      className="group/message relative flex min-w-0 scroll-m-8 flex-col items-end gap-1 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {children}
      {footer && (
        <ChatMessageFooter className="w-full text-xs">{footer}</ChatMessageFooter>
      )}
    </article>
  );
}
