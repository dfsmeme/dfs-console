"use client";

import { ArrowDownIcon } from "lucide-react";
import type { ReactElement } from "react";
import { cn } from "../../../lib/utils";
import { Button, type ButtonProps } from "../button";

export type ChatJumpToLatestButtonProps = Omit<
  ButtonProps,
  "children" | "size" | "variant"
> & {
  children: string;
};

export function ChatJumpToLatestButton({
  className,
  children,
  ...props
}: ChatJumpToLatestButtonProps): ReactElement {
  return (
    // dfs: Collapse the label in narrow chat headers without changing the log height.
    <div
      data-slot="chat-jump-to-latest"
      className="shrink-0"
    >
      <Button
        aria-label={children}
        title={children}
        variant="outline"
        size="xs"
        className={cn(
          "gap-2 rounded-full before:rounded-full @max-[360px]/conversation:size-6 @max-[360px]/conversation:p-0",
          className,
        )}
        {...props}
      >
        <ArrowDownIcon aria-hidden="true" />
        <span className="@max-[360px]/conversation:hidden">{children}</span>
      </Button>
    </div>
  );
}
