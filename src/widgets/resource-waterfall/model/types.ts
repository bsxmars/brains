import type { Delivery, TimingPhase } from './timing';

export interface WaterfallRow {
  key: string;
  name: string;
  full: string;
  start: number;
  end: number;
  phases: TimingPhase[];
  delivery: Delivery;
  protocol: string;
  transferSize: number;
}
