import type { MessageState } from '../types';
import { isTauriRuntime, safeInvoke } from './tauri';

function downloadInBrowser(contents: string, fileName: string): void {
  const url = URL.createObjectURL(new Blob([contents], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

/** Returns what to tell the user, or null when they cancelled. */
export async function exportJson(data: unknown, fileName: string): Promise<MessageState | null> {
  const contents = JSON.stringify(data, null, 2);
  if (!isTauriRuntime()) {
    downloadInBrowser(contents, fileName);
    return { ok: true, text: `Exported "${fileName}" to your browser's downloads.` };
  }

  try {
    const path = await safeInvoke<string | null>('save_export', { fileName, contents });
    return path ? { ok: true, text: `Exported to ${path}` } : null;
  } catch (error) {
    return { ok: false, text: `Could not save the export: ${String(error)}` };
  }
}
