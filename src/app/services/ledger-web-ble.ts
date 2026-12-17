import { recordDiagnostic } from './diagnostic-report';
import TransportBLE from '@ledgerhq/hw-transport-web-ble';
import { getBluetoothServiceUuids, getInfosForServiceUuid } from '@ledgerhq/devices';
import { Device, Characteristic } from '@ledgerhq/hw-transport-web-ble/lib/types';
// The pinned Ledger BLE constructor expects an RxJS 6 Observable.
import { Subject } from 'rxjs-ledger';
import { Buffer } from 'buffer';

// Some browser Bluetooth errors originate in another realm (preload/BlueZ).
// Read the message structurally without relying on instanceof Error.
function bleErrorMessage(error: unknown): string {
  if (error !== null && typeof error === 'object' && 'message' in error) {
    const message = error.message;
    if (message) return String(message);
  }
  return String(error);
}

// resetLedger can close in the background. Wait after the chooser so the
// user's activation is still available to requestDevice().
const closing = new Map<string, Promise<void>>();

async function boundedCleanup(operation: () => Promise<void>) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      operation(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Bluetooth cleanup timed out')), 1000);
      })
    ]);
  } finally {
    clearTimeout(timer);
  }
}

// Keep Ledger's discovery, framing and exchange implementation, but own the
// notification lifecycle. Upstream 6.27.5 neither terminates pending exchanges
// on GATT loss nor removes its notification listener on cleanup.
export default class LedgerWebBle extends TransportBLE {
  private closeSession: () => Promise<void> = async () => {};

  static async open(device: Device | string, openTimeout = 30000,
                    mtuTimeoutMs = 12000, retryMtu = true): Promise<LedgerWebBle> {
    if (typeof device === 'string') throw new Error('Select a Ledger Bluetooth device first');
    const pending = closing.get(device.id);
    if (pending) await pending;
    if (pending && device.gatt.connected) throw new Error('Ledger Bluetooth connection still closing. Click Reconnect.');
    const frames = new Subject<Buffer>();
    let transport: LedgerWebBle;
    let characteristic: Characteristic;
    let disposed = false;
    let subscribed = false;
    let receivedDuringMtu = false;
    let shutdown: Promise<void> | undefined;
    // Diagnostic phases contain no Bluetooth identifiers or Ledger payloads.
    let openingPhase = 'selected';
    let phaseStartedAt = Date.now();
    const setPhase = (phase: string) => { openingPhase = phase; phaseStartedAt = Date.now(); };
    let timer: ReturnType<typeof setTimeout> | undefined;
    let rejectDisconnected: (error: Error) => void;
    const disconnected = new Promise<never>((_resolve, reject) => { rejectDisconnected = reject; });
    const dispose = () => {
      if (disposed) return;
      disposed = true;
      console.info('[Ledger BLE GATT] session disposed', {
        connected: device.gatt.connected,
        phase: openingPhase,
        phaseElapsedMs: Date.now() - phaseStartedAt
      });
      clearTimeout(timer);
      device.removeEventListener('gattserverdisconnected', onGattDisconnected);
      if (characteristic) {
        characteristic.removeEventListener('characteristicvaluechanged', onValue);
      }
      if (transport) transport.notYetDisconnected = false;
      // A GATT drop during service setup can indicate an invalid pairing.
      // Web Bluetooth does not expose the HCI authentication reason, so give
      // actionable advice without asserting that the device is unpaired.
      const mayBePairing = openingPhase === 'GATT service discovery' ||
        openingPhase === 'GATT characteristic discovery' ||
        openingPhase === 'GATT notification subscription';
      const error = new Error(mayBePairing
        ? 'Ledger Nano X Bluetooth pairing may be missing or invalid (authentication may have failed). ' +
          'Re-pair your Ledger in your computer Bluetooth settings (Linux: bluetoothctl), then click Reconnect.'
        : openingPhase === 'Ledger MTU negotiation'
          ? 'Ledger Bluetooth disconnected during MTU negotiation. Click Reconnect.'
          : 'Ledger Bluetooth disconnected. Click Reconnect.');
      error.name = 'DisconnectedDevice';
      frames.error(error);
      rejectDisconnected(error);
      if (transport) transport.emit('disconnect');
    };
    let linkLost = false;
    const onGattDisconnected = () => {
      linkLost = true;
      if (!disposed && !shutdown && openingPhase === 'Ledger MTU negotiation') {
        recordDiagnostic('ledger-ble-mtu-disconnected');
      }
      dispose();
    };
    const onValue = () => {
      const value: DataView = characteristic.value;
      if (!disposed && value) {
        const frame = Buffer.from(value.buffer, value.byteOffset, value.byteLength);
        // Only report protocol metadata, never APDU payloads or signatures.
        if (frame[0] === 0x08) console.info('[Ledger BLE GATT] MTU response received', { length: frame.length });
        if (openingPhase === 'Ledger MTU negotiation') receivedDuringMtu = true;
        frames.next(frame);
      }
    };
    const closeSession = (): Promise<void> => {
      if (shutdown) return shutdown;
      // A transport from a lost link must never disconnect its replacement.
      if (linkLost) return Promise.resolve();
      clearTimeout(timer);
      if (characteristic) characteristic.removeEventListener('characteristicvaluechanged', onValue);
      shutdown = Promise.resolve().then(async () => {
        // Rejecting the pending Ledger MTU observable itself triggers a native
        // disconnect. Unsubscribe while the old characteristic is still valid.
        if (subscribed && device.gatt.connected) {
          try {
            await boundedCleanup(async () => { await characteristic.stopNotifications(); });
          } catch {
            recordDiagnostic('ledger-ble-notify-stop-failed');
          }
        }
        if (device.gatt.connected) {
          let confirmDrop: () => void;
          const dropped = new Promise<void>(resolve => { confirmDrop = resolve; });
          const onDrop = () => confirmDrop();
          device.addEventListener('gattserverdisconnected', onDrop);
          try {
            device.gatt.disconnect();
            await boundedCleanup(() => dropped);
          } catch {
            recordDiagnostic('ledger-ble-close-failed');
          } finally {
            device.removeEventListener('gattserverdisconnected', onDrop);
          }
        }
      }).finally(() => {
        dispose();
        if (closing.get(device.id) === shutdown) closing.delete(device.id);
      });
      closing.set(device.id, shutdown);
      return shutdown;
    };
    const checkActive = () => {
      if (disposed || !device.gatt.connected) throw new Error('Ledger Bluetooth connection closed');
    };
    const connect = async () => {
      // The chooser already completed within the user gesture. Release any
      // native Electron USB/HID worker before initiating GATT; USB shutdown
      // is asynchronous and a pending worker may survive a transport switch.
      setPhase('USB release');
      if (typeof window !== 'undefined' && window.naultDesktop) {
        const released = await window.naultDesktop.releaseLedgerUsb();
        if (!released) throw new Error('Ledger USB transport could not be released');
      }
      if (disposed) throw new Error('Ledger Bluetooth connection closed');
      setPhase('GATT connection');
      console.info('[Ledger BLE GATT] opening connection', { alreadyConnected: device.gatt.connected });
      if (!device.gatt.connected) await device.gatt.connect();
      console.info('[Ledger BLE GATT] connected');
      checkActive();
      setPhase('GATT service discovery');
      console.info('[Ledger BLE GATT] discovering services');
      let services;
      try {
        services = await device.gatt.getPrimaryServices();
      } catch (error) {
        // The disconnect event can win the session race. Preserve the native
        // Web Bluetooth rejection separately to diagnose BlueZ service discovery.
        // Error objects may cross the preload / test-realm boundary, where
        // instanceof Error is not reliable.
        const reason = error && typeof error === 'object'
          ? error as { name?: string; message?: string }
          : null;
        console.warn('[Ledger BLE GATT] service discovery rejected', {
          name: reason && typeof reason.name === 'string' ? reason.name : 'Unknown',
          message: reason && typeof reason.message === 'string' ? reason.message : String(error),
          connected: device.gatt.connected
        });
        // A native auth failure is conclusive; a generic disconnect is not.
        const nativeReason = error && typeof error === 'object' ? error as {message?: string} : null;
        if (/authentication failed|pin or key missing|insufficient authentication/i.test(String(nativeReason && nativeReason.message || ''))) {
          const auth = new Error('Ledger Nano X Bluetooth authentication failed. Your device may not be paired correctly. ' +
            'Re-pair it in your computer Bluetooth settings (Linux: bluetoothctl), then click Reconnect.');
          auth.name = 'LedgerBluetoothAuthenticationError';
          throw auth;
        }
        throw error;
      }
      checkActive();
      const service = services.find((item: {uuid: string}) => getBluetoothServiceUuids().includes(item.uuid));
      const infos = service && getInfosForServiceUuid(service.uuid);
      if (!infos) throw new Error('Ledger Bluetooth service not found');
      setPhase('GATT characteristic discovery');
      console.info('[Ledger BLE GATT] Ledger service found; discovering characteristics');
      const write = await service.getCharacteristic(infos.writeUuid);
      checkActive();
      characteristic = await service.getCharacteristic(infos.notifyUuid);
      checkActive();
      characteristic.addEventListener('characteristicvaluechanged', onValue);
      setPhase('GATT notification subscription');
      console.info('[Ledger BLE GATT] starting notifications');
      try {
        await characteristic.startNotifications();
        subscribed = true;
      } catch (error) {
        // Windows may connect to GATT and discover services but fail to
        // authenticate the encrypted notification subscription. This is not
        // an MTU or Ledger Nano application failure.
        if (error && /authentication failed/i.test(bleErrorMessage(error))) {
          const pairingError = new Error(
            'Bluetooth authentication failed while enabling notifications. ' +
            'Remove the Ledger from the computer Bluetooth settings, pair it again, ' +
            'and retry the connection in Nault.'
          );
          pairingError.name = 'LedgerBluetoothAuthenticationError';
          throw pairingError;
        }
        throw error;
      }
      console.info('[Ledger BLE GATT] notifications started');
      checkActive();
      transport = new LedgerWebBle(device, write, frames, infos.deviceModel);
      transport.closeSession = closeSession;
      setPhase('Ledger MTU negotiation');
      console.info('[Ledger BLE GATT] negotiating MTU');
      // A radio reconnect may establish GATT without delivering the MTU reply.
      // Bound this handshake; do not guess the MTU or allow a stuck session.
      let mtuTimer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          transport.inferMTU(),
          new Promise<never>((_, reject) => {
            mtuTimer = setTimeout(() => {
              if (!disposed) {
                recordDiagnostic(receivedDuringMtu ? 'ledger-ble-mtu-unexpected-notify' : 'ledger-ble-mtu-no-notify');
                recordDiagnostic('ledger-ble-mtu-timeout');
              }
              reject(new Error('Ledger Bluetooth MTU negotiation timed out; reconnect the device'));
            }, mtuTimeoutMs);
          })
        ]);
      } finally {
        clearTimeout(mtuTimer);
      }
      setPhase('connected');
      console.info('[Ledger BLE GATT] MTU negotiated');
      checkActive();
      return transport;
    };
    device.addEventListener('gattserverdisconnected', onGattDisconnected);
    timer = setTimeout(dispose, openTimeout);
    try {
      console.info('[Ledger BLE GATT] device selected; initializing session');
      return await Promise.race([connect(), disconnected]);
    } catch (error) {
      console.error('[Ledger BLE GATT] session opening failed', { phase: openingPhase }, error);
      // The first reconnect after a radio outage can successfully enable
      // notifications but fail to deliver the MTU control reply. Recreate
      // GATT/characteristic subscriptions exactly once, *before* any Nano
      // APDU or signature command. Do not silently retry transactions.
      const mtuReplyMissing = retryMtu &&
        openingPhase === 'Ledger MTU negotiation' &&
        /Ledger Bluetooth MTU negotiation timed out/.test(bleErrorMessage(error));
      await closeSession();
      if (mtuReplyMissing && !device.gatt.connected) {
        recordDiagnostic('ledger-ble-mtu-retry');
        console.warn('[Ledger BLE GATT] retrying one fresh GATT session after missing MTU reply');
        // Give BlueZ and Chromium time to retire the previous notification
        // context before discovering new service/characteristic objects.
        await new Promise(resolve => setTimeout(resolve, 400));
        return LedgerWebBle.open(device, openTimeout, mtuTimeoutMs, false);
      }
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  async close() {
    await this.closeSession();
  }
}
