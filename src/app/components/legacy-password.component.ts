import { Component, Input } from '@angular/core';
import { isStrongWalletPassword } from '../services/wallet-encryption';

export class LegacyPassword {
  password = '';
  confirm = '';
  verified = false;

  valid(current: string): boolean {
    return this.verified && isStrongWalletPassword(this.password) &&
      this.password !== current && this.password === this.confirm;
  }
}

@Component({
  selector: 'app-legacy-password',
  standalone: false,
  template: `
    <p class="uk-alert-warning uk-padding-small" role="alert">{{ 'ui-manage-wallet.migration-required' | transloco }}</p>
    <label>{{ 'ui-wallet-setup.password-placeholder' | transloco }}
      <input class="uk-input" type="password" autocomplete="new-password" [(ngModel)]="form.password">
    </label>
    <label>{{ 'ui-wallet-setup.confirm-password-placeholder' | transloco }}
      <input class="uk-input" type="password" autocomplete="new-password" [(ngModel)]="form.confirm">
    </label>
    @if (form.confirm && form.password !== form.confirm) {
      <p class="uk-text-danger">{{ 'ui-notifications.passwords-mismatch' | transloco }}</p>
    }
    <label><input class="uk-checkbox" type="checkbox" [(ngModel)]="form.verified">
      {{ 'ui-manage-wallet.legacy-migration-confirm' | transloco }}
    </label>
  `
})
export class LegacyPasswordComponent {
  @Input() form!: LegacyPassword;
}
