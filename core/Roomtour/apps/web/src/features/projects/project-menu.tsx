"use client";

import { useState } from "react";
import { EllipsisVertical, Pencil, Trash2 } from "lucide-react";
import { deleteProject, type Project } from "@/api";
import { notify } from "@/components/notify";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { en } from "@/i18n/en";
import { DeleteDialog } from "./delete-dialog";
import { ProjectDialog } from "./project-dialog";

const t = en.projects;

/** Change a project, for a role that can edit its plans. Fewer roles can delete it. */
export function ProjectMenu({
  project,
  onSaved,
  onDeleted,
}: {
  project: Project;
  onSaved: (project: Project) => void;
  onDeleted: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  if (!project.actions.includes("edit_plan")) return null;

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label={t.moreFor(project.name)}
          className="grid size-control shrink-0 place-items-center rounded-full text-muted-foreground transition-colors duration-[var(--duration-fast)] ease-[var(--ease-standard)] hover:bg-surface-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <EllipsisVertical className="size-5" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48 rounded-2xl p-2 shadow-overlay">
          <DropdownMenuItem className="h-10 cursor-pointer rounded-full px-3" onClick={() => setEditing(true)}>
            <Pencil />
            {t.edit}
          </DropdownMenuItem>
          {project.actions.includes("delete_project") && (
            <DropdownMenuItem variant="destructive" className="h-10 cursor-pointer rounded-full px-3" onClick={() => setDeleting(true)}>
              <Trash2 />
              {t.delete}
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <ProjectDialog project={project} open={editing} onOpenChange={setEditing} onSaved={onSaved} />
      <DeleteDialog
        title={t.deleteTitle(project.name)}
        text={t.deleteText}
        open={deleting}
        onOpenChange={setDeleting}
        onDelete={async () => {
          await deleteProject(project.id);
          notify.success(t.deleted);
          onDeleted();
        }}
      />
    </>
  );
}
