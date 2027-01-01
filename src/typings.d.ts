/* SystemJS module definition */
declare var module: NodeModule;
interface NodeModule {
  id: string;
}

// The preload exposes only the desktop messages needed by the web renderer.
type NaultDesktopAppearance = 'electron' | 'vibrancy' | 'windows' | 'linux';

interface NaultDesktopBridge {
  readonly appearance?: {
    get(): Promise<unknown>;
    set(profile: NaultDesktopAppearance): Promise<boolean>;
  };
  readonly electronVersion?: string;
  readonly platform?: string;
  readonly ledgerUsbMode?: 'webhid' | 'native';
  saveDiagnosticReload?(events: unknown): Promise<boolean>;
  takeDiagnosticReload?(): Promise<unknown>;
  on(channel: string, listener: (...args: any[]) => void): boolean;
  send(channel: string, ...args: any[]): boolean;
  getSystemLocale(): Promise<string>;
  setMenuLanguage(language: string): Promise<boolean>;
  isNetworkOnline(): Promise<boolean>;
  takeBluetoothChooserCancellation?(): Promise<number | null>;
  releaseLedgerUsb(): Promise<boolean>;
  beginLedgerSigning(): Promise<boolean>;
  endLedgerSigning(): Promise<boolean>;
}

interface Window {
  naultDesktop?: NaultDesktopBridge;
}

// nanoidenticons is a bundled CommonJS JavaScript asset without TypeScript declarations.
// Preserve its runtime import while declaring the canvas creation contract.
declare module '*nanoidenticons.min.js' {
  export function createIcon(options: { seed: string; scale: number }): HTMLCanvasElement;
}

// hw-app-nano@1.3.0 is distributed as JavaScript with Flow annotations only.
// These method signatures follow roosmaa/hw-app-nano/src/Nano.js and src/api.js.
// This declaration does not change Ledger APDUs, transport selection or signing.
declare module 'hw-app-nano' {
  import type Transport from '@ledgerhq/hw-transport';

  export interface NanoLedgerBlockData {
    representative: string;
    balance: string;
    previousBlock?: string | null;
    sourceBlock?: string | null;
    recipient?: string | null;
  }

  export default class Nano {
    constructor(transport: Transport);
    getAppConfiguration(): Promise<{version: string; coinName: string}>;
    getAddress(path: string, boolDisplay?: boolean): Promise<{publicKey: string; address: string}>;
    cacheBlock(path: string, blockData: NanoLedgerBlockData, signature: string): Promise<unknown>;
    signBlock(path: string, blockData: NanoLedgerBlockData): Promise<{blockHash: string; signature: string}>;
  }
}

// Replaced with a full SHA by Angular's --define in npm build scripts.
// Uncustomized ng serve / isolated tests use null from angular.json.
declare const __NAULT_BUILD_COMMIT__: string | null;
// The same package.json version is embedded into PWA and Electron bundles.
declare const __NAULT_BUILD_VERSION__: string | null;

// Explicit build-time opt-in; absent in normal releases and isolated tests.
declare const __NAULT_DEV_DIAGNOSTICS__: boolean;
