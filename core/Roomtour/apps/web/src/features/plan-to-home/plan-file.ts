/** The same files and size as the API accepts (apps/api/app/plan_files.py). */
export const PLAN_FILE_TYPES = [".pdf", ".png", ".jpg", ".jpeg", ".webp", ".heic", ".heif"];
export const PLAN_FILE_MAX_MB = 50;

/** Why this file cannot be a plan, in words for the person. Null: the file is fine. */
export function planFileProblem(file: File): string | null {
  if (!PLAN_FILE_TYPES.some((ext) => file.name.toLowerCase().endsWith(ext)))
    return "Use a PDF or a photo: PNG, JPG, WebP or HEIC.";
  if (file.size > PLAN_FILE_MAX_MB * 1024 * 1024) return `That file is over ${PLAN_FILE_MAX_MB} MB.`;
  return null;
}

/** The name of a plan that the person did not name: the file name without its ending. */
export const planNameFrom = (file: File) => file.name.replace(/\.[^.]+$/, "").slice(0, 120) || "My plan";
