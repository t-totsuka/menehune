// ページの題名（<title>）。layout のひな形（「{題名} | {サイト名}」）に、要求の言語の画面の題名を入れる
import type { MessageKey } from '@menehune/i18n';
import type { Metadata } from 'next';
import { getT } from '../../platform/i18n-server';

export async function pendingMetadata(titleKey: MessageKey): Promise<Metadata> {
  return { title: (await getT())(titleKey) };
}
