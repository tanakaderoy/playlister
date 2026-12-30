/** Some browsers start the download after `click` returns, so the URL is not revoked at once. */
const REVOKE_AFTER_MS = 1000;

export async function downloadCsv(fileName: string, csv: string): Promise<void> {
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), REVOKE_AFTER_MS);
  }
}

/**
 * False when the browser refused. Not `expo-clipboard`, whose fallback reports success without
 * looking at what `execCommand` answered.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Missing outside secure contexts, and it can be refused: try the old way.
    return copySelected(text);
  }
}

function copySelected(text: string): boolean {
  const field = document.createElement('textarea');
  field.value = text;
  // What is copied is set here, so it does not matter whether the field keeps the selection.
  let copied = false;
  const onCopy = (event: ClipboardEvent) => {
    event.clipboardData?.setData('text/plain', text);
    event.preventDefault();
    copied = true;
  };
  document.body.appendChild(field);
  document.addEventListener('copy', onCopy);
  try {
    field.select();
    return document.execCommand('copy') && copied;
  } finally {
    document.removeEventListener('copy', onCopy);
    field.remove();
  }
}
