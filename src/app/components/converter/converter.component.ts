import { Component, OnInit, OnDestroy, ChangeDetectionStrategy } from '@angular/core';
import {UtilService} from '../../services/util.service';
import {AppSettingsService} from '../../services/app-settings.service';
import { tools as nanoTools } from 'nanocurrency-web';
import {PriceService} from '../../services/price.service';
import { BigNumber } from 'bignumber.js';
import {Subscription} from 'rxjs';
import {NotificationService} from '../../services/notification.service';

@Component({
    selector: 'app-converter',
    templateUrl: './converter.component.html',
    styleUrls: ['./converter.component.less'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class ConverterComponent implements OnInit, OnDestroy {
  Mnano = '1';
  raw = '';
  invalidMnano = false;
  invalidRaw = false;
  invalidFiat = false;
  fiatPrice = '0';
  priceSub: Subscription | null = null;

  constructor(
    private util: UtilService,
    public settings: AppSettingsService,
    private price: PriceService,
    public notifications: NotificationService,
  ) { }

  ngOnInit(): void {
    BigNumber.config({ DECIMAL_PLACES: 30 });
    this.Mnano = '1';

    this.priceSub = this.price.lastPrice$.subscribe(event => {
      this.fiatPrice = (new BigNumber(this.Mnano)).times(this.price.price.lastPrice).toString();
    });

    this.unitChange('mnano');
  }

  ngOnDestroy() {
    if (this.priceSub) {
      this.priceSub.unsubscribe();
    }
  }

  unitChange(unit: 'mnano' | 'raw' | 'fiat') {
    switch (unit) {
      case 'mnano':
        if (this.util.account.isValidNanoAmount(this.Mnano)) {
          this.raw = this.util.nano.mnanoToRaw(this.Mnano).toFixed();
          this.fiatPrice = (new BigNumber(this.Mnano)).times(this.price.price.lastPrice).toString(10);
          this.invalidMnano = false;
          this.invalidRaw = false;
          this.invalidFiat = false;
        } else {
          this.raw = '';
          this.fiatPrice = '';
          this.invalidMnano = true;
        }
        break;
      case 'raw':
        if (this.util.account.isValidAmount(this.raw)) {
          this.Mnano = nanoTools.convert(this.raw, 'RAW', 'NANO');
          this.fiatPrice = (new BigNumber(this.Mnano)).times(this.price.price.lastPrice).toString(10);
          this.invalidRaw = false;
          this.invalidMnano = false;
          this.invalidFiat = false;
        } else {
          this.Mnano = '';
          this.fiatPrice = '';
          this.invalidRaw = true;
        }
        break;
      case 'fiat':
        if (this.util.string.isNumeric(this.fiatPrice)) {
          this.Mnano = (new BigNumber(this.fiatPrice)).dividedBy(this.price.price.lastPrice).toString(10);
          this.raw = this.util.nano.mnanoToRaw(this.Mnano).toFixed();
          if (!this.util.account.isValidAmount(this.raw)) {
            this.raw = '';
            this.invalidFiat = true;
            return;
          }
          this.invalidRaw = false;
          this.invalidMnano = false;
          this.invalidFiat = false;
        } else {
          this.Mnano = '';
          this.raw = '';
          this.invalidFiat = true;
        }
        break;
    }
  }

}
