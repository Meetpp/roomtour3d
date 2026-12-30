"use client";

import type { ReactElement, ReactNode } from "react";
import { usePathname } from "next/navigation";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

const architectHelp = {
  title: "How plans work",
  steps: ["Add the file of a floor plan.", "Say if you want a unit, a floor or the building, and wait until we read it.", "Check the values against your file.", "Create the 3D view."],
};
const homeHelp = {
  title: "How Room Tour 3D works",
  steps: ["Upload a floor plan.", "Check the rooms.", "Look at the home in 3D, walk inside or see it from outside."],
};

/** How the panel works. The account menu and the settings page open it. */
export function HelpDialog({
  trigger,
  label,
  open,
  onOpenChange,
}: {
  trigger?: ReactElement;
  label?: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const pathname = usePathname();
  // The plan pages: the list at "/", where a plan is added, and the check.
  const help = ["/", "/check"].includes(pathname) ? architectHelp : homeHelp;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {trigger && <DialogTrigger render={trigger}>{label}</DialogTrigger>}
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{help.title}</DialogTitle>
          <DialogDescription>From a floor plan to a 3D home, step by step.</DialogDescription>
        </DialogHeader>
        <ol className="space-y-3">
          {help.steps.map((step, index) => (
            <li key={step} className="flex items-center gap-3 text-base">
              <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-surface-2 text-sm">{index + 1}</span>
              {step}
            </li>
          ))}
        </ol>
      </DialogContent>
    </Dialog>
  );
}
