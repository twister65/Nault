// RFC 9106 section 4, second recommended profile (Argon2 v1.3).
export const ARGON_MEMORY_KIB = 65536;
export const ARGON_PASSES = 3;
export const ARGON_LANES = 4;
export const ARGON_VERSION = 19;
export const WALLET_ARGON2_OPTIONS = {
  m: ARGON_MEMORY_KIB, t: ARGON_PASSES, p: ARGON_LANES,
  version: ARGON_VERSION, dkLen: 32, maxmem: ARGON_MEMORY_KIB * 1024,
} as const;
