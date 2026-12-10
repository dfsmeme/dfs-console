import { Loader2Icon } from "lucide-react";
import type React from "react";
import { cn } from "@/lib/utils";

export function Spinner({
  className,
  ...props
}: React.ComponentProps<typeof Loader2Icon>): React.ReactElement {
  return (
    <Loader2Icon
      // 改：界面是中文，读屏的默认标签也写中文
      aria-label="正在加载"
      className={cn("animate-spin", className)}
      role="status"
      {...props}
    />
  );
}
