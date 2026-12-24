// M0-7 test: intentional circular dependency. Do not merge.
import { a } from './a';

export const b: number = 2;
export function fromA(): number {
  return a;
}
