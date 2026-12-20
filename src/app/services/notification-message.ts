// Translate known legacy runtime toasts without changing raw transport errors,
// Ledger readiness detection or the notifications' deduplication identifiers.
// Unexpected diagnostic strings are preserved verbatim.
export type NotificationTranslator = (key: string, params?: Record<string, string>) => string;

export function localizeNotificationMessage(message: string, translate: NotificationTranslator): string {
  const pendingReceive = /^([0-9]+(?:\.[0-9]+)?) Ӿ pending Ledger confirmation$/.exec(message);
  if (pendingReceive) {
    return translate('ui-notifications.ledger-receive-confirmation', { amount: pendingReceive[1] });
  }

  switch (message) {
    case 'New incoming transaction - Unlock the wallet to receive':
      return translate('ui-notifications.pending-unlock-single');
    case 'New incoming transaction(s) - Unlock the wallet to receive':
      return translate('ui-notifications.pending-unlock-multiple');
    case 'Incoming transaction(s) found - Set to be received manually':
      return translate('ui-notifications.pending-manual');
    case 'An update was installed in the background and will be applied on next launch.':
      return translate('ui-notifications.pwa-update-ready');
    case 'Unable to connect to the nano node, your balances may be inaccurate!':
      return translate('ui-notifications.node-offline');
    case 'There was a problem receiving the transaction, try manually!':
      return translate('ui-notifications.auto-receive-unconfirmed');
    case 'Unable to refresh balances. Check your connection.':
      return translate('ui-notifications.refresh-balance-failed');
    case 'There was an issue retrieving latest nano price.  Ensure your AdBlocker is disabled on this page then reload to see accurate FIAT values.':
      return translate('ui-notifications.nano-price-unavailable');
    case 'Incoming \u0058NO is waiting. Unlock your Ledger, open the Nano app, then click Reconnect to receive it.':
    case 'Incoming Ӿ is waiting. Unlock your Ledger, open the Nano app, then click Reconnect to receive it.':
      return translate('ui-notifications.ledger-pending-reconnect');
    case 'Bluetooth unavailable. Check Bluetooth on your computer and Ledger, or choose Reconnect via USB.':
      return translate('ui-notifications.bluetooth-unavailable');
    case 'Waiting for confirmation on Ledger Device...':
      return translate('ui-notifications.ledger-confirmation-waiting');
    case 'Ledger is busy. Wait a moment and try signing again.':
      return translate('ui-notifications.ledger-signing-busy');
    case 'Ledger signing failed. Check the connection and try again.':
      return translate('ui-notifications.ledger-signing-failed');
    case 'Ledger does not match the configured wallet.':
      return translate('ui-notifications.ledger-wallet-mismatch');
    case 'Ledger is not ready. Unlock your Ledger, open the Nano app, then click Reconnect.':
    case 'Ledger is not ready. Unlock it, open the Nano app and reconnect.':
    case 'Ledger unavailable. Unlock your Ledger, open the Nano app, then click Reconnect.':
      return translate('ui-notifications.ledger-not-ready');
    case 'Nano app is not open on your Ledger. Open the Nano app, then click Reconnect.':
      return translate('ui-notifications.ledger-nano-app-not-open');
    case 'Ledger locked. Unlock your Ledger, open the Nano app, then click Reconnect.':
      return translate('ui-notifications.ledger-locked-reconnect');
  }

  // The BLE transport still reports the original English diagnostic to the
  // console. Only known, exact error messages are localized for user-facing
  // toasts and Ledger setup hints; unknown errors retain their original text.
  const blePrefix = 'Bluetooth connection failed: ';
  const bleDetail = message.startsWith(blePrefix) ? message.slice(blePrefix.length) : message;
  switch (bleDetail) {
    case 'Ledger Bluetooth MTU negotiation timed out; reconnect the device':
      return translate('ui-notifications.ledger-ble-mtu-timeout');
    case 'Bluetooth connection timed out':
      return translate('ui-notifications.ledger-ble-connection-timeout');
    case 'Connection already in progress.':
    case 'GATT operation already in progress.':
      return translate('ui-notifications.ledger-ble-operation-in-progress');
    case 'Ledger Bluetooth disconnected. Click Reconnect.':
    case 'Ledger Bluetooth connection closed':
      return translate('ui-notifications.ledger-ble-disconnected');
    case 'Ledger Nano X Bluetooth authentication failed. Your device may not be paired correctly. Re-pair it in your computer Bluetooth settings (Linux: bluetoothctl), then click Reconnect.':
    case 'Ledger Nano X Bluetooth pairing may be missing or invalid (authentication may have failed). Re-pair your Ledger in your computer Bluetooth settings (Linux: bluetoothctl), then click Reconnect.':
    case 'Bluetooth authentication failed while enabling notifications. Remove the Ledger from the computer Bluetooth settings, pair it again, and retry the connection in Nault.':
      return translate('ui-notifications.ledger-ble-pairing-help');
  }

  // A declined Ledger transaction (APDU 0x6985) is a user action, not
  // a malfunction. The native transport remains connected after a refusal.
  if (message === 'Transaction denied on Ledger device' ||
      /^(?:Error (?:signing|caching) block: |Ledger device: ).*\b0x6985\b/i.test(message)) {
    return translate('ui-notifications.ledger-user-rejected');
  }

  const signingFailure = /^Error signing block: (.+)$/.exec(message);
  if (signingFailure) {
    const detail = signingFailure[1] === 'Ledger HID read timed out'
      ? translate('ui-notifications.ledger-hid-read-timeout')
      : signingFailure[1];
    return translate('ui-notifications.ledger-signing-error', { error: detail });
  }

  const received = /^Successfully received (.*?) (?:Ӿ|\u0058NO)!$/.exec(message);
  if (received) {
    return received[1]
      ? translate('ui-notifications.received-amount', { amount: received[1] })
      : translate('ui-notifications.received');
  }

  // Keep address-book links intact while localizing tracked-account WebSocket toasts.
  // Account identifiers must be path-safe and labels are plain text within the link.
  const trackedTransfer = /^Tracked address (<a href="\/account\/[a-zA-Z0-9_]+">[^<>]*<\/a>) (can now receive|sent|received incoming) ((?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)(?:e[+-]?[0-9]+)?) (?:Ӿ|\u0058NO)$/.exec(message);
  if (trackedTransfer) {
    const keys: Record<string, string> = {
      'can now receive': 'ui-notifications.tracked-receivable',
      'sent': 'ui-notifications.tracked-sent',
      'received incoming': 'ui-notifications.tracked-received',
    };
    return translate(keys[trackedTransfer[2]], { account: trackedTransfer[1], amount: trackedTransfer[3] });
  }

  const trackedRepresentative = /^Tracked address (<a href="\/account\/[a-zA-Z0-9_]+">[^<>]*<\/a>) changed its representative to ([a-zA-Z0-9_]+)$/.exec(message);
  if (trackedRepresentative) {
    return translate('ui-notifications.tracked-representative', {
      account: trackedRepresentative[1],
      representative: trackedRepresentative[2],
    });
  }

  return message;
}
