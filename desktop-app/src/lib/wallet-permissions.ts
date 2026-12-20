import type { Session, WebContents } from 'electron';

/** Camera and explicitly enabled macOS WebHID, in the trusted local main frame. Electron reports the top-level
 * WebContents even for iframe requests, so validate the requesting frame too.
 * Do not enable microphone, screen capture, WebUSB or other IPC capabilities.
 */
export function configureWalletPermissions(
  session: Session,
  walletContents: WebContents,
  isTrustedWalletURL: (url: string) => boolean,
  webHidEnabled = false,
): void {
  const trustedContents = (contents: WebContents | null): boolean =>
    !!contents && contents === walletContents && isTrustedWalletURL(contents.getURL());
  const trustedFrame = (details: { isMainFrame: boolean; requestingUrl?: string }): boolean =>
    details.isMainFrame && typeof details.requestingUrl === 'string' && isTrustedWalletURL(details.requestingUrl);
  const clipboard = (permission: string): boolean =>
    permission === 'clipboard-read' || permission === 'clipboard-sanitized-write';

  session.setPermissionRequestHandler((contents, permission, callback, details) => {
    if (!trustedContents(contents)) return callback(false);
    if (clipboard(permission)) return callback(true); // Preserve existing clipboard behavior.
    if (permission === 'hid') return callback(webHidEnabled && !!details && trustedFrame(details));
    if (permission !== 'media' || !details || !trustedFrame(details)) return callback(false);
    const mediaTypes = 'mediaTypes' in details ? details.mediaTypes : undefined;
    callback(Array.isArray(mediaTypes) && mediaTypes.length === 1 && mediaTypes[0] === 'video');
  });
  session.setPermissionCheckHandler((contents, permission, _origin, details) => {
    if (!trustedContents(contents)) return false;
    if (clipboard(permission)) return true;
    if (permission === 'hid') return webHidEnabled && !!details && trustedFrame(details);
    return permission === 'media' && !!details && trustedFrame(details) && details.mediaType === 'video';
  });
}
