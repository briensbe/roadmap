import { Component, input, output, ChangeDetectionStrategy } from '@angular/core';
import { LucideAngularModule, Pin, Check, RotateCcw, X } from 'lucide-angular';

@Component({
  selector: 'app-default-filter-control',
  standalone: true,
  imports: [LucideAngularModule],
  templateUrl: './default-filter-control.component.html',
  styleUrl: './default-filter-control.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DefaultFilterControlComponent {
  readonly hasActiveFilters = input<boolean>(false);
  readonly hasSavedDefault = input<boolean>(false);
  readonly isMatchingDefault = input<boolean>(false);
  readonly showNudge = input<boolean>(false);
  readonly compact = input<boolean>(false);

  readonly saveDefault = output<void>();
  readonly restoreDefault = output<void>();
  readonly clearDefault = output<void>();
  readonly dismissNudge = output<void>();

  readonly Pin = Pin;
  readonly Check = Check;
  readonly RotateCcw = RotateCcw;
  readonly X = X;
}
