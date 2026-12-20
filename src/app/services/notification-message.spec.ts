import { expect } from "vitest";
import { localizeNotificationMessage } from './notification-message';

describe('localizeNotificationMessage', () => {
    const messages: Record<string, string> = {
        'ui-notifications.pending-unlock-single': 'Nouvelle transaction entrante — déverrouillez le portefeuille pour la recevoir.',
        'ui-notifications.pending-unlock-multiple': 'Des transactions entrantes sont en attente — déverrouillez le portefeuille pour les recevoir.',
        'ui-notifications.pwa-update-ready': 'Une mise à jour a été installée en arrière-plan et sera appliquée au prochain démarrage.',
        'ui-notifications.node-offline': 'Impossible de se connecter au nœud Nano. Les soldes affichés peuvent être inexacts !',
        'ui-notifications.auto-receive-unconfirmed': 'Impossible de confirmer la réception automatique. Si la transaction est toujours en attente, essayez de la recevoir manuellement.',
        'ui-notifications.refresh-balance-failed': 'Impossible d’actualiser les soldes. Vérifiez votre connexion.',
        'ui-notifications.nano-price-unavailable': 'Impossible de récupérer le dernier cours du Nano. Vérifiez votre connexion Internet ou les paramètres de votre bloqueur de publicités, puis actualisez la page pour afficher des montants en monnaie fiduciaire à jour.',
        'ui-notifications.ledger-pending-reconnect': 'Des Ӿ sont en attente de réception. Déverrouillez votre Ledger, ouvrez l’application Nano, puis cliquez sur « Reconnecter » pour les recevoir.',
        'ui-notifications.tracked-receivable': 'L’adresse suivie {{account}} peut maintenant recevoir {{amount}} Ӿ.',
        'ui-notifications.tracked-sent': 'L’adresse suivie {{account}} a envoyé {{amount}} Ӿ.',
        'ui-notifications.tracked-received': 'L’adresse suivie {{account}} a reçu {{amount}} Ӿ.',
        'ui-notifications.tracked-representative': 'L’adresse suivie {{account}} a changé de représentant : {{representative}}.',
        'ui-notifications.bluetooth-unavailable': 'Bluetooth indisponible. Vérifiez le Bluetooth de votre ordinateur et de votre Ledger, ou reconnectez-vous en USB.',
        'ui-notifications.ledger-receive-confirmation': '{{amount}} Ӿ est en attente de réception, veuillez confirmer la transaction sur la clé Ledger.',
        'ui-notifications.ledger-confirmation-waiting': 'En attente de confirmation sur la Ledger…',
        'ui-notifications.ledger-wallet-mismatch': 'La Ledger connectée ne correspond pas au portefeuille configuré. Pour utiliser cette clé, sélectionnez « Configurer un nouveau portefeuille » → « Utiliser Ledger ».',
        'ui-notifications.ledger-not-ready': 'La Ledger n’est pas prête. Déverrouillez-la, ouvrez l’application Nano, puis cliquez sur « Reconnecter ».',
        'ui-notifications.ledger-nano-app-not-open': 'L’application Nano n’est pas ouverte sur votre Ledger. Ouvrez-la, puis cliquez sur « Reconnecter ».',
        'ui-notifications.ledger-locked-reconnect': 'Ledger verrouillée. Déverrouillez-la, ouvrez l’application Nano, puis cliquez sur « Reconnecter ».',
        'ui-notifications.ledger-ble-mtu-timeout': "La négociation MTU de la connexion Bluetooth® avec la Ledger a expiré. Reconnectez l’appareil.",
        'ui-notifications.ledger-ble-connection-timeout': "La connexion Bluetooth® avec la Ledger a expiré. Réessayez de vous connecter.",
        'ui-notifications.ledger-ble-disconnected': "La connexion Bluetooth® avec la Ledger a été interrompue. Cliquez sur « Reconnecter ».",
        'ui-notifications.ledger-ble-operation-in-progress': "Une opération Bluetooth® est déjà en cours. Fermez complètement Nault, puis relancez-le avant de reconnecter la Ledger.",
        'ui-notifications.ledger-ble-pairing-help': "L’appairage ou l’authentification Bluetooth® de la Ledger peut être invalide. Vérifiez l’appairage dans les paramètres Bluetooth® de l’ordinateur, puis reconnectez la Ledger.",
        'ui-notifications.ledger-hid-read-timeout': 'délai de lecture HID de la Ledger dépassé',
        'ui-notifications.ledger-signing-error': 'Erreur lors de la signature du bloc : {{error}}',
        'ui-notifications.ledger-user-rejected': 'Transaction refusée sur la Ledger (0x6985).',
        'ui-notifications.ledger-signing-busy': 'La Ledger est occupée. Patientez un instant puis relancez manuellement la signature.',
        'ui-notifications.ledger-signing-failed': 'Échec de la signature sur la Ledger. Vérifiez la connexion, puis réessayez.',
        'ui-notifications.received-amount': 'Réception de {{amount}} Ӿ réussie !',
        'ui-notifications.received': 'Réception de Ӿ réussie !',
    };
    const translate = (key: string, params?: Record<string, string>) => (messages[key] || key).replace(/{{(\w+)}}/g, (_, name: string) => params?.[name] || '');

    it('localizes the unlock prompts emitted by live receives and startup', () => {
        expect(localizeNotificationMessage('New incoming transaction - Unlock the wallet to receive', translate)).toBe('Nouvelle transaction entrante — déverrouillez le portefeuille pour la recevoir.');
        expect(localizeNotificationMessage('New incoming transaction(s) - Unlock the wallet to receive', translate)).toBe('Des transactions entrantes sont en attente — déverrouillez le portefeuille pour les recevoir.');
    });

    it('localizes the PWA update-ready notice independently from its translated Apply now button', () => {
        expect(localizeNotificationMessage('An update was installed in the background and will be applied on next launch.', translate)).toBe('Une mise à jour a été installée en arrière-plan et sera appliquée au prochain démarrage.');
    });

    it('localizes the persistent node-offline warning', () => {
        expect(localizeNotificationMessage('Unable to connect to the nano node, your balances may be inaccurate!', translate)).toBe('Impossible de se connecter au nœud Nano. Les soldes affichés peuvent être inexacts !');
    });

    it('localizes the balance refresh error emitted at offline startup', () => {
        expect(localizeNotificationMessage('There was a problem receiving the transaction, try manually!', translate)).toBe('Impossible de confirmer la réception automatique. Si la transaction est toujours en attente, essayez de la recevoir manuellement.');
        expect(localizeNotificationMessage('Unable to refresh balances. Check your connection.', translate)).toBe('Impossible d’actualiser les soldes. Vérifiez votre connexion.');
    });

    it('localizes the persistent Nano price error emitted during offline startup', () => {
        expect(localizeNotificationMessage('There was an issue retrieving latest nano price.  Ensure your AdBlocker is disabled on this page then reload to see accurate FIAT values.', translate)).toBe('Impossible de récupérer le dernier cours du Nano. Vérifiez votre connexion Internet ou les paramètres de votre bloqueur de publicités, puis actualisez la page pour afficher des montants en monnaie fiduciaire à jour.');
    });

    it('localizes Ledger Nano app and locked reconnect warnings', () => {
        expect(localizeNotificationMessage('Nano app is not open on your Ledger. Open the Nano app, then click Reconnect.', translate)).toBe('L’application Nano n’est pas ouverte sur votre Ledger. Ouvrez-la, puis cliquez sur « Reconnecter ».');
        expect(localizeNotificationMessage('Ledger locked. Unlock your Ledger, open the Nano app, then click Reconnect.', translate)).toBe('Ledger verrouillée. Déverrouillez-la, ouvrez l’application Nano, puis cliquez sur « Reconnecter ».');
    });

    it('localizes the mismatched Ledger error during reconnect', () => {
        expect(localizeNotificationMessage('Ledger does not match the configured wallet.', translate))
            .toContain('ne correspond pas au portefeuille configuré');
    });

    it('localizes all known Ledger-not-ready messages without confusing a mismatched wallet with a locked Nano app', () => {
        const cases = [
            'Ledger is not ready. Unlock your Ledger, open the Nano app, then click Reconnect.',
            'Ledger is not ready. Unlock it, open the Nano app and reconnect.',
            'Ledger unavailable. Unlock your Ledger, open the Nano app, then click Reconnect.',
        ];
        for (const raw of cases) {
            expect(localizeNotificationMessage(raw, translate))
                .toBe('La Ledger n’est pas prête. Déverrouillez-la, ouvrez l’application Nano, puis cliquez sur « Reconnecter ».');
        }
        expect(localizeNotificationMessage('Ledger does not match the configured wallet.', translate))
            .toContain('ne correspond pas au portefeuille configuré');
    });

    it('localizes the Ledger incoming-Ӿ reconnection guidance', () => {
        expect(localizeNotificationMessage('Incoming Ӿ is waiting. Unlock your Ledger, open the Nano app, then click Reconnect to receive it.', translate)).toContain('Des Ӿ sont en attente de réception');
    });

    it('translates tracked-address WebSocket messages and keeps the account link and amount', () => {
        const addressLink = '<a href="/account/nano_123456">Natrium</a>';
        const cases: Array<[
            string,
            string
        ]> = [
            [`Tracked address ${addressLink} can now receive 1 Ӿ`,
                `L’adresse suivie ${addressLink} peut maintenant recevoir 1 Ӿ.`],
            [`Tracked address ${addressLink} sent 0.25 Ӿ`,
                `L’adresse suivie ${addressLink} a envoyé 0.25 Ӿ.`],
            [`Tracked address ${addressLink} received incoming 1e-7 Ӿ`,
                `L’adresse suivie ${addressLink} a reçu 1e-7 Ӿ.`],
            [`Tracked address ${addressLink} changed its representative to nano_rep123`,
                `L’adresse suivie ${addressLink} a changé de représentant : nano_rep123.`],
        ];
        for (const [original, localized] of cases) {
            expect(localizeNotificationMessage(original, translate)).toBe(localized);
        }
    });

    it('does not alter unrelated or unsafe-looking tracked-account messages', () => {
        const input = 'Tracked address <a href="javascript:alert(1)">Natrium</a> can now receive 1 Ӿ';
        expect(localizeNotificationMessage(input, translate)).toBe(input);
    });

    it('localizes the Bluetooth adapter-unavailable instructions', () => {
        expect(localizeNotificationMessage('Bluetooth unavailable. Check Bluetooth on your computer and Ledger, or choose Reconnect via USB.', translate)).toContain('Bluetooth indisponible');
    });

    it('localizes the exact MTU negotiation timeout from the Electron screenshot', () => {
        const detail = 'Ledger Bluetooth MTU negotiation timed out; reconnect the device';
        const localized = "La négociation MTU de la connexion Bluetooth® avec la Ledger a expiré. Reconnectez l’appareil.";
        expect(localizeNotificationMessage('Bluetooth connection failed: ' + detail, translate))
            .toBe(localized);
        expect(localizeNotificationMessage(detail, translate)).toBe(localized);
    });

    it('distinguishes a pending Bluetooth operation from an authentication failure', () => {
        for (const raw of ['Connection already in progress.', 'GATT operation already in progress.']) {
            const localized = 'Une opération Bluetooth® est déjà en cours. Fermez complètement Nault, puis relancez-le avant de reconnecter la Ledger.';
            expect(localizeNotificationMessage(raw, translate)).toBe(localized);
            expect(localizeNotificationMessage('Bluetooth connection failed: ' + raw, translate)).toBe(localized);
        }
    });

    it('localizes known BLE disconnect and pairing failures but keeps unknown errors intact', () => {
        const failures: Array<[
            string,
            string
        ]> = [
            ['Bluetooth connection failed: Bluetooth connection timed out',
                "La connexion Bluetooth® avec la Ledger a expiré. Réessayez de vous connecter."],
            ['Bluetooth connection failed: Ledger Bluetooth disconnected. Click Reconnect.',
                "La connexion Bluetooth® avec la Ledger a été interrompue. Cliquez sur « Reconnecter »."],
            ['Bluetooth connection failed: Ledger Bluetooth connection closed',
                "La connexion Bluetooth® avec la Ledger a été interrompue. Cliquez sur « Reconnecter »."],
            ['Ledger Nano X Bluetooth pairing may be missing or invalid (authentication may have failed). Re-pair your Ledger in your computer Bluetooth settings (Linux: bluetoothctl), then click Reconnect.',
                "L’appairage ou l’authentification Bluetooth® de la Ledger peut être invalide. Vérifiez l’appairage dans les paramètres Bluetooth® de l’ordinateur, puis reconnectez la Ledger."],
            ['Bluetooth connection failed: Bluetooth authentication failed while enabling notifications. Remove the Ledger from the computer Bluetooth settings, pair it again, and retry the connection in Nault.',
                "L’appairage ou l’authentification Bluetooth® de la Ledger peut être invalide. Vérifiez l’appairage dans les paramètres Bluetooth® de l’ordinateur, puis reconnectez la Ledger."],
            ['Bluetooth connection failed: Ledger Nano X Bluetooth authentication failed. Your device may not be paired correctly. Re-pair it in your computer Bluetooth settings (Linux: bluetoothctl), then click Reconnect.',
                "L’appairage ou l’authentification Bluetooth® de la Ledger peut être invalide. Vérifiez l’appairage dans les paramètres Bluetooth® de l’ordinateur, puis reconnectez la Ledger."]
        ];
        for (const [raw, translated] of failures) {
            expect(localizeNotificationMessage(raw, translate)).toBe(translated);
        }
        const unexpected = 'Bluetooth connection failed: Unknown BLE diagnostic 42';
        expect(localizeNotificationMessage(unexpected, translate)).toBe(unexpected);
    });

    it('localizes the Ledger confirmation prompt without changing its identifier', () => {
        expect(localizeNotificationMessage('1 Ӿ pending Ledger confirmation', translate))
            .toBe('1 Ӿ est en attente de réception, veuillez confirmer la transaction sur la clé Ledger.');
        expect(localizeNotificationMessage('Waiting for confirmation on Ledger Device...', translate))
            .toBe('En attente de confirmation sur la Ledger…');
    });

    it('localizes a HID timeout while retaining the signing failure semantics', () => {
        expect(localizeNotificationMessage('Error signing block: Ledger HID read timed out', translate))
            .toBe('Erreur lors de la signature du bloc : délai de lecture HID de la Ledger dépassé');
    });

    it('translates busy and generic signing problems without exposing transport errors', () => {
        expect(localizeNotificationMessage('Ledger is busy. Wait a moment and try signing again.', translate))
            .toContain('La Ledger est occupée');
        expect(localizeNotificationMessage('Ledger signing failed. Check the connection and try again.', translate))
            .toContain('Échec de la signature sur la Ledger');
    });

    it('localizes a Ledger user refusal rather than reporting a failed signing operation', () => {
        for (const raw of [
            'Error signing block: Ledger device: Condition of use not satisfied (denied by the user?) (0x6985)',
            'Error caching block: Ledger device: Condition of use not satisfied (0x6985)',
            'Ledger device: Condition of use not satisfied (0x6985)',
            'Transaction denied on Ledger device'
        ]) {
            expect(localizeNotificationMessage(raw, translate))
                .toBe('Transaction refusée sur la Ledger (0x6985).');
        }
    });

    it('preserves unknown device errors verbatim within the localized signing prefix', () => {
        expect(localizeNotificationMessage('Error signing block: 0x6e01', translate))
            .toBe('Erreur lors de la signature du bloc : 0x6e01');
    });

    it('interpolates the exact received amount without changing its numeric representation', () => {
        expect(localizeNotificationMessage('Successfully received 1 Ӿ!', translate))
            .toBe('Réception de 1 Ӿ réussie !');
        expect(localizeNotificationMessage('Successfully received 0.123456 Ӿ!', translate))
            .toBe('Réception de 0.123456 Ӿ réussie !');
        expect(localizeNotificationMessage('Successfully received  Ӿ!', translate))
            .toBe('Réception de Ӿ réussie !');
    });

    it('leaves other notifications including HTML links untouched', () => {
        const message = '<a href="/account">Tracked address</a> received funds';
        expect(localizeNotificationMessage(message, translate)).toBe(message);
    });
    it('keeps localizing notifications produced with the legacy ticker', () => {
        expect(localizeNotificationMessage('Successfully received 1 \u0058NO!', translate))
            .toBe('Réception de 1 Ӿ réussie !');
        expect(localizeNotificationMessage('Incoming \u0058NO is waiting. Unlock your Ledger, open the Nano app, then click Reconnect to receive it.', translate)).toContain('Des Ӿ sont en attente de réception');
    });

});
