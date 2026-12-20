import type { ZXingScannerComponent } from '@zxing/ngx-scanner';

/** Stop decoding using ZXing's public control, with a fallback scoped to this
 * reader's preview if ZXing's stop path throws during camera teardown.
 */
export function stopQrCamera(scanner?: ZXingScannerComponent): void {
  if (!scanner) return;
  const preview = scanner.previewElemRef?.nativeElement as HTMLVideoElement | undefined;
  const stream = preview?.srcObject as MediaStream | null | undefined;
  try {
    scanner.enable = false;
  } catch { /* a partial camera initialization may not have scanner controls */ }
  finally {
    if (stream && typeof stream.getTracks === 'function') {
      for (const track of stream.getTracks()) {
        try { track.stop(); } catch { /* already stopped or unavailable */ }
      }
    }
    if (preview) {
      try { preview.pause(); } catch { /* detached preview */ }
      try { preview.srcObject = null; } catch { /* detached preview */ }
    }
  }
}
