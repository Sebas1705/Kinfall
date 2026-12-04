// A player reads a destructive question before answering it: ConfirmPanel ignores yes just after it
// opens. This runs a press as if that time had passed.
import { jest } from '@jest/globals';

import { ARM_MS } from '../src/ui/ConfirmPanel';

export async function answerLater(press: () => unknown): Promise<void> {
  const later = performance.now() + ARM_MS;
  const clock = jest.spyOn(performance, 'now').mockReturnValue(later);
  try {
    await press();
  } finally {
    clock.mockRestore();
  }
}
