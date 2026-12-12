import { Loader2Icon } from "lucide-react";
import type React from "react";
import { cn } from "../../lib/utils";
import { uiCopy } from "../../copy/components/ui";
import { useCopy } from "../../lib/language";

export function Spinner({
  className,
  ...props
}: React.ComponentProps<typeof Loader2Icon>): React.ReactElement {
  const copy = useCopy(uiCopy);
  return (
    <Loader2Icon
      aria-label={copy.loading}
      className={cn("animate-spin", className)}
      role="status"
      {...props}
    />
  );
}
