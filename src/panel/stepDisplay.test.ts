import { describe, expect, it } from 'vitest';
import { assertionLabel, assertionValueText } from './stepDisplay';

const list = (collection: object, expectedValue = '123') =>
  ({ type: 'collection', expectedValue, element: { selector: 'li' }, collection: { selector: 'li', ...collection } }) as never;

describe('assertion sentence in a step row', () => {
  it('reads a list attribute check as a sentence', () => {
    const a = list({ quantifier: 'every', match: 'not_contains', attribute: 'data-user-id' });
    expect(`${assertionLabel(a)} ${assertionValueText(a, 60)}`).toBe('Every item does not contain “data-user-id” with “123”');
  });
  it('reads a list text check as a sentence', () => {
    const a = list({ quantifier: 'some', match: 'equals' }, 'test short version');
    expect(`${assertionLabel(a)} ${assertionValueText(a, 60)}`).toBe('At least one item equals “test short version” text');
  });
  it('keeps the plain quoted value for other checks', () => {
    expect(assertionValueText({ type: 'text_equals', expectedValue: 'Hi', element: { selector: 'h1' } } as never, 60)).toBe('“Hi”');
  });
});
