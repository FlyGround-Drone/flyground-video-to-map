import { boundedFetch } from "../catalog/fetch";
import { MAX_SCAN_BYTES, validateSplatBytes } from "./schema";
export interface ScanAsset {
  previewUrl: string;
  detailUrl?: string;
  local: boolean;
}
export async function loadScanBytes(url: string, signal: AbortSignal, progress?: (fraction: number) => void) {
  const bytes = await boundedFetch(url, MAX_SCAN_BYTES, signal, progress);
  validateSplatBytes(bytes);
  return bytes;
}
