import React from 'react';
import {cleanup, fireEvent, render, screen} from '@testing-library/react';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {GuideSpotlight} from '../features/purchaseGuide/GuideSpotlight';

let target: HTMLElement;
let outside: HTMLButtonElement;
const targetClick = vi.fn();
const outsideClick = vi.fn();
const dismiss = vi.fn();
const next = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  target = document.createElement('button');
  target.textContent = 'Thao tác thật';
  target.onclick = targetClick;
  target.getBoundingClientRect = () => new DOMRect(30, 150, 200, 48);
  target.scrollIntoView = vi.fn();
  outside = document.createElement('button');
  outside.textContent = 'Thao tác khác';
  outside.onclick = outsideClick;
  document.body.append(target, outside);
});
afterEach(() => {cleanup();target.remove();outside.remove();});

const mount = (mode: 'choice' | 'action') => render(<GuideSpotlight target={target}
  step={{title: 'Thao tác trong module', body: 'Nhấn đúng nút trong vùng sáng.', anchor: 'activation.username', mode}}
  index={1} total={6} canNext onNext={next} onPrevious={vi.fn()} onDismiss={dismiss} />);

it('leaves package selection unrestricted without dimming or a forced Next button', () => {
  // Production choice anchors are div containers; action anchors remain buttons.
  const choiceHost = document.createElement('div');
  target.replaceWith(choiceHost);
  target = choiceHost;
  mount('choice');
  expect(screen.queryByTestId('purchase-guide-spotlight')).not.toBeInTheDocument();
  expect(screen.queryByTestId('purchase-guide-mask')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', {name: /^Tiếp$/})).not.toBeInTheDocument();
  fireEvent.click(outside);
  expect(outsideClick).toHaveBeenCalledOnce();
});

it('requires the real highlighted action and blocks unrelated clicks', () => {
  mount('action');
  expect(screen.getByTestId('purchase-guide-mask')).toBeInTheDocument();
  expect(screen.getByTestId('purchase-guide-spotlight')).toHaveAttribute('data-guide-target', 'activation.username');
  fireEvent.click(outside);
  expect(outsideClick).not.toHaveBeenCalled();
  fireEvent.click(target);
  expect(targetClick).toHaveBeenCalledOnce();
  expect(next).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', {name: /^Tiếp$/})).not.toBeInTheDocument();
});

it('keeps focus in the active action and always lets the customer leave guidance', () => {
  mount('action');
  outside.focus();
  expect(outside).not.toHaveFocus();
  fireEvent.keyDown(document, {key: 'Escape'});
  expect(dismiss).toHaveBeenCalledOnce();
});
