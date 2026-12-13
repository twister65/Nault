import { AfterViewInit, Component, ElementRef, EventEmitter, Input, Output, ViewChild } from '@angular/core';
import { localizedReleaseNotes } from '../../services/release-notes';

@Component({
  selector: 'app-release-notes-dialog',
  standalone: true,
  template: `
    <dialog #dialog aria-labelledby="release-notes-title" aria-describedby="release-notes-summary"
      (cancel)="$event.preventDefault()">
      <h3 id="release-notes-title">{{ notes.title }}</h3>
      <p class="uk-text-meta">Nault {{ version }}</p>
      <p id="release-notes-summary">{{ notes.summary }}</p>
      <div class="uk-text-right">
        <button type="button" class="uk-button uk-button-primary" autofocus
          (click)="acknowledged.emit()">{{ notes.understood }}</button>
      </div>
    </dialog>
  `,
  styles: [`
    dialog {
      box-sizing: border-box;
      width: min(440px, calc(100% - 32px));
      max-height: calc(100% - 32px);
      overflow: auto;
      border: 0;
      border-radius: 12px;
      padding: 22px;
      background: #fff;
      color: #333;
      color-scheme: light;
    }
    :host-context(.dark-mode) dialog { background: #292932; color: #eee; color-scheme: dark; }
    :host-context(.dark-mode) h3 { color: #eee; }
    dialog::backdrop { background: rgba(0, 0, 0, .6); }
  `]
})
export class ReleaseNotesDialogComponent implements AfterViewInit {
  @Input({ required: true }) version = '';
  @Input({ required: true }) language = 'en';
  @Output() acknowledged = new EventEmitter<void>();
  @ViewChild('dialog', { static: true }) dialog!: ElementRef<HTMLDialogElement>;

  get notes() { return localizedReleaseNotes(this.version, this.language); }

  ngAfterViewInit(): void {
    this.dialog.nativeElement.showModal();
  }
}
