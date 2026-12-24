// M0-7 test: intentional circular dependency. Do not merge.
import { b } from './b';

export const a: number = 1;
export function fromB(): number {
  return b;
}
