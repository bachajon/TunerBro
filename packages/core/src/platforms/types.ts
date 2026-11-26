// SPDX-License-Identifier: GPL-3.0-or-later

/** All offsets in checksum reports are relative to the start of the opened file. */
export interface ChecksumRegion {
  offset: number;
  length: number;
  label: string;
}

export interface ChecksumStatus {
  state: 'ok' | 'stale' | 'unknown';
  reason: string;
  regions: ChecksumRegion[];
}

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
  /** Additional offline checks required by this platform to export a flash image. */
  validateForSave?(image: Uint8Array, detection: Detection): void;
  checksum?: {
    verify(image: Uint8Array, detection: Detection): ChecksumStatus;
    /** Returns a fresh copy or throws with a human-readable refusal. */
    fix(image: Uint8Array, detection: Detection, original?: Uint8Array): Uint8Array;
  };
}

export function imageView(image: Uint8Array): DataView {
  return new DataView(image.buffer, image.byteOffset, image.byteLength);
}
