import sampleLogoUrl from '../assets/sample-logo.png';
import { sampleCompany, samplePriceLists } from '../domain/samples';
import type { Language, Logo } from '../domain/types';
import { validateLogo } from '../io/image';
import type { AppStore } from './store';

async function sampleLogo(): Promise<Logo | null> {
  try {
    const response = await fetch(sampleLogoUrl);
    return await validateLogo(new Uint8Array(await response.arrayBuffer()));
  } catch {
    return null;
  }
}

/**
 * Adds the sample price lists. The sample company and its logo are filled in only when no company name has been
 * entered yet, so the user's own details are never overwritten, and only by someone who may change them (in server
 * mode the company details are shared and only administrators change them).
 */
export async function loadSampleData(store: AppStore, language: Language, canChangeCompany = true): Promise<number> {
  const lists = samplePriceLists(store.data.settings, language);
  if (canChangeCompany && !store.data.company.name.trim()) {
    const logo = store.data.company.logo ?? (await sampleLogo());
    store.updateCompany(() => ({ ...sampleCompany(language), logo }));
  }
  for (const list of lists) store.addList(list);
  await store.flush();
  return lists.length;
}
