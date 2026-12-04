// @vitest-environment jsdom
// A double tap or double click on a destructive control must not answer its own confirmation.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { confirmInline, el } from '../../src/view/screens/dom';

const SPOT = { left: 10, right: 110, top: 20, bottom: 60 };

function open() {
  const onYes = vi.fn();
  const trigger = el('button', { type: 'button' }, 'Abandon');
  trigger.getBoundingClientRect = () => SPOT as DOMRect;
  document.body.replaceChildren(trigger);
  confirmInline(trigger, { question: 'Sure?', yes: 'Yes', no: 'No', yesAction: 'y', noAction: 'n', onYes });
  const yes = document.querySelector<HTMLButtonElement>('[data-action="y"]')!;
  /** A click on yes at (x, y) with the given click count (0 is the keyboard). */
  const press = (detail: number, x = 300, y = 300) =>
    yes.dispatchEvent(new MouseEvent('click', { bubbles: true, detail, clientX: x, clientY: y }));
  return { onYes, press };
}

describe('confirmInline: guard against a double activation', () => {
  let now = 0;
  beforeEach(() => {
    now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
  });
  afterEach(() => vi.restoreAllMocks());

  it('ignores a pointer just after the question opens, then accepts it', () => {
    const { onYes, press } = open();
    now += 499;
    press(1);
    expect(onYes).not.toHaveBeenCalled();
    now += 1;
    press(1);
    expect(onYes).toHaveBeenCalledTimes(1);
  });

  it('ignores the later clicks of a multiple click however long the question has been up', () => {
    const { onYes, press } = open();
    now += 5000;
    press(2);
    expect(onYes).not.toHaveBeenCalled();
  });

  it("waits longer on the trigger's former spot", () => {
    const { onYes, press } = open();
    now += 999;
    press(1, 50, 40);
    expect(onYes).not.toHaveBeenCalled();
    now += 1;
    press(1, 50, 40);
    expect(onYes).toHaveBeenCalledTimes(1);
  });

  it('does not delay the keyboard', () => {
    const { onYes, press } = open();
    press(0, 0, 0);
    expect(onYes).toHaveBeenCalledTimes(1);
  });
});
