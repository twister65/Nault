import { Component, Input, OnInit, OnChanges, ChangeDetectionStrategy } from '@angular/core';
import { AppSettingsService } from '../../../services/app-settings.service';

@Component({
    selector: 'app-nano-transaction-mobile',
    templateUrl: './nano-transaction-mobile.component.html',
    styleUrls: ['./nano-transaction-mobile.component.less'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class NanoTransactionMobileComponent implements OnInit, OnChanges {

  @Input() transaction: any;
  @Input() isInteractable = true;
  @Input() isHidden = false;
  @Input() settingIdenticonsStyle = '';

  isNaN = isNaN;
  isReceivableTransaction = false;
  isRepresentativeChange = false;
  isSendTransaction = false;
  isReceiveTransaction = false;

  constructor(public settings: AppSettingsService) { }

  ngOnInit(): void {
    this.updateType();
  }

  ngOnChanges() {
    this.updateType();
  }

  updateType() {
    if (this.transaction.isReceivable === true) {
      this.isReceivableTransaction = true;
      this.isRepresentativeChange = false;
      this.isSendTransaction = false;
      this.isReceiveTransaction = false;
      return;
    }

    if ( isNaN(this.transaction.amount) ) {
      this.isReceivableTransaction = false;
      this.isRepresentativeChange = true;
      this.isSendTransaction = false;
      this.isReceiveTransaction = false;
    } else if (
          (this.transaction.type === 'send')
        || (this.transaction.subtype === 'send')
      ) {
        this.isReceivableTransaction = false;
        this.isRepresentativeChange = false;
        this.isSendTransaction = true;
        this.isReceiveTransaction = false;
    } else if (
          (this.transaction.type === 'receive')
        || (this.transaction.subtype === 'receive')
        || (this.transaction.type === 'open')
      ) {
        this.isReceivableTransaction = false;
        this.isRepresentativeChange = false;
        this.isSendTransaction = false;
        this.isReceiveTransaction = true;
    }
  }

}
