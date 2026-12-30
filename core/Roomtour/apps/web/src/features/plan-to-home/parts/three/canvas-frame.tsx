"use client";

import { Component, useEffect, useState, type ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";

/** True once we know the browser can actually give us a 3D context. */
function useWebGL(): boolean | null {
  const [ok, setOk] = useState<boolean | null>(null);

  useEffect(() => {
    try {
      const canvas = document.createElement("canvas");
      const context =
        canvas.getContext("webgl2") ?? canvas.getContext("webgl");
      setOk(Boolean(context));
    } catch {
      setOk(false);
    }
  }, []);

  return ok;
}

/** The waiting state. It fills the same box the scene will, so nothing jumps. */
export function CanvasSkeleton({ label }: { label: string }) {
  return (
    <div className="relative size-full">
      <Skeleton className="size-full rounded-2xl" />
      <p className="absolute inset-x-0 bottom-4 text-center text-xs text-muted-foreground">
        {label}
      </p>
    </div>
  );
}

function CanvasError({ detail }: { detail: string }) {
  return (
    <div className="grid size-full place-items-center p-6">
      <Alert variant="destructive" className="max-w-sm">
        <AlertTriangle />
        <AlertTitle>The 3D view could not start</AlertTitle>
        <AlertDescription>
          {detail} The plan and the room sizes on the other screens still work.
        </AlertDescription>
      </Alert>
    </div>
  );
}

/**
 * A lost 3D context or a driver fault throws while React is rendering the
 * canvas, which would take the whole screen down. This keeps the failure
 * inside the panel and tells the person what still works.
 */
class CanvasBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return <CanvasError detail="The scene stopped while it was drawing." />;
    }
    return this.props.children;
  }
}

/**
 * Wraps a 3D scene with the three states every screen owes a person:
 * waiting, working, and a clear failure.
 */
export function CanvasFrame({
  children,
  label,
}: {
  children: ReactNode;
  label: string;
}) {
  const webgl = useWebGL();

  if (webgl === null) {
    return (
      <div className="absolute inset-0">
        <CanvasSkeleton label={label} />
      </div>
    );
  }
  if (!webgl) {
    return (
      <div className="absolute inset-0">
        <CanvasError detail="This browser does not have 3D graphics turned on." />
      </div>
    );
  }

  // The canvas must sit in a box with a definite size. A parent that is only
  // min-height leaves the first projection matrix degenerate, and the scene
  // then stays blank until something triggers a resize.
  return (
    <div className="absolute inset-0">
      <CanvasBoundary>{children}</CanvasBoundary>
    </div>
  );
}
