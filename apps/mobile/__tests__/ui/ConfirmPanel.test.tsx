// The confirmation takes the place of the button that opened it, so a double tap must not answer it.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react-native';

import { ConfirmPanel } from '../../src/ui/ConfirmPanel';

describe('ConfirmPanel: guard against a double tap', () => {
  let now = 0;
  beforeEach(() => {
    now = 5000;
    jest.spyOn(performance, 'now').mockImplementation(() => now);
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  async function open() {
    const onYes = jest.fn();
    const onNo = jest.fn();
    await render(<ConfirmPanel question="Abandon?" yes="Yes" no="No" onYes={onYes} onNo={onNo} testID="confirm" />);
    return { onYes, onNo };
  }

  it('ignores yes just after it opens, then accepts it', async () => {
    const { onYes } = await open();
    now += 999;
    await fireEvent.press(screen.getByTestId('confirm-yes'));
    expect(onYes).not.toHaveBeenCalled();
    now += 1;
    await fireEvent.press(screen.getByTestId('confirm-yes'));
    expect(onYes).toHaveBeenCalledTimes(1);
  });

  it('keeps the safe choice immediate', async () => {
    const { onNo } = await open();
    await fireEvent.press(screen.getByTestId('confirm-no'));
    expect(onNo).toHaveBeenCalledTimes(1);
  });
});
