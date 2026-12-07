/** A folder of a department's structure, as the API lists it (flat; the tree is built here). */
export interface DepartmentFolder {
  readonly id: string;
  /** `null` = a root folder. */
  readonly parentId: string | null;
  readonly name: string;
  /** Files directly inside, not in the folders below. */
  readonly fileCount: number;
  readonly version: number;
}

export interface FolderNode {
  readonly folder: DepartmentFolder;
  readonly children: FolderNode[];
  /** 0 for a root. */
  readonly depth: number;
}

export interface DepartmentFile {
  readonly id: string;
  readonly fileName: string;
  readonly size: number;
  readonly contentType: string;
  readonly uploadedBy: string;
  readonly createdAt: string;
}

/** A short-lived signed link to the stored file. */
export interface FileLink {
  readonly url: string;
  readonly expiresAt: string;
}

export interface ImportResult {
  readonly created: number;
  readonly existing: number;
}

export interface DeleteFolderResult {
  readonly folders: number;
  readonly files: number;
}

/** What the server allows (rules R1, R3 and R7 of the module spec). */
export const FOLDER_NAME_MAX = 120;
export const MAX_FILES_PER_UPLOAD = 10;
export const MAX_FILE_MB = 200;

const arabic = new Intl.Collator('ar', { sensitivity: 'base', numeric: true });
const byName = (a: DepartmentFolder, b: DepartmentFolder) => arabic.compare(a.name, b.name);

/** Folders nested under their parents, siblings by name. A folder whose parent is missing becomes a root. */
export function buildFolderTree(flat: readonly DepartmentFolder[]): FolderNode[] {
  const ids = new Set(flat.map((f) => f.id));
  const byParent = new Map<string | null, DepartmentFolder[]>();
  for (const folder of flat) {
    const parent =
      folder.parentId && ids.has(folder.parentId) && folder.parentId !== folder.id ? folder.parentId : null;
    byParent.set(parent, [...(byParent.get(parent) ?? []), folder]);
  }
  const visited = new Set<string>();
  const build = (parent: string | null, depth: number): FolderNode[] =>
    [...(byParent.get(parent) ?? [])]
      .sort(byName)
      .filter((f) => !visited.has(f.id) && !!visited.add(f.id))
      .map((folder) => ({ folder, depth, children: build(folder.id, depth + 1) }));
  return build(null, 0);
}

/** The folders from the root down to `id` (inclusive); empty when `id` is unknown. */
export function folderPath(
  id: string | null | undefined,
  flat: readonly DepartmentFolder[],
): readonly DepartmentFolder[] {
  const byId = new Map(flat.map((f) => [f.id, f]));
  const path: DepartmentFolder[] = [];
  const seen = new Set<string>();
  let current = id ? byId.get(id) : undefined;
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    path.unshift(current);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return path;
}

/** What deleting a folder removes: itself and everything below it, and the files directly in each. */
export function subtreeCounts(id: string, flat: readonly DepartmentFolder[]): DeleteFolderResult {
  const children = new Map<string, DepartmentFolder[]>();
  for (const f of flat) {
    if (f.parentId) children.set(f.parentId, [...(children.get(f.parentId) ?? []), f]);
  }
  const byId = new Map(flat.map((f) => [f.id, f]));
  const seen = new Set<string>();
  const stack = byId.has(id) ? [id] : [];
  let files = 0;
  while (stack.length) {
    const next = stack.pop()!;
    if (seen.has(next)) continue;
    seen.add(next);
    files += byId.get(next)?.fileCount ?? 0;
    for (const child of children.get(next) ?? []) stack.push(child.id);
  }
  return { folders: seen.size, files };
}

/** The client-side check of a folder name (R1); an Arabic reason, or null when it is fine. */
export function folderNameError(raw: string): string | null {
  const name = raw.trim();
  if (!name) return 'الاسم مطلوب.';
  if (name.length > FOLDER_NAME_MAX) return `الاسم أطول من ${FOLDER_NAME_MAX} حرف.`;
  if (/[/\\]/.test(name)) return 'الاسم لا يحتوي على / أو \\.';
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(name)) return 'الاسم يحتوي على محارف غير مسموحة.';
  if (name === '.' || name === '..') return 'الاسم غير صالح.';
  return null;
}

/** The client-side check of an upload (R7: count, non-empty, size); an Arabic reason, or null. */
export function precheckUpload(files: readonly File[]): string | null {
  if (files.length > MAX_FILES_PER_UPLOAD) {
    return `يمكن رفع ${MAX_FILES_PER_UPLOAD} ملفات كحد أقصى في المرة الواحدة.`;
  }
  for (const f of files) {
    if (f.size === 0) return `الملف «${f.name}» فارغ.`;
    if (f.size > MAX_FILE_MB * 1024 * 1024) {
      return `الملف «${f.name}» أكبر من الحد المسموح (${MAX_FILE_MB} ميغابايت).`;
    }
  }
  return null;
}
