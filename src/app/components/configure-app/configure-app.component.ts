import { secureEndpoint } from '../../services/endpoint-policy';
import { Component, OnInit, OnDestroy, Renderer2, ChangeDetectionStrategy, inject, afterEveryRender, ElementRef, ChangeDetectorRef } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { DeviceUnlockService } from '../../services/device-unlock.service';
import { ReceivablePushService } from '../../services/receivable-push.service';
import {WalletService} from '../../services/wallet.service';
import {NotificationService} from '../../services/notification.service';
import {AppSettingsService, AppSettings, PoWSource} from '../../services/app-settings.service';
import {DesktopService} from '../../services/desktop.service';
import {PriceService} from '../../services/price.service';
import {PowService} from '../../services/pow.service';
import {PoWApiKeyVaultService, PoWVaultUnlockError} from '../../services/pow-api-key-vault.service';
import {WorkPoolService} from '../../services/work-pool.service';
import {AddressBookService} from '../../services/address-book.service';
import type {QRType} from '../qr-modal/qr-modal.component';
import {ApiService} from '../../services/api.service';
import {RpcNodeRankingService} from '../../services/rpc-node-ranking.service';
import {WebsocketService} from '../../services/websocket.service';
import {NodeService} from '../../services/node.service';
import {UtilService} from '../../services/util.service';
import {BehaviorSubject, Subscription} from 'rxjs';
import {RepresentativeService, StoredRepresentative} from '../../services/representative.service';
import { getDirectoryRepresentativeName, getDirectoryRepresentatives } from '../../services/representative-directory';
import { RepresentativeMonitorService, RepresentativeMonitorSnapshot } from '../../services/representative-monitor.service';
import {QrModalService} from '../../services/qr-modal.service';
import { TranslocoService } from '@jsverse/transloco';

@Component({
    selector: 'app-configure-app',
    templateUrl: './configure-app.component.html',
    styleUrls: ['./configure-app.component.css'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})

export class ConfigureAppComponent implements OnInit, OnDestroy {
  private readonly failoverSubscription = new Subscription();
  private readonly route = inject(ActivatedRoute);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private pushSettingsScrolled = false;
  private readonly changeDetector = inject(ChangeDetectorRef);

  constructor(
    private walletService: WalletService,
    private notifications: NotificationService,
    private appSettings: AppSettingsService,
    private addressBook: AddressBookService,
    public pow: PowService,
    public powApiKeyVault: PoWApiKeyVaultService,
    private api: ApiService,
    public rpcRanking: RpcNodeRankingService,
    private websocket: WebsocketService,
    private workPool: WorkPoolService,
    private repService: RepresentativeService,
    private node: NodeService,
    private util: UtilService,
    private price: PriceService,
    private renderer: Renderer2,
    private qrModalService: QrModalService,
    private translocoService: TranslocoService,
    private desktop: DesktopService,
    private representativeMonitor: RepresentativeMonitorService) {
    // Transloco may render the settings after the router has attempted anchor scrolling.
    afterEveryRender(() => {
      if (this.route.snapshot.fragment !== 'android-push-notifications') {
        this.pushSettingsScrolled = false;
        return;
      }
      if (this.pushSettingsScrolled) return;
      const section = this.host.nativeElement.querySelector<HTMLElement>('#android-push-notifications');
      if (!section) return;
      this.pushSettingsScrolled = true;
      section.scrollIntoView({ block: 'start', behavior: 'instant' });
    });
  }
  wallet = this.walletService.wallet;

  languages = this.translocoService.getAvailableLangs() as [{id: string, label: string}];
  selectedLanguage = this.languages[0].id;

  denominations = [
    { name: 'Ӿ', value: 'mnano' },
    { name: 'knano', value: 'knano' },
    { name: 'nano', value: 'nano' },
  ];
  selectedDenomination = this.denominations[0].value;

  // Keep translation keys until the template renders. Transloco loads its language
  // asynchronously; translating here would permanently capture raw keys before load.
  storageOptions = [
    { name: 'configure-app.storage-options.browser-local-storage', value: 'localStorage' },
    { name: 'configure-app.storage-options.none', value: 'none' },
  ];
  selectedStorage = this.storageOptions[0].value;

  currencies = [
    { name: 'configure-app.currencies.none', value: '' },
    { name: 'USD - US Dollar', value: 'USD' },
    { name: 'BTC - Bitcoin', value: 'BTC' },
    { name: 'AUD - Australian Dollar', value: 'AUD' },
    { name: 'BRL - Brazilian Real', value: 'BRL' },
    { name: 'CAD - Canadian Dollar', value: 'CAD' },
    { name: 'CHF - Swiss Franc', value: 'CHF' },
    { name: 'CLP - Chilean Peso', value: 'CLP' },
    { name: 'CNY - Chinese Yuan', value: 'CNY' },
    { name: 'CZK - Czech Koruna', value: 'CZK' },
    { name: 'DKK - Danish Krown', value: 'DKK' },
    { name: 'EUR - Euro', value: 'EUR' },
    { name: 'GBP - British Pound', value: 'GBP' },
    { name: 'HKD - Hong Kong Dollar', value: 'HKD' },
    { name: 'HUF - Hungarian Forint', value: 'HUF' },
    { name: 'IDR - Indonesian Rupiah', value: 'IDR' },
    { name: 'ILS - Israeli New Shekel', value: 'ILS' },
    { name: 'INR - Indian Rupee', value: 'INR' },
    { name: 'JPY - Japanese Yen', value: 'JPY' },
    { name: 'KRW - South Korean Won', value: 'KRW' },
    { name: 'MXN - Mexican Peso', value: 'MXN' },
    { name: 'MYR - Malaysian Ringgit', value: 'MYR' },
    { name: 'NOK - Norwegian Krone', value: 'NOK' },
    { name: 'NZD - New Zealand Dollar', value: 'NZD' },
    { name: 'PHP - Philippine Piso', value: 'PHP' },
    { name: 'PKR - Pakistani Rupee', value: 'PKR' },
    { name: 'PLN - Polish Zloty', value: 'PLN' },
    { name: 'RUB - Russian Ruble', value: 'RUB' },
    { name: 'SEK - Swedish Krona', value: 'SEK' },
    { name: 'SGD - Singapore Dollar', value: 'SGD' },
    { name: 'THB - Thai Baht', value: 'THB' },
    { name: 'TRY - Turkish Lira', value: 'TRY' },
    { name: 'TWD - New Taiwan Dollar', value: 'TWD' },
    { name: 'ZAR - South African Rand', value: 'ZAR' },
  ];
  selectedCurrency = this.currencies[0].value;

  nightModeOptions = [
    { name: 'configure-app.night-mode-options.enabled', value: 'enabled' },
    { name: 'configure-app.night-mode-options.disabled', value: 'disabled' },
  ];
  selectedNightModeOption = this.nightModeOptions[0].value;

  identiconOptions = [
    { name: 'configure-app.identicon-options.none', value: 'none' },
    { name: 'configure-app.identicon-options.nanoidenticons-by-keerifox', value: 'nanoidenticons' },
    { name: 'configure-app.identicon-options.natricon-by-appditto', value: 'natricon' },
  ];
  selectedIdenticonOption = this.identiconOptions[0].value;

  inactivityOptions = [
    { name: 'configure-app.identicon-options.never', params: {}, value: 0 },
    { name: 'configure-app.identicon-options.1-minute', params: {}, value: 1 },
    { name: 'configure-app.identicon-options.x-minutes', params: { minutes: 5 }, value: 5 },
    { name:  'configure-app.identicon-options.x-minutes', params: { minutes: 15 }, value: 15 },
    { name:  'configure-app.identicon-options.x-minutes', params: { minutes: 30 }, value: 30 },
    { name: 'configure-app.identicon-options.1-hour', params: {}, value: 60 },
    { name: 'configure-app.identicon-options.x-hours', params: { hours: 6 }, value: 360 },
  ];
  selectedInactivityMinutes = this.inactivityOptions[4].value;

  powOptions: Array<{name: string; value: PoWSource}> = [
    { name: 'configure-app.pow-options.best-option-available', value: 'best' },
    { name: 'configure-app.pow-options.external-nano-to', value: 'nanoTo' },
    { name: 'configure-app.pow-options.client-side-gpu-webgl', value: 'clientWebGL' },
    { name: 'configure-app.pow-options.client-side-cpu-slowest', value: 'clientCPU' },
    { name: 'configure-app.pow-options.external-selected-server', value: 'server' },
    { name: 'configure-app.pow-options.external-custom-server', value: 'custom' },
  ];
  selectedPoWOption = this.powOptions[0].value;
  powApiKeyInput = '';
  powApiKeyLabel = '';
  powSelectedKeyId = '';
  powVaultPassphrase = '';
  powVaultBusy = false;
  readonly deviceUnlock = inject(DeviceUnlockService);
  readonly receivablePush = inject(ReceivablePushService);
  deviceUnlockSupported = false;
  powEnableDeviceUnlock = false;

  selectedPowKeyId(): string {
    const options = this.powApiKeyVault.getKeySummaries('nano-to');
    const chosen = options.find(entry => entry.id === this.powSelectedKeyId) ||
      options.find(entry => entry.active) || options[0];
    return chosen?.id || '';
  }

  private async registerPowDeviceUnlock(password: string): Promise<void> {
    if (!this.powEnableDeviceUnlock || !this.deviceUnlockSupported) return;
    const binding = this.powApiKeyVault.getDeviceUnlockBinding();
    if (!binding || !this.powApiKeyVault.isUnlocked) return;
    try {
      await this.deviceUnlock.enroll('pow', password, binding);
      if (binding !== this.powApiKeyVault.getDeviceUnlockBinding() || !this.powApiKeyVault.isUnlocked) {
        this.deviceUnlock.remove('pow');
        throw new Error('Vault changed during device enrollment');
      }
      this.notifications.sendSuccess(this.translocoService.translate('device-unlock.enabled'));
    } catch {
      // The password unlock has already succeeded: never roll it back.
      this.notifications.sendWarning(this.translocoService.translate('device-unlock.failed'));
    } finally {
      this.powEnableDeviceUnlock = false;
    }
  }

  async unlockPowWithDevice(): Promise<void> {
    if (this.powVaultBusy || !this.deviceUnlockSupported ||
        !this.powApiKeyVault.hasVault || this.powApiKeyVault.isUnlocked) return;
    const binding = this.powApiKeyVault.getDeviceUnlockBinding();
    if (!binding) return;
    this.powVaultBusy = true;
    try {
      const password = await this.deviceUnlock.unlock('pow', binding);
      if (binding !== this.powApiKeyVault.getDeviceUnlockBinding()) throw new Error('Vault changed');
      await this.powApiKeyVault.unlock(password);
      this.pow.syncProviderFromSettings(true);
      this.notifications.sendSuccess(this.translocoService.translate('configure-app.pow-api-vault.unlocked'));
    } catch {
      this.notifications.sendWarning(this.translocoService.translate('device-unlock.failed'));
    } finally {
      this.powVaultBusy = false;
    }
  }

  disablePowDeviceUnlock(): void {
    if (this.powVaultBusy) return;
    this.deviceUnlock.remove('pow');
    this.powEnableDeviceUnlock = false;
    this.notifications.sendSuccess(this.translocoService.translate('device-unlock.disabled'));
  }

  async savePowApiKey(): Promise<void> {
    if (this.powVaultBusy) return;
    this.powVaultBusy = true;
    try {
      const password = this.powVaultPassphrase;
      this.powSelectedKeyId = await this.powApiKeyVault.saveKey(
        'nano-to', this.powApiKeyInput, this.powVaultPassphrase, this.powApiKeyLabel);
      this.pow.syncProviderFromSettings(true);
      this.notifications.sendSuccess(this.translocoService.translate('configure-app.pow-api-vault.saved'));
      await this.registerPowDeviceUnlock(password);
    } catch (_) {
      this.notifications.sendError(this.translocoService.translate('configure-app.pow-api-vault.failed'));
    } finally {
      this.powApiKeyInput = '';
      this.powApiKeyLabel = '';
      this.powVaultPassphrase = '';
      this.powVaultBusy = false;
    }
  }
  async unlockPowApiKeys(): Promise<void> {
    if (this.powVaultBusy || !this.powApiKeyVault.hasVault || this.powApiKeyVault.isUnlocked) return;
    // Keep the action available for a locked vault. An empty passphrase should
    // guide the user to the existing input, not attempt an invalid unlock.
    if (!this.powVaultPassphrase.trim()) {
      document.getElementById('pow-vault-passphrase')?.focus();
      return;
    }
    this.powVaultBusy = true;
    try {
      const password = this.powVaultPassphrase;
      await this.powApiKeyVault.unlock(password);
      this.pow.syncProviderFromSettings(true);
      this.notifications.sendSuccess(this.translocoService.translate('configure-app.pow-api-vault.unlocked'));
      await this.registerPowDeviceUnlock(password);
    } catch (error) {
      if (error instanceof PoWVaultUnlockError) {
        const key = error.erased ? 'configure-app.pow-api-vault.unlock-erased'
          : 'configure-app.pow-api-vault.unlock-incorrect';
        this.notifications.sendError(this.translocoService.translate(key, {
          remaining: error.remainingAttempts
        }));
        if (error.erased) this.pow.syncProviderFromSettings(true);
      } else {
        this.notifications.sendError(this.translocoService.translate('configure-app.pow-api-vault.failed'));
      }
    } finally {
      this.powVaultPassphrase = '';
      this.powVaultBusy = false;
    }
  }
  async activatePowApiKey(): Promise<void> {
    if (this.powVaultBusy) return;
    const id = this.selectedPowKeyId();
    if (!id || !this.powApiKeyVault.isUnlocked) return;
    this.powVaultBusy = true;
    try {
      await this.powApiKeyVault.activateKey('nano-to', id);
      this.pow.syncProviderFromSettings(true);
      this.notifications.sendSuccess(this.translocoService.translate('configure-app.pow-api-vault.activated'));
    } catch (_) {
      this.notifications.sendError(this.translocoService.translate('configure-app.pow-api-vault.failed'));
    } finally {
      this.powVaultPassphrase = '';
      this.powVaultBusy = false;
    }
  }
  async removePowApiKey(): Promise<void> {
    if (this.powVaultBusy || !this.powApiKeyVault.isUnlocked) return;
    const id = this.selectedPowKeyId();
    if (!id) return;
    const UIkit = (window as unknown as {UIkit: {modal: {confirm(message: string): Promise<void>}}}).UIkit;
    try {
      await UIkit.modal.confirm(this.translocoService.translate('configure-app.pow-api-vault.delete-confirm'));
    } catch (_) {
      // Cancel must leave the selected key and all other vault entries intact.
      return;
    }
    this.powVaultBusy = true;
    try {
      // A non-extractable AES key is held only while the vault is unlocked.
      // Deleting one entry does not require an unrelated "new API key" input
      // or re-entering the vault phrase; the remaining secrets stay encrypted.
      await this.powApiKeyVault.removeKey('nano-to', null, id);
      this.powSelectedKeyId = '';
      this.pow.syncProviderFromSettings(true);
      this.notifications.sendSuccess(this.translocoService.translate('configure-app.pow-api-vault.deleted'));
    } catch (_) {
      this.notifications.sendError(this.translocoService.translate('configure-app.pow-api-vault.failed'));
    } finally {
      this.powVaultBusy = false;
    }
  }
  lockPowApiKeys(): void {
    this.powApiKeyVault.lock();
    this.pow.syncProviderFromSettings(true);
    this.powApiKeyInput = '';
    this.powApiKeyLabel = '';
    this.powVaultPassphrase = '';
  }

  multiplierOptions = [
    { name: 'configure-app.multiplier-options.default-1x-or-1-64x', value: 1 },
    { name: '2x', value: 2 },
    { name: '4x', value: 4 },
    { name: '8x', value: 8 },
    { name: '16x', value: 16 },
    { name: '32x', value: 32 },
    { name: '64x', value: 64 },
  ];
  selectedMultiplierOption: number = this.multiplierOptions[0].value;

  pendingOptions = [
    { name: 'configure-app.pending-options.automatic-largest-amount-first', value: 'amount' },
    { name: 'configure-app.pending-options.automatic-oldest-transaction-first', value: 'date' },
    { name: 'configure-app.pending-options.manual', value: 'manual' },
  ];
  selectedPendingOption = this.pendingOptions[0].value;

  decentralizedAliasesOptions = [
    { name: 'configure-app.decentralized-aliases-options.disabled', value: 'disabled' },
    { name: 'configure-app.decentralized-aliases-options.enabled', value: 'enabled' },
  ];
  selectedDecentralizedAliasesOption = this.decentralizedAliasesOptions[0].value;

  // prefixOptions = [
  //   { name: 'xrb_', value: 'xrb' },
  //   { name: 'nano_', value: 'nano' },
  // ];
  // selectedPrefix = this.prefixOptions[0].value;

  serverOptions: AppSettingsService['serverOptions'] = [];
  selectedServer: string | null = null;
  serverNodeName = '';
  // Local-node management is independent of the active RPC selection.
  localNodeToDeleteId = '';
  localNodes = () => this.serverOptions.filter(server => server.isLocal);
  localNodeToDelete = () => this.localNodes().find(server =>
    server.value === this.localNodeToDeleteId);

  defaultRepresentative: string | null = null;
  representativeResults$ = new BehaviorSubject<StoredRepresentative[]>([]);
  showRepresentatives = false;
  representativeListMatch = '';
  repStatus: number | null = null;
  representativeList: StoredRepresentative[] = [];
  defaultRepMonitor: RepresentativeMonitorSnapshot | null = null;
  browseDefaultReps = false;
  defaultRepSearch = '';

  serverAPI: string | null = null;
  serverAPIUpdated: string | null = null;
  serverWS: string | null = null;
  serverAuth: string | null = null;
  minimumReceive: string | null = null;

  private statsRequest = 0;
  nodeStatsServer: string | null = null;
  nodeBlockCount: string | null = null;
  nodeUnchecked: string | null = null;
  nodeCemented: string | null = null;
  nodeUncemented: string | null = null;
  peersStakeReq: string | null = null;
  peersStakeTotal: string | null = null;
  nodeVendor: string | null = null;
  nodeNetwork: string | null = null;
  statsRefreshEnabled = true;
  shouldRandom: string | null = null;

  customWorkServer = '';

  showServerValues = () => this.selectedServer && this.selectedServer !== 'random' && this.selectedServer !== 'offline';
  showStatValues = () => this.selectedServer && this.selectedServer !== 'offline';
  showServerConfigs = () => !!this.selectedServer && (this.selectedServer === 'custom' ||
    !!this.serverOptions.find(server => server.value === this.selectedServer && server.isLocal));
  selectedLocalNode = () => this.serverOptions.find(server =>
    server.value === this.selectedServer && server.isLocal);
  // The node dropdown only lists RPC nodes; these are independent actions.
  availableServerNodes = () => this.serverOptions.filter(server => !!server.api && server.value !== 'custom');
  selectedServerIsNode = () => this.availableServerNodes().some(server =>
    server.value === this.selectedServer);
  selectServerMode(mode: 'random' | 'custom' | 'offline') {
    this.selectedServer = mode;
    this.serverConfigChange(mode);
    if (mode === 'random') {
      // The user can inspect fresh results before applying the choice.
      // The scan is independent of wallet state and never blocks the UI.
      void this.rpcRanking.refresh().catch(() => {});
    }
  }
  selectServerNode(value: string) {
    if (!value || !this.availableServerNodes().some(server => server.value === value)) return;
    this.selectedServer = value;
    this.serverConfigChange(value);
  }

  async ngOnInit() {
    void this.receivablePush.checkAvailability().then(() => this.changeDetector.markForCheck());
    void this.deviceUnlock.isSupported().then(supported => this.deviceUnlockSupported = supported);
    this.loadFromSettings();
    this.failoverSubscription.add(this.appSettings.serverFailover$.subscribe(() => {
      // Keep the visible Server Configuration in sync without discarding
      // unrelated, unsaved form edits.
      this.selectedServer = this.appSettings.settings.serverName;
      this.serverAPI = this.appSettings.settings.serverAPI;
      this.serverAPIUpdated = this.serverAPI;
      this.serverWS = this.appSettings.settings.serverWS;
      this.serverAuth = null;
      this.resetNodeStats();
      void this.updateNodeStats();
    }));
    this.updateNodeStats();
    // On an offline first launch, every optional stats request may fail before
    // the cable is reconnected. A fresh successful WS connection to the
    // selected node is the right opportunity to reload the empty stats panel.
    // Avoid extra metadata probes if values were already loaded.
    this.failoverSubscription.add(this.websocket.connected$.subscribe(() => {
      if (this.statsRefreshEnabled && !this.nodeBlockCount && !this.nodeVendor &&
          this.appSettings.settings.serverAPI) {
        void this.updateNodeStats();
      }
    }));

    setTimeout(() => this.populateRepresentativeList(), 500);
  }

  ngOnDestroy(): void {
    this.failoverSubscription.unsubscribe();
  }

  async populateRepresentativeList() {
    this.defaultRepMonitor = await this.representativeMonitor.getSnapshot();
    const localReps = this.repService.getSortedRepresentatives();
    const monitoredReps: StoredRepresentative[] = (this.defaultRepMonitor?.representatives || [])
      .filter(rep => !!rep.name).map(rep => ({ id: rep.account, name: rep.name! }));
    this.representativeList = [...localReps, ...monitoredReps, ...getDirectoryRepresentatives()]
      .filter((rep, index, list) =>
        list.findIndex(item => item.id.toLowerCase() === rep.id.toLowerCase()) === index);
    // Refresh options if the user opened the inline browser while its sources loaded.
    // Do not change whether it is open or the representative already selected.
    this.searchRepresentatives();
  }

  toggleDefaultRepBrowser() {
    this.browseDefaultReps = !this.browseDefaultReps;
    this.defaultRepSearch = '';
    this.searchRepresentatives();
  }

  private resetNodeStats() {
    this.statsRequest++;
    this.nodeStatsServer = null;
    this.nodeBlockCount = this.nodeUnchecked = this.nodeCemented = this.nodeUncemented = null;
    this.peersStakeReq = this.peersStakeTotal = this.nodeVendor = this.nodeNetwork = null;
  }

  async updateNodeStats(refresh = false) {
    if (refresh && !this.statsRefreshEnabled) return;
    this.resetNodeStats();
    const endpoint = this.appSettings.settings.serverAPI;
    if (!endpoint) return;
    const request = this.statsRequest;
    const current = () => request === this.statsRequest && endpoint === this.appSettings.settings.serverAPI;
    this.statsRefreshEnabled = false;
    try {
      try {
        const blockCount = await this.api.optionalBlockCount();
        if (!current()) return;
        this.nodeStatsServer = endpoint;
        if (blockCount) {
          this.nodeBlockCount = Number(blockCount.count).toLocaleString('en-US');
          this.nodeUnchecked = blockCount.unchecked === null
            ? null : blockCount.unchecked.toLocaleString('en-US');
          this.nodeCemented = Number(blockCount.cemented).toLocaleString('en-US');
          this.nodeUncemented = Number(blockCount.count - blockCount.cemented).toLocaleString('en-US');
        }
      } catch { console.warn('Failed to get node stats: block count'); }
      if (!current()) return;
      try {
        const quorumData = await this.api.confirmationQuorum();
        if (!current()) return;
        this.nodeStatsServer = endpoint;
        this.peersStakeReq = quorumData ? Number(this.util.nano.rawToMnano(quorumData.quorum_delta)).toLocaleString('en-US') : null;
        this.peersStakeTotal = quorumData ? Number(this.util.nano.rawToMnano(quorumData.peers_stake_total)).toLocaleString('en-US') : null;
      } catch { console.warn('Failed to get node stats: confirmation quorum'); }
      if (!current()) return;
      try {
        const version = await this.api.version();
        if (!current()) return;
        this.nodeStatsServer = endpoint;
        this.nodeVendor = version?.node_vendor ?? null;
        this.nodeNetwork = version?.network ?? null;
      } catch { console.warn('Failed to get node stats: version'); }
    } finally {
      if (request === this.statsRequest) {
        if (endpoint !== this.appSettings.settings.serverAPI) this.resetNodeStats();
        this.statsRefreshEnabled = true;
      }
    }
  }

  loadFromSettings() {
    this.pow.syncProviderFromSettings();
    const settings = this.appSettings.settings;

    const matchingLanguage = this.languages.find(language => language.id === settings.language);
    this.selectedLanguage = matchingLanguage?.id || this.languages[0].id;

    const matchingCurrency = this.currencies.find(d => d.value === settings.displayCurrency);
    this.selectedCurrency = matchingCurrency?.value || this.currencies[0].value;

    const nightModeOptionString = (settings.lightModeEnabled === true) ? 'disabled' : 'enabled';
    const matchingNightModeOption = this.nightModeOptions.find(d => d.value === nightModeOptionString);
    this.selectedNightModeOption = matchingNightModeOption?.value || this.nightModeOptions[0].value;

    const matchingIdenticonOptions = this.identiconOptions.find(d => d.value === settings.identiconsStyle);
    this.selectedIdenticonOption = matchingIdenticonOptions?.value || this.identiconOptions[0].value;

    const matchingStorage = this.storageOptions.find(d => d.value === settings.walletStore);
    this.selectedStorage = matchingStorage?.value || this.storageOptions[0].value;

    const matchingInactivityMinutes = this.inactivityOptions.find(d => d.value === settings.lockInactivityMinutes);
    this.selectedInactivityMinutes = matchingInactivityMinutes ? matchingInactivityMinutes.value : this.inactivityOptions[4].value;

    const matchingPowOption = this.powOptions.find(d => d.value === settings.powSource);
    this.selectedPoWOption = matchingPowOption ? matchingPowOption.value : this.powOptions[0].value;

    const matchingMultiplierOption = this.multiplierOptions.find(d => d.value === settings.multiplierSource);
    this.selectedMultiplierOption = matchingMultiplierOption ? matchingMultiplierOption.value : this.multiplierOptions[0].value;

    this.customWorkServer = settings.customWorkServer;

    const matchingPendingOption = this.pendingOptions.find(d => d.value === settings.pendingOption);
    this.selectedPendingOption = matchingPendingOption ? matchingPendingOption.value : this.pendingOptions[0].value;

    const matchingDecentralizedAliasesOption = this.decentralizedAliasesOptions.find(d => d.value === settings.decentralizedAliasesOption);
    this.selectedDecentralizedAliasesOption = matchingDecentralizedAliasesOption ? matchingDecentralizedAliasesOption.value : this.decentralizedAliasesOptions[0].value;

    this.serverOptions = this.appSettings.serverOptions;
    this.selectedServer = settings.serverName;
    this.localNodeToDeleteId = this.serverOptions.find(server =>
      server.value === settings.serverName && server.isLocal)?.value || '';
    this.serverNodeName = this.serverOptions.find(server => server.value === settings.serverName && server.isLocal)?.name || '';
    this.serverAPI = settings.serverAPI;
    this.serverAPIUpdated = this.serverAPI;
    this.serverWS = settings.serverWS;
    // Never prefill a secret into a browser input. Leaving it blank preserves
    // any in-memory credential for the unchanged endpoint on Save.
    this.serverAuth = null;

    this.minimumReceive = settings.minimumReceive;
    this.defaultRepresentative = settings.defaultRepresentative;
    if (this.defaultRepresentative) {
      this.validateRepresentative();
    }
  }

  async updateDisplaySettings() {
    if (this.selectedNightModeOption === 'disabled') {
      this.renderer.addClass(document.body, 'light-mode');
      this.renderer.removeClass(document.body, 'dark-mode');
      this.appSettings.setAppSetting('lightModeEnabled', true);
    } else {
      this.renderer.addClass(document.body, 'dark-mode');
      this.renderer.removeClass(document.body, 'light-mode');
      this.appSettings.setAppSetting('lightModeEnabled', false);
    }

    this.appSettings.setAppSetting('identiconsStyle', this.selectedIdenticonOption);

    const newCurrency = this.selectedCurrency;
    // const updatePrefixes = this.appSettings.settings.displayPrefix !== this.selectedPrefix;
    const reloadFiat = this.appSettings.settings.displayCurrency !== newCurrency;
    this.notifications.sendSuccess(this.translocoService.translate('configure-app.app-display-settings-successfully-updated'));

    if (reloadFiat) {
      // Reload prices with our currency, then call to reload fiat balances.
      await this.price.getPrice(newCurrency);
      this.appSettings.setAppSetting('displayCurrency', newCurrency);
      this.walletService.reloadFiatBalances();
    }

    this.appSettings.setAppSetting('language', this.selectedLanguage);
    this.translocoService.setActiveLang(this.selectedLanguage);
    this.receivablePush.scheduleSync();
    void this.desktop.setMenuLanguage(this.selectedLanguage);

    // if (updatePrefixes) {
    //   this.appSettings.setAppSetting('displayPrefix', this.selectedPrefix);
      // Go through accounts?
      // this.wallet.accounts.forEach(account => {
      //   account.id = this.util.account.setPrefix(account.id, this.selectedPrefix);
      // });
      // this.walletService.saveWalletExport();
      //
      // this.addressBook.addressBook.forEach(entry => {
      //   entry.account = this.util.account.setPrefix(entry.account, this.selectedPrefix);
      // });
      // this.addressBook.saveAddressBook();
    // }

  }

  async onPushPreferenceChange(kind: 'receivable' | 'outgoing' | 'amounts' | 'updates', event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const requested = input.checked;
    const confirmed = () => {
      switch (kind) {
        case 'receivable': return this.receivablePush.receivableEnabled;
        case 'outgoing': return this.receivablePush.outgoingEnabled;
        case 'amounts': return this.receivablePush.showAmounts;
        case 'updates': return this.receivablePush.updatesEnabled;
      }
    };
    // The browser toggles the checkbox before the asynchronous server update.
    // Keep the last confirmed value until registration succeeds, including on failure.
    input.checked = confirmed();
    try {
      switch (kind) {
        case 'receivable':
          await (requested ? this.enableReceivablePush() : this.disableReceivablePush());
          break;
        case 'outgoing':
          await (requested ? this.enableOutgoingPush() : this.disableOutgoingPush());
          break;
        case 'amounts':
          await this.setPushAmounts(requested);
          break;
        case 'updates':
          await (requested ? this.enableUpdatePush() : this.disableUpdatePush());
          break;
      }
    } finally {
      input.checked = confirmed();
      this.changeDetector.markForCheck();
    }
  }

  async setPushAmounts(enabled: boolean): Promise<void> {
    if (!(await this.receivablePush.setShowAmounts(enabled))) {
      this.notifications.sendWarning(this.translocoService.translate('configure-app.receivable-push.' + (this.receivablePush.failureKey || 'failed')));
    }
  }

  async retryPushAvailability(): Promise<void> {
    await this.receivablePush.retryAvailability();
    this.changeDetector.markForCheck();
  }

  async enableReceivablePush(): Promise<void> {
    if (!(await this.receivablePush.enableReceivable())) {
      this.notifications.sendWarning(this.translocoService.translate('configure-app.receivable-push.' + (this.receivablePush.failureKey || 'failed')));
    }
  }

  async disableReceivablePush(): Promise<void> {
    if (!(await this.receivablePush.disableReceivable())) {
      this.notifications.sendWarning(this.translocoService.translate('configure-app.receivable-push.' + (this.receivablePush.failureKey || 'failed')));
    }
  }

  async enableOutgoingPush(): Promise<void> {
    if (!(await this.receivablePush.enableOutgoing())) {
      this.notifications.sendWarning(this.translocoService.translate('configure-app.receivable-push.' + (this.receivablePush.failureKey || 'failed')));
    }
  }

  async disableOutgoingPush(): Promise<void> {
    if (!(await this.receivablePush.disableOutgoing())) {
      this.notifications.sendWarning(this.translocoService.translate('configure-app.receivable-push.' + (this.receivablePush.failureKey || 'failed')));
    }
  }

  async enableUpdatePush(): Promise<void> {
    if (!(await this.receivablePush.enableUpdates())) {
      this.notifications.sendWarning(this.translocoService.translate('configure-app.receivable-push.' + (this.receivablePush.failureKey || 'failed')));
    }
  }

  async disableUpdatePush(): Promise<void> {
    if (!(await this.receivablePush.disableUpdates())) {
      this.notifications.sendWarning(this.translocoService.translate('configure-app.receivable-push.' + (this.receivablePush.failureKey || 'failed')));
    }
  }

  async updateWalletSettings() {
    if (this.customWorkServer && this.customWorkServer.trim()) {
      try {
        this.customWorkServer = secureEndpoint(this.customWorkServer, 'rpc');
        const parsed = new URL(this.customWorkServer);
        if (parsed.hostname === 'rpc.nano.to' &&
            (parsed.search || parsed.username || parsed.password)) {
          return this.notifications.sendWarning(this.translocoService.translate('configure-app.pow-api-vault.no-url-keys'));
        }
      } catch (_) {
        return this.notifications.sendWarning(this.translocoService.translate('ui-notifications.endpoint-work-https'));
      }
    }
    const newStorage = this.selectedStorage;
    const resaveWallet = this.appSettings.settings.walletStore !== newStorage;

    // ask for user confirmation before clearing the wallet cache
    if (resaveWallet && newStorage === this.storageOptions[1].value) {
      const UIkit = (window as unknown as {UIkit: {modal: {confirm(message: string): Promise<void>}}}).UIkit;
      try {
        await UIkit.modal.confirm(
          `<p class="uk-alert uk-alert-danger"><br><span class="uk-flex"><span uk-icon="icon: warning; ratio: 3;" class="uk-align-center"></span></span>
          <span style="font-size: 18px;">
          ${ this.translocoService.translate('configure-app.you-are-about-to-disable-storage-of-all-wallet-data-which') }
          </span><br>
          ${ this.walletService.isConfigured() ? '<br><b style="font-size: 18px;">' + this.translocoService.translate('reset-wallet.before-continuing-make-sure-you-have-saved-the-nano-seed') + '</b><br><br><span style="font-size: 18px;"><b>' + this.translocoService.translate('reset-wallet.you-will-not-be-able-to-recover-the-funds-without-a-backup') + '</b></span></p><br>' : '' }`
        );
      } catch (err) {
        // pressing cancel, reset storage setting and interrupt
        this.selectedStorage = this.storageOptions[0].value;
        this.notifications.sendInfo(this.translocoService.translate('configure-app.switched-back-to-browser-local-storage-for-the-wallet-data'), {length: 10000});
        return;
      }
    }

    let newPoW = this.selectedPoWOption;
    const newMultiplier = this.selectedMultiplierOption;
    const pendingOption = this.selectedPendingOption;
    let minReceive: string | null = null;
    if (this.minimumReceive !== null && this.util.account.isValidNanoAmount(this.minimumReceive)) {
      minReceive = this.minimumReceive;
    }

    const decentralizedAliasesOption = this.selectedDecentralizedAliasesOption;

    // reload pending if threshold changes or if receive priority changes from manual to auto
    let reloadPending = this.appSettings.settings.minimumReceive !== this.minimumReceive
    || (pendingOption !== 'manual' && pendingOption !== this.appSettings.settings.pendingOption);

    if (this.defaultRepresentative && this.defaultRepresentative.length) {
      const valid = this.util.account.isValidAccount(this.defaultRepresentative);
      if (!valid) {
        return this.notifications.sendWarning(
          this.translocoService.translate('configure-app.default-representative-is-not-a-valid-account')
        );
      }
    }

    if (this.appSettings.settings.powSource !== newPoW) {
      if (newPoW === 'clientWebGL' && !this.pow.hasWebGLSupport()) {
        this.notifications.sendWarning(this.translocoService.translate('configure-app.webgl-support-not-available-set-pow-to-best'));
        newPoW = 'best';
      }
      if (newPoW === 'clientCPU' && !this.pow.hasWorkerSupport()) {
        this.notifications.sendWarning(this.translocoService.translate('configure-app.cpu-worker-support-not-available-set-pow-to-best'));
        newPoW = 'best';
      }
      // reset multiplier when not using it to avoid user mistake
      if (newPoW !== 'clientWebGL' && newPoW !== 'clientCPU' && newPoW !== 'custom') {
        this.selectedMultiplierOption = this.multiplierOptions[0].value;
      }
      // Cancel ongoing PoW if the old method was local PoW
      if (this.appSettings.settings.powSource === 'clientWebGL' || this.appSettings.settings.powSource === 'clientCPU') {
        // Check if work is ongoing, and cancel it
        if (this.pow.cancelAllPow(false)) {
          reloadPending = true; // force reload balance => re-work pow
        }
      }
    } else if ((newPoW === 'clientWebGL' || newPoW === 'clientCPU') &&
      newMultiplier < this.appSettings.settings.multiplierSource) {
      // Cancel pow and re-work if multiplier is lower than earlier
      if (this.pow.cancelAllPow(false)) {
        reloadPending = true;
      }
    }

    // reset work cache so that the new PoW will be used but only if larger than before
    if (
      newMultiplier > this.appSettings.settings.multiplierSource &&
      newMultiplier > 1 &&
      ((newPoW === 'clientWebGL' && this.pow.hasWebGLSupport()) ||
      (newPoW === 'clientCPU' && this.pow.hasWorkerSupport()))
    ) {
      // if user accept to reset cache
      if (await this.clearWorkCache()) {
        reloadPending = true; // force reload balance => re-work pow
      }
    }

    const newSettings: Partial<AppSettings> = {
      walletStore: newStorage,
      lockInactivityMinutes: Number(this.selectedInactivityMinutes),
      powSource: newPoW,
      multiplierSource: Number(this.selectedMultiplierOption),
      customWorkServer: this.customWorkServer,
      pendingOption: pendingOption,
      decentralizedAliasesOption: decentralizedAliasesOption,
      minimumReceive: minReceive,
      defaultRepresentative: this.defaultRepresentative || null,
    };

    this.appSettings.setAppSettings(newSettings);
    this.receivablePush.scheduleSync();
    this.pow.syncProviderFromSettings(true);
    if (this.walletService.isConfigured() && (newPoW === 'server' || newPoW === 'best')) {
      // A manually chosen automatic PoW mode may request discovery, without
      // delaying the settings save or switching the wallet's RPC endpoint.
      void this.pow.initializeAndroidPwaExternalPoW();
    }
    this.notifications.sendSuccess(this.translocoService.translate('configure-app.app-wallet-settings-successfully-updated'));

    if (resaveWallet) {
      this.walletService.saveWalletExport(); // If swapping the storage engine, resave the wallet
    }
    if (reloadPending) {
      this.walletService.reloadBalances().catch(() => this.notifications.sendWarning(this.translocoService.translate('ui-notifications.refresh-balance-failed')));
    }
  }

  async updateServerSettings() {
    const newSettings: Partial<AppSettings> = {
      serverName: this.selectedServer ?? 'twister32-rsnano',
      // Set below, after any local node edits are saved and eligibility is
      // known. Public nodes remain preferred while healthy but can fail over.
      serverPinned: false,
      serverAPI: null, serverWS: null, serverAuth: null
    };
    if (this.selectedServer === 'random') {
      // Only an explicit user selection waits for the background results.
      // The regular first launch NEVER waits for a ranking.
      await this.rpcRanking.refresh();
    }
    if (this.showServerConfigs()) {
      if (!this.serverAPI?.trim()) {
        return this.notifications.sendWarning(this.translocoService.translate('configure-app.custom-api-server-has-an-invalid-address'));
      }
      try {
        // Validate before writing local storage or updating the live connection.
        // The Settings service validates as a second boundary as well.
        const rpc = secureEndpoint(this.serverAPI, 'rpc');
        const ws = this.serverWS?.trim() ? secureEndpoint(this.serverWS, 'ws') : null;
        newSettings.serverName = this.appSettings.saveLocalNode(
          this.serverNodeName, rpc, ws,
          this.serverAuth && this.serverAuth.trim().length > 1 ? this.serverAuth : null,
          this.selectedLocalNode()?.value
        );
      } catch (_) {
        return this.notifications.sendWarning(this.translocoService.translate('ui-notifications.endpoint-server-secure'));
      }
    }

    const selectedNode = this.appSettings.serverOptions.find(option =>
      option.value === newSettings.serverName);
    // A user-selected public node must not be stuck offline. Keep only
    // private/authenticated, RPC-only, and Offline settings pinned.
    newSettings.serverPinned = newSettings.serverName !== 'random' &&
      !(selectedNode?.allowFailover && !!selectedNode.ws && !selectedNode.auth);
    this.appSettings.setAppSettings(newSettings);
    this.appSettings.loadAppSettings();
    this.pow.syncProviderFromSettings(true);
    this.serverOptions = this.appSettings.serverOptions;
    this.resetNodeStats();

    this.notifications.sendSuccess(this.translocoService.translate('configure-app.server-settings-successfully-updated'));

    this.node.setLoading(); // The next RPC read or probe determines the real node status.

    // Restore notifications and refresh node statistics immediately.
    // Previously, an empty-wallet synthetic accounts_balances probe could
    // stall for 13 seconds before *any* node statistics were displayed, even
    // though block_count/version on the selected RPC were responding.
    this.websocket.forceReconnect();
    this.statsRefreshEnabled = true;
    void this.updateNodeStats();
    try {
      if (this.walletService.wallet?.accounts?.length) {
        await this.walletService.reloadBalances();
      } else if (this.appSettings.settings.serverAPI) {
        // Explicitly saving a server must validate its RPC even if its WebSocket
        // appears connected: WS liveness alone does not prove wallet RPC health.
        // This is a bounded block_count probe, NOT a synthetic account query.
        // Share the pending probe with the WebSocket failure handler to avoid
        // parallel failovers or redundant requests.
        await this.api.checkNodeAvailability(!this.walletService.isConfigured());
      }
    } catch (_) {
      // Updating server settings is an explicit user action. Report one
      // actionable warning on failure, but not a persistent offline toast.
      // No balances exist until a wallet is configured. Use a specific,
      // localized server warning rather than claiming balance refresh failed.
      const key = this.walletService.isConfigured()
        ? 'ui-notifications.refresh-balance-server'
        : 'ui-notifications.server-unavailable';
      this.notifications.sendWarning(this.translocoService.translate(key));
    }
    // Server selection may have changed automatically during the RPC refresh.
    this.selectedServer = this.appSettings.settings.serverName;
    this.serverAPIUpdated = this.appSettings.settings.serverAPI;
    this.serverAPI = this.serverAPIUpdated;
    this.serverWS = this.appSettings.settings.serverWS;
    this.serverAuth = null;
    this.serverNodeName = this.selectedLocalNode()?.name || '';
    if (this.selectedLocalNode()) this.localNodeToDeleteId = this.selectedLocalNode()!.value;
  }

  async deleteLocalNode() {
    // The server dropdown may be set to The best, Offline or another node:
    // deletion always targets the explicit local-node management selection.
    const selected = this.localNodeToDelete();
    if (!selected) return;
    const UIkit = (window as unknown as {UIkit: {modal: {confirm(message: string): Promise<void>}}}).UIkit;
    try {
      await UIkit.modal.confirm(this.translocoService.translate('configure-app.delete-local-node-confirm'));
    } catch (_) { return; }

    const activeBefore = this.appSettings.settings.serverAPI;
    const wsBefore = this.appSettings.settings.serverWS;
    const savedMode = this.appSettings.settings.serverName;
    const selectedWasDeleted = this.selectedServer === selected.value;
    this.appSettings.removeLocalNode(selected.value);
    this.serverOptions = this.appSettings.serverOptions;
    this.localNodeToDeleteId = '';

    if (savedMode === selected.value) {
      // Removing the actual configured endpoint requires a safe fallback.
      this.appSettings.setAppSettings({ serverName: 'twister32-rsnano', serverPinned: false });
      this.appSettings.loadServerSettings();
      this.appSettings.saveAppSettings();
    } else if (savedMode === 'random' && activeBefore === selected.api) {
      // Re-evaluate The best only if the deleted local node is actually
      // active. Removing an unrelated entry must not switch the RPC server.
      this.appSettings.loadServerSettings();
      if (activeBefore !== this.appSettings.settings.serverAPI ||
          wsBefore !== this.appSettings.settings.serverWS) {
        this.appSettings.saveAppSettings();
      }
    }

    if (selectedWasDeleted || savedMode === selected.value) {
      this.selectedServer = this.appSettings.settings.serverName;
      this.serverConfigChange(this.selectedServer);
    }

    if (activeBefore !== this.appSettings.settings.serverAPI ||
        wsBefore !== this.appSettings.settings.serverWS) {
      this.websocket.forceReconnect();
      this.resetNodeStats();
      void this.updateNodeStats();
      if (this.walletService.wallet?.accounts?.length) {
        void this.walletService.reloadBalances().catch(() =>
          this.notifications.sendWarning(this.translocoService.translate('ui-notifications.refresh-balance-failed')));
      }
    }
    // Refresh the visible audit so deleted local nodes no longer appear.
    void this.rpcRanking.refresh();
  }

  searchRepresentatives() {
    this.repStatus = this.defaultRepresentative && !this.util.account.isValidAccount(this.defaultRepresentative) ? 0 : null;
    const search = this.defaultRepSearch.trim().toLowerCase();
    this.showRepresentatives = this.browseDefaultReps;
    const matches = this.showRepresentatives ? this.representativeList
      .filter(rep => !rep.warn)
      .filter(rep => !search || rep.name.toLowerCase().includes(search) || rep.id.toLowerCase().includes(search))
      .slice(0, 12) : [];
    this.representativeResults$.next(matches);
  }

  selectRepresentative(rep: string) {
    this.browseDefaultReps = false;
    this.defaultRepSearch = '';
    this.showRepresentatives = false;
    this.defaultRepresentative = rep;
    this.representativeResults$.next([]);
    void this.validateRepresentative();
  }

  async validateRepresentative() {
    // The inline browser is controlled only by its Browse button/selection.
    // An address-input blur must never close a list opened by the same click.
    if (this.defaultRepresentative) this.defaultRepresentative = this.defaultRepresentative.replace(/ /g, '');
    if (!this.defaultRepresentative) {
      this.representativeListMatch = '';
      return;
    }
    const localName = this.repService.getRepresentative(this.defaultRepresentative)?.name;
    const liveName = this.defaultRepMonitor?.byAccount[this.defaultRepresentative.toLowerCase()]?.name;
    const directoryName = getDirectoryRepresentativeName(this.defaultRepresentative);
    this.representativeListMatch = localName || liveName || directoryName || '';
  }

  // When changing the Server Config option, prefill values
  serverConfigChange(newServer: string) {
    const custom = this.serverOptions.find(c => c.value === newServer);
    if (custom) {
      if (custom.isLocal) this.localNodeToDeleteId = custom.value;
      this.serverAPI = custom.api;
      this.serverNodeName = custom.isLocal ? custom.name : '';
      this.serverAPIUpdated = null;
      this.serverWS = custom.ws;
      // An edited RPC URL must never inherit an already-entered token.
      this.serverAuth = null;
      this.shouldRandom = custom.shouldRandom ? this.translocoService.translate('general.yes') : this.translocoService.translate('general.no');
    }

    // reset server stats until updated
    this.nodeBlockCount = null;
    this.nodeUnchecked = null;
    this.nodeCemented = null;
    this.nodeUncemented = null;
    this.peersStakeReq = null;
    this.peersStakeTotal = null;
    this.nodeVendor = null;
    this.nodeNetwork = null;
    this.statsRefreshEnabled = newServer === 'random' ? false : true;
  }


  // Show Nano.to credentials only when they are relevant to the selected PoW
  // mode, never merely because the unrelated wallet RPC uses Nano.to.
  showNanoToPowApiKeys(): boolean {
    if (this.selectedPoWOption === 'nanoTo') return true;

    if (this.selectedPoWOption === 'best') {
      // "Best available (Nano.to)" must allow managing its key. Also keep
      // encrypted Nano.to keys accessible after the vault is locked: that
      // temporarily makes Twister32 the best usable provider, but the user
      // must still be able to unlock Nano.to without changing PoW mode.
      const preferred = this.pow.getPreferredBestPoWProvider();
      return PoWApiKeyVaultService.providerForUrl(preferred?.endpoint || '') === 'nano-to' ||
        this.powApiKeyVault.getKeySummaries('nano-to').length > 0;
    }

    if (this.selectedPoWOption !== 'server') return false;

    // Prefer the server currently selected in the form (even before Apply);
    // otherwise use the saved endpoint. Match the hostname exactly, not a
    // substring such as rpc.nano.to.example.com.
    const selected = this.appSettings.serverOptions.find(node =>
      node.value === this.selectedServer && !!node.api);
    const endpoint = selected?.api || this.appSettings.settings.serverAPI;
    try {
      return new URL(endpoint || '').hostname.toLowerCase() === 'rpc.nano.to';
    } catch {
      return false;
    }
  }

  getRemotePoWOptionName(mode: 'server' | 'best' | 'custom' = 'server'): string {
    const label = this.translocoService.translate(
      mode === 'best' ? 'configure-app.pow-options.best-option-available'
        : mode === 'custom' ? 'configure-app.pow-options.external-custom-server'
        : 'configure-app.pow-options.external-selected-server'
    );
    // A dropdown option changes its text, not its saved value. Do not turn
    // a temporary PoW fallback into a wallet RPC node or a custom PoW source.
    // An option not currently selected must remain an ordinary mode choice.
    const saved = this.appSettings.settings;
    if (mode !== this.selectedPoWOption || saved.powSource !== mode) return label;

    const primary = this.appSettings.serverOptions.find(node =>
      node.api && node.api === saved.serverAPI);
    const preferred = mode === 'best' ? this.pow.getPreferredBestPoWProvider() : null;
    const primaryWorkUrl = mode === 'best' ? preferred?.endpoint || ''
      : mode === 'custom' ? saved.customWorkServer
      : this.appSettings.getSelectedServerWorkUrl() || saved.serverAPI;
    const active = this.pow.activeProvider$.value;
    // A successful previous paid work request must not remain the "best"
    // after its session key was locked or removed. Never infer PoW from RPC.
    const activeEligible = mode !== 'best' || active.name !== 'Nano.to' ||
      this.powApiKeyVault.hasKey('nano-to');
    const confirmed = activeEligible && active.source === mode &&
      active.status === 'available' && !!active.name &&
      (!!active.endpoint || active.name === 'WebGL');
    const fallback = !!(confirmed &&
      (mode === 'best' ? !!preferred &&
        (active.name !== preferred.name || active.endpoint !== preferred.endpoint)
        : !!primaryWorkUrl &&
          (active.name === 'WebGL' || active.endpoint !== primaryWorkUrl)));
    const name = confirmed ? active.name
      : mode === 'best' ? preferred?.name : mode === 'custom' ? '' : primary?.name;
    if (!name) return label;

    if (fallback) {
      const external = mode === 'server'
        ? this.translocoService.translate('configure-app.pow-options.external-provider')
        : label;
      const suffix = this.translocoService.translate('configure-app.pow-provider-fallback');
      return `${external} (${name} — ${suffix})`;
    }
    return `${label} (${name})`;
  }

  async clearWorkCache() {
    const UIkit = (window as unknown as {UIkit: {modal: {confirm(message: string): Promise<void>}}}).UIkit;
    try {
      await UIkit.modal.confirm('<p style="text-align: center;">' + this.translocoService.translate('configure-app.you-are-about-to-delete-all-locally-cached-proof-of-work') + '<br><br><b>' + this.translocoService.translate('configure-app.are-you-sure') + '</b></p>');
      this.workPool.clearCache();
      this.notifications.sendSuccess(this.translocoService.translate('configure-app.successfully-cleared-the-work-cache'));
      return true;
    } catch (err) { return false; }
  }

  // Wallet-data deletion and full-data deletion both remove optional PoW
  // credentials. Clear in-memory secrets and form inputs as well as storage.
  private clearWalletAssociatedPoWCredentials(): void {
    this.powApiKeyVault.clearVault();
    this.powSelectedKeyId = '';
    this.powApiKeyInput = '';
    this.powApiKeyLabel = '';
    this.powVaultPassphrase = '';
  }

  async clearWalletData() {
    const UIkit = (window as unknown as {UIkit: {modal: {confirm(message: string): Promise<void>}}}).UIkit;
    try {
      await UIkit.modal.confirm('<p class="uk-alert uk-alert-danger"><br><span class="uk-flex"><span uk-icon="icon: warning; ratio: 3;" class="uk-align-center"></span></span><span style="font-size: 18px;">' + this.translocoService.translate('configure-app.you-are-about-to-delete-all-locally-stored-data-about-your') + '</span><br><br><b style="font-size: 18px;">' + this.translocoService.translate('reset-wallet.before-continuing-make-sure-you-have-saved-the-nano-seed') + '</b><br><br><span style="font-size: 18px;"><b>' + this.translocoService.translate('reset-wallet.you-will-not-be-able-to-recover-the-funds-without-a-backup') + '</b></span><br><br><span style="font-size: 16px;">' + this.translocoService.translate('configure-app.pow-api-vault.delete-with-wallet') + '</span></p><br>');
      if (!(await this.receivablePush.disableWalletAlerts())) {
        this.notifications.sendWarning(this.translocoService.translate('configure-app.receivable-push.deleted'));
        return;
      }
      this.clearWalletAssociatedPoWCredentials();
      this.walletService.resetWallet();
      this.walletService.removeWalletData();

      this.notifications.sendSuccess(this.translocoService.translate('configure-app.successfully-deleted-all-wallet-data'));
    } catch (err) {}
  }

  async clearAllData() {
    const UIkit = (window as unknown as {UIkit: {modal: {confirm(message: string): Promise<void>}}}).UIkit;
    try {
      await UIkit.modal.confirm('<p class="uk-alert uk-alert-danger"><br><span class="uk-flex"><span uk-icon="icon: warning; ratio: 3;" class="uk-align-center"></span></span><span style="font-size: 18px;">' + this.translocoService.translate('configure-app.clear-all-data.1') + '</span><br><br><b style="font-size: 18px;">' + this.translocoService.translate('reset-wallet.before-continuing-make-sure-you-have-saved-the-nano-seed') + '</b><br><br><span style="font-size: 18px;"><b>' + this.translocoService.translate('reset-wallet.you-will-not-be-able-to-recover-the-funds-without-a-backup') + '</b></span><br><br><span style="font-size: 16px;">' + this.translocoService.translate('configure-app.pow-api-vault.delete-with-wallet') + '</span></p><br>');
      if (!(await this.receivablePush.disable())) {
        this.notifications.sendWarning(this.translocoService.translate('configure-app.receivable-push.deleted'));
        return;
      }
      this.clearWalletAssociatedPoWCredentials();
      this.walletService.resetWallet();
      this.walletService.removeWalletData();

      this.workPool.deleteCache();
      this.addressBook.clearAddressBook();
      this.appSettings.clearAppSettings();
      this.repService.resetRepresentativeList();
      this.api.deleteCache();

      this.loadFromSettings();

      this.notifications.sendSuccess(this.translocoService.translate('configure-app.clear-all-data.successfully-deleted-locally-stored-data-and-reset-the'));

      // Get a new random API server or Nault will get stuck in offline mode
      this.updateServerSettings();
    } catch (err) {}
  }

  // open qr reader modal
  cameraAvailable(): boolean { return this.qrModalService.cameraAvailable(); }

  openQR(reference: string, type: QRType) {
    if (!this.cameraAvailable()) return;
    const qrResult = this.qrModalService.openQR(reference, type);
    qrResult.then((data) => {
      switch (data.reference) {
        case 'rep1':
          this.defaultRepresentative = data.content;
          this.validateRepresentative();
          break;
      }
    }, () => {}
    );
  }
}
