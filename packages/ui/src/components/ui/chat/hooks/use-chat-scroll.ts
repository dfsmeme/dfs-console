"use client";

import { useCallback, useLayoutEffect, useRef, useState } from "react";

export type ChatScrollOptions = {
  active?: boolean;
  itemCount: number;
  layoutKey?: string | number;
};

export function useChatScroll({
  active = true,
  itemCount,
  layoutKey,
}: ChatScrollOptions) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const atBottomRef = useRef(true);
  const [showJump, setShowJump] = useState(false);

  // biome-ignore lint/correctness/useExhaustiveDependencies: Follow content changes before scroll events can misinterpret the new height.
  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!active || !viewport) return;
    // Follow before a scroll event can interpret newly added height as scrolling away.
    if (atBottomRef.current) {
      viewport.scrollTop = viewport.scrollHeight;
      setShowJump(false);
    } else {
      setShowJump(
        viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight > 64,
      );
    }
  }, [active, itemCount, layoutKey]);

  // dfs: ChatConversation observes the viewport once. Approval cards customize this step.
  const onResize = (): void => {
    const viewport = viewportRef.current;
    if (viewport && atBottomRef.current) viewport.scrollTop = viewport.scrollHeight;
  };

  const updatePosition = (): void => {
    const viewport = viewportRef.current;
    atBottomRef.current = Boolean(
      viewport &&
        viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight < 64,
    );
  };

  const onScroll = (): void => {
    updatePosition();
    setShowJump(!atBottomRef.current);
  };

  const resetScroll = useCallback(() => {
    atBottomRef.current = true;
    setShowJump(false);
    requestAnimationFrame(() => {
      const viewport = viewportRef.current;
      if (viewport) viewport.scrollTop = viewport.scrollHeight;
    });
  }, []);

  const scrollToLatest = (): void => {
    atBottomRef.current = true;
    const viewport = viewportRef.current;
    viewport?.scrollTo({
      top: viewport.scrollHeight,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth",
    });
  };

  return {
    active,
    onResize,
    viewportRef,
    atBottomRef,
    showJump,
    onScroll,
    resetScroll,
    updatePosition,
    scrollToLatest,
  };
}

export type ChatScrollController = ReturnType<typeof useChatScroll>;
