// Metro and `tsc` (`moduleSuffixes`) resolve `./exportFile` to this file or to the `.web` one.
import * as Clipboard from 'expo-clipboard';
import { Share } from 'react-native';

/** C7: no file system or sharing package in v1, so the CSV is shared as text. */
export async function downloadCsv(fileName: string, csv: string): Promise<void> {
  await Share.share({ title: fileName, message: csv });
}

export function copyText(text: string): Promise<boolean> {
  return Clipboard.setStringAsync(text);
}
