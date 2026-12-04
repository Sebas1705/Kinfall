// A player reads a destructive question before answering it: ConfirmPanel ignores yes just after it
// opens. This runs a press as if that time had passed.
//
// The React Native Jest preset makes `performance.now` a `jest.fn(Date.now)`, and `jest.spyOn` on a
// mock returns that same mock: restoring the spy would strip its implementation and leave
// `performance.now()` returning undefined for the rest of the test file. So the clock is swapped by hand.
import { ARM_MS } from '../src/ui/ConfirmPanel';

export async function answerLater(press: () => unknown): Promise<void> {
  const real = Object.getOwnPropertyDescriptor(performance, 'now');
  const later = performance.now() + ARM_MS;
  Object.defineProperty(performance, 'now', { configurable: true, writable: true, value: () => later });
  try {
    await press();
  } finally {
    if (real) Object.defineProperty(performance, 'now', real);
    else delete (performance as { now?: unknown }).now;
  }
}
