// SPDX-License-Identifier: GPL-3.0-or-later

/** Serializable so the UI and calculation worker can share a detection. */
export interface Detection {
  platformId: string;
  calibrationId: string;
  imageSize: number;
  /** Memory address of byte zero in this file. */
  flashBase: number;
  /** Add to a built-in XDF's resolved address to get a file offset. */
  definitionOffset: number;
  confidence: 'identified' | 'structural';
  shape: string;
}

export interface Platform {
  id: string;
  name: string;
  detect(image: Uint8Array): Detection | null;
}

export function imageView(image: Uint8Array): DataView {
  return new DataView(image.buffer, image.byteOffset, image.byteLength);
}
