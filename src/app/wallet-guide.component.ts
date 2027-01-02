import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';

const choices = {
  start: ['create', 'transfer', 'backup', 'restore', 'security', 'ledger-setup', 'ledger-windows', 'pow-unavailable'],
  create: ['save', 'security'],
  security: ['backup', 'restore'],
  'ledger-setup': ['ledger-windows'],
  transfer: ['backup', 'restore'],
  backup: ['save'],
  save: ['restore'],
  restore: ['file', 'qr', 'words'],
  file: ['security'],
  qr: [],
  words: ['backup', 'security'],
  'ledger-windows': ['ledger-pairing', 'ledger-busy', 'ledger-app-closed'],
  'ledger-pairing': ['ledger-reset-pairings'],
  'ledger-busy': ['ledger-pairing'],
  'ledger-app-closed': ['ledger-pairing'],
  'ledger-reset-pairings': [],
  'pow-unavailable': ['pow-nano-to', 'pow-custom-server', 'pow-still-unavailable'],
  'pow-nano-to': ['pow-custom-server', 'pow-still-unavailable'],
  'pow-still-unavailable': ['pow-nano-to', 'pow-custom-server'],
  'pow-custom-server': ['pow-nano-to', 'pow-still-unavailable'],
} as const;
type Step = keyof typeof choices;

@Component({
  selector: 'app-wallet-guide',
  imports: [TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button type="button" class="uk-button uk-button-default" aria-haspopup="dialog"
      (click)="step.set('start'); panel.showModal()">
      {{ 'wallet-guide.title' | transloco }}
    </button>
    <dialog #panel class="uk-card-default" aria-labelledby="guide-title"
      (document:visibilitychange)="panel.close()" (window:pagehide)="panel.close()"
      (close)="step.set('start')">
      <header class="uk-flex uk-flex-between uk-flex-middle">
        <strong id="guide-title">{{ 'wallet-guide.title' | transloco }}</strong>
        <button type="button" class="uk-button uk-button-text" (click)="panel.close()">
          {{ 'wallet-guide.close' | transloco }}
        </button>
      </header>
      <p class="warning">{{ 'wallet-guide.warning' | transloco }}</p>
      <p #reply tabindex="-1" aria-live="polite">{{ 'wallet-guide.reply.' + step() | transloco }}</p>
      @if (step() === 'words') {
        <p>{{ 'wallet-security.migration-warning' | transloco }}</p>
      }
      @for (next of choices[step()]; track next) {
        <button type="button" class="uk-button uk-button-secondary choice"
          (click)="step.set(next); reply.focus()">
          {{ 'wallet-guide.option.' + next | transloco }}
        </button>
      }
      @if (step() !== 'start') {
        <button type="button" class="uk-button uk-button-text uk-margin-top"
          (click)="step.set('start'); reply.focus()">
          {{ 'wallet-guide.restart' | transloco }}
        </button>
      }
    </dialog>
  `,
  styles: [`
    dialog { width: min(26rem, 92vw); max-height: 85dvh; box-sizing: border-box;
      padding: 1.25rem; border: 0; border-radius: 1rem; text-align: left; }
    dialog::backdrop { background: rgb(0 0 0 / 55%); }
    .warning { border-inline-start: 3px solid #e39b34; padding-inline-start: .75rem; }
    .choice { display: block; width: 100%; margin-top: .6rem; padding: .8rem;
      white-space: normal; line-height: 1.4; text-transform: none; }
  `],
})
export class WalletGuideComponent {
  readonly choices = choices;
  readonly step = signal<Step>('start');
}
