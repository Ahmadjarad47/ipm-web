import { extensionOf, precheckFile } from '@domain/attachments/attachment.models';

/** Most files one comment may carry (server rule R3). */
export const MAX_COMMENT_FILES = 5;

const IMAGE_EXTENSIONS: readonly string[] = ['png', 'jpg', 'jpeg', 'gif'];

/** Only these are previewed inline; `svg` never is. */
export function isImageName(fileName: string): boolean {
  return IMAGE_EXTENSIONS.includes(extensionOf(fileName));
}

export interface SelectionResult {
  readonly files: readonly File[];
  /** Arabic reasons for the files that were left out. */
  readonly errors: readonly string[];
}

/** Adds `incoming` to the `current` selection, dropping files that break the policy or the 5-file limit. */
export function addToSelection(
  current: readonly File[],
  incoming: readonly File[],
  policy: { readonly attachmentMaxMb: number; readonly attachmentExtensions: readonly string[] },
): SelectionResult {
  const files = [...current];
  const errors: string[] = [];
  for (const file of incoming) {
    const reason = precheckFile(file, policy);
    if (reason) errors.push(`«${file.name}»: ${reason}`);
    else if (files.length >= MAX_COMMENT_FILES) errors.push(`«${file.name}»: الحد الأقصى ${MAX_COMMENT_FILES} ملفات للتعليق.`);
    else files.push(file);
  }
  return { files, errors };
}
