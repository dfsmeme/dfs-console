"use client";

import { type ComponentProps, type ReactElement, type ReactNode, useEffect, useEffectEvent } from "react";
import { cn } from "../../../lib/utils";
import {
  ScrollAreaPrimitive,
  ScrollBar,
} from "../scroll-area";
import { ChatJumpToLatestButton } from "./chat-jump-to-latest-button";
import type { ChatScrollController } from "./hooks/use-chat-scroll";

export type ChatConversationProps = ComponentProps<"div"> & {
  scroll: ChatScrollController;
  label: string;
  jumpLabel: ReactNode;
  contentClassName?: string;
  /** "off" when the caller announces arrivals itself, e.g. so paged-in history isn't read out. */
  live?: "polite" | "off";
  /** dfs: false drops the edge fades, for columns whose background isn't the popover's. */
  fade?: boolean;
};

export function ChatConversation({
  scroll,
  label,
  jumpLabel,
  contentClassName,
  children,
  live,
  fade = true,
  className,
  ...props
}: ChatConversationProps): ReactElement {
  const { active, viewportRef } = scroll;
  const onResize = useEffectEvent(scroll.onResize);
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!active || !viewport) return;
    const observer = new ResizeObserver(onResize);
    observer.observe(viewport);
    if (viewport.firstElementChild) observer.observe(viewport.firstElementChild);
    return () => observer.disconnect();
  }, [active, viewportRef]);

  return (
    <div
      data-slot="chat-conversation"
      className={cn("relative isolate flex min-h-0 flex-1 flex-col", className)}
      {...props}
    >
      <ScrollAreaPrimitive.Root
        className={cn(
          "size-full min-h-0 touch-auto",
          fade &&
            "before:pointer-events-none before:absolute before:inset-x-0 before:top-0 before:z-10 before:h-6 before:bg-linear-to-b before:from-popover before:to-transparent before:opacity-0 before:content-[''] after:pointer-events-none after:absolute after:inset-x-0 after:bottom-0 after:z-10 after:h-6 after:bg-linear-to-t after:from-popover after:to-transparent after:opacity-0 after:content-[''] data-overflow-y-end:after:opacity-100 data-overflow-y-start:before:opacity-100",
        )}
      >
        <ScrollAreaPrimitive.Viewport
          ref={viewportRef}
          role="log"
          aria-label={label}
          aria-live={live}
          aria-relevant="additions text"
          data-slot="scroll-area-viewport"
          className="h-full rounded-[inherit] outline-none transition-shadow focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset data-has-overflow-y:overscroll-y-contain data-has-overflow-x:overscroll-x-contain"
          onScroll={scroll.onScroll}
        >
          <ScrollAreaPrimitive.Content
            data-slot="scroll-area-content"
            className={cn("px-4 pb-4", contentClassName)}
            style={{ minWidth: 0 }}
          >
            {children}
          </ScrollAreaPrimitive.Content>
        </ScrollAreaPrimitive.Viewport>
        {/* dfs: Keep the viewport before a stable sibling as the scrollbar and jump button appear. */}
        <div
          className={cn(
            "pointer-events-none absolute inset-x-0 bottom-0 z-30 flex justify-center pb-3 empty:hidden",
            fade && "bg-linear-to-t from-background from-45% to-transparent pt-8",
          )}
        >
          {scroll.showJump && (
            <ChatJumpToLatestButton onClick={scroll.scrollToLatest}>
              {jumpLabel}
            </ChatJumpToLatestButton>
          )}
        </div>
        <ScrollBar orientation="vertical" />
        <ScrollBar orientation="horizontal" />
        <ScrollAreaPrimitive.Corner data-slot="scroll-area-corner" />
      </ScrollAreaPrimitive.Root>
    </div>
  );
}
