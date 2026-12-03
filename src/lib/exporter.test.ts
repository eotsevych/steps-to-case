import { describe, expect, it } from 'vitest';
import type { Action, RecordingState, StepPage } from '../types';
import { buildExportRecording, buildSingleStepExport, exportToJson } from './exporter';
import { generateTestCase } from './testCaseGenerator';
import { normalizeImportedRecording } from './recordingImport';
import { buildVault } from './vault';

function action(id: string, domain: string, overrides: Partial<Action> = {}): Action {
  return {
    id,
    type: 'click',
    timestamp: 0,
    element: { tagName: 'button', textContent: id, accessibleName: id, innerText: id, attributes: {} },
    page: { url: '/', title: '', domain, pathname: '/' },
    selectors: { primary: { type: 'css', value: `#${id}`, score: 1 }, alternatives: [] },
    ...overrides,
  };
}

function page(id: string, url: string, actions: Action[], order: number): StepPage {
  return { id, name: id, type: 'auto', pageContext: { url, title: '' }, actions, order };
}

function state(pages: StepPage[], manualSteps: RecordingState['manualSteps'] = []): RecordingState {
  return {
    phase: 'review',
    testMetadata: { name: 'T' },
    actions: [],
    pages,
    manualSteps,
    preconditions: [],
    isElementPickerActive: false,
  };
}

describe('buildExportRecording', () => {
  it('never exports a password, in the value or in the step name', () => {
    const fill = action('pw', 'app.test', {
      type: 'fill',
      element: { tagName: 'input', textContent: '', accessibleName: 'Password', innerText: '', attributes: { type: 'password' } },
      actionData: { value: 'hunter2' },
    });
    const recording = buildExportRecording(state([page('p', '/', [fill], 0)]));

    expect(exportToJson(recording)).not.toContain('hunter2');
    expect(generateTestCase(recording)).not.toContain('hunter2');
  });

  it('keeps same-path pages on different domains apart, but merges revisits of one page', () => {
    const recording = buildExportRecording(state([
      page('login', '/', [action('a', 'accounts.test')], 0),
      page('app', '/', [action('b', 'app.test')], 1),
      page('login-again', '/', [action('c', 'accounts.test')], 2),
    ]));

    expect(recording.pages.map(p => p.steps.length)).toEqual([2, 1]);
  });

  it('keeps hand-made pages without a URL apart, each under its own name', () => {
    const manual = (id: string, name: string): StepPage => ({
      id, name, type: 'manual', actions: [action(`a-${id}`, 'app.test')], order: id === 'm1' ? 0 : 1,
    });
    const recording = buildExportRecording(state([manual('m1', 'Cart'), manual('m2', 'Checkout')]));

    expect(recording.pages.map(p => [p.pageName, p.steps.length])).toEqual([['Cart', 1], ['Checkout', 1]]);
  });

  it('maps an action the same way at top level and inside a composite step', () => {
    const withResult = (id: string) => action(id, 'app.test', {
      expectedResults: [{ description: 'saved', assertion: { type: 'visible' } }],
    });
    const topLevel = buildExportRecording(state([page('p', '/', [withResult('a')], 0)]));
    const grouped = buildExportRecording(state(
      [page('p', '/', [withResult('a'), withResult('b')], 0)],
      [{ id: 'ms', name: 'Group', actionIds: ['a', 'b'], pageId: 'p', order: 0 }],
    ));

    expect(topLevel.pages[0].steps.map(s => s.stepType)).toEqual(['RECORDED', 'ASSERTION_WITH_ELEMENT']);
    const group = grouped.pages[0].steps[0];
    expect(group.stepType).toBe('SUBGROUP');
    expect('steps' in group && group.steps.map(s => s.stepType)).toEqual([
      'RECORDED', 'ASSERTION_WITH_ELEMENT', 'RECORDED', 'ASSERTION_WITH_ELEMENT',
    ]);
  });
});

describe('export → load JSON → export', () => {
  type Shape = [string, string, Shape[]?];
  const shape = (steps: Array<{ stepType: string; actionName: string; steps?: unknown[] }>): Shape[] =>
    steps.map(step => step.steps
      ? [step.stepType, step.actionName, shape(step.steps as typeof steps)]
      : [step.stepType, step.actionName]);

  it('keeps composite steps, the assertions inside them, labels and manual steps', () => {
    const assertion = action('c', 'app.test', {
      type: 'assert',
      expectedResults: [{ description: 'Welcome shown', assertion: { type: 'visible' } }],
    });
    const combined = action('d', 'app.test', {
      type: 'step',
      element: { tagName: '', textContent: '', accessibleName: '', innerText: '', attributes: {} },
      selectors: { primary: { type: 'css', value: '', score: 100 }, alternatives: [] },
      customText: 'Fill the form',
      subActions: [action('s1', 'app.test'), action('s2', 'app.test')],
      manualSubSteps: [{ id: 'l', name: 'Personal data', subActionIds: ['s1', 's2'], parentActionId: 'd', order: 0 }],
    });
    const manual = action('e', 'app.test', {
      type: 'step',
      element: { tagName: '', textContent: '', accessibleName: '', innerText: '', attributes: {} },
      selectors: { primary: { type: 'css', value: '', score: 100 }, alternatives: [] },
      customText: 'Click on Save when it turns green',
    });
    const original = buildExportRecording({
      ...state(
        [page('p', '/', [action('a', 'app.test'), action('b', 'app.test'), assertion, combined, manual], 0)],
        [{ id: 'ms', name: 'Sign in', actionIds: ['b', 'c'], pageId: 'p', order: 0 }],
      ),
      baseUrl: 'https://app.test',
    });

    const imported = normalizeImportedRecording(JSON.parse(exportToJson(original)));
    const again = buildExportRecording({ ...state(imported.pages, imported.manualSteps), baseUrl: imported.baseUrl });

    expect(shape(again.pages[0].steps)).toEqual(shape(original.pages[0].steps));
    expect(shape(original.pages[0].steps).map(s => s[0])).toEqual(['RECORDED', 'SUBGROUP', 'COMBINED', 'MANUAL']);
    expect(again.baseUrl).toBe('https://app.test');
  });
});

describe('action type', () => {
  it('survives a rename: a double-click called "Open the order" imports as a double-click', () => {
    const renamed = action('d', 'app.test', { type: 'dblclick', customText: 'Open the order' });
    const recording = buildExportRecording(state([page('p', '/', [renamed], 0)]));
    expect(recording.pages[0].steps[0]).toMatchObject({ actionType: 'dblclick', actionName: 'Open the order' });

    const imported = normalizeImportedRecording(JSON.parse(exportToJson(recording)));
    expect(imported.pages[0].actions[0].type).toBe('dblclick');
  });

  it('still guesses the type from the name in files without actionType', () => {
    const imported = normalizeImportedRecording({ pages: [{ steps: [{ stepType: 'RECORDED', actionKind: 'action', actionName: 'Double-click on "Row"' }] }] });
    expect(imported.pages[0].actions[0].type).toBe('dblclick');
  });
});

describe('saved values (vault)', () => {
  const input = (id: string, name: string, value: string, attributes: Record<string, string> = {}) => action(id, 'app.test', {
    type: 'fill',
    element: { tagName: 'input', textContent: '', accessibleName: name, innerText: '', attributes },
    actionData: { value },
  });
  const capture = action('cap', 'app.test', { type: 'capture', actionData: { value: 'Booking #4821', captureName: 'Booking ID' } });
  const assertFrom = (id: string, from: string, expectedValue: string) => action(id, 'app.test', {
    type: 'assert',
    expectedResults: [{ description: id, assertion: { type: 'text_contains', expectedValue, expectedValueFrom: from } }],
  });

  it('offers earlier values under unique names, never a password', () => {
    const steps = [input('a', 'Title', 'demo'), input('pw', 'Password', 'x', { type: 'password' }), input('b', 'Title', 'other'), capture];
    expect(buildVault(steps).map(e => [e.name, e.value])).toEqual([
      ['Title', 'demo'], ['Title 2', 'other'], ['Booking ID', 'Booking #4821'],
    ]);
    expect(buildVault(steps, 'b').map(e => e.name)).toEqual(['Title']);
  });

  it('names captures and used values, links assertions to them, and survives a JSON round trip', () => {
    const title = input('a', 'Title', 'demo');
    const unused = input('u', 'Note', 'n');
    const original = buildExportRecording(state([page('p', '/', [
      title, unused, capture, assertFrom('t1', 'a', 'demo'), assertFrom('t2', 'cap', 'Booking #4821'),
    ], 0)]));
    const steps = original.pages[0].steps as unknown as Array<Record<string, unknown>>;

    expect(steps.map(s => [s.stepType, s.saveAs, s.valueFrom, s.actionValue])).toEqual([
      ['RECORDED', 'Title', undefined, 'demo'],
      ['RECORDED', undefined, undefined, 'n'],
      ['CAPTURE', 'Booking ID', undefined, 'Booking #4821'],
      ['ASSERTION_WITH_ELEMENT', undefined, 'Title', 'demo'],
      ['ASSERTION_WITH_ELEMENT', undefined, 'Booking ID', 'Booking #4821'],
    ]);

    const imported = normalizeImportedRecording(JSON.parse(exportToJson(original)));
    expect(buildExportRecording(state(imported.pages))).toEqual(original);
  });

  it('follows the source step when its value is edited later', () => {
    const recording = buildExportRecording(state([page('p', '/', [input('a', 'Title', 'renamed'), assertFrom('t', 'a', 'demo')], 0)]));
    expect((recording.pages[0].steps[1] as { actionValue: string }).actionValue).toBe('renamed');
  });
});

describe('container identity', () => {
  const identity = [{ source: 'h3', value: 'Item 1' }, { source: '@data-size', value: 'L' }];
  const buy = (id: string, containerContext: Action['containerContext']) => action(id, 'app.test', {
    element: { tagName: 'button', textContent: 'Buy', accessibleName: 'Buy', innerText: 'Buy', attributes: {} },
    containerContext,
  });

  it('exports what the tester chose, names the step with it, and survives a JSON round trip', () => {
    const card = { containerTag: 'article', containerLabel: 'Product card', containerHtml: '<article/>', identity, identityUnique: true };
    const original = buildExportRecording(state([page('p', '/', [buy('a', card)], 0)]));

    expect(original.pages[0].steps[0]).toMatchObject({
      actionName: 'Click on "Buy" in "Product card (Item 1, L)"',
      containerLabel: 'Product card',
      containerIdentity: identity,
      containerIdentityUnique: true,
    });

    const imported = normalizeImportedRecording(JSON.parse(exportToJson(original)));
    expect(imported.pages[0].actions[0].containerContext).toEqual(card);
    expect(buildExportRecording(state(imported.pages))).toEqual(original);
  });

  it('adds nothing to a container without an identity, as in older recordings', () => {
    const dialog = { containerTag: 'dialog', containerLabel: 'Confirm' };
    const recording = buildExportRecording(state([page('p', '/', [buy('a', dialog)], 0)]));
    const step = recording.pages[0].steps[0];

    expect(step).toMatchObject({ actionName: 'Click on "Buy" in "Confirm"', containerLabel: 'Confirm' });
    expect(step).not.toHaveProperty('containerIdentity');
    expect(normalizeImportedRecording(JSON.parse(exportToJson(recording))).pages[0].actions[0].containerContext).toEqual(dialog);
  });
});

describe('shadow DOM', () => {
  const inShadow = (id: string, overrides: Partial<Action> = {}) => action(id, 'app.test', {
    selectors: { primary: { type: 'css', value: 'p.sum', score: 1 }, alternatives: [], shadowHost: 'app-shell >>> price-calculator' },
    ...overrides,
  });
  const card = { containerTag: 'div', containerLabel: 'Card', containerHtml: '<div/>', shadowHost: 'app-shell' };
  const assert = (id: string, assertion: NonNullable<NonNullable<Action['expectedResults']>[0]['assertion']>) =>
    inShadow(id, { type: 'assert', expectedResults: [{ description: id, assertion }] });
  const listOf = (selector: string) => ({ type: 'collection' as const, collection: { selector, quantifier: 'every' as const, match: 'contains' as const }, expectedValue: '$' });

  it('exports the hosts of an element, a container and a list, and survives a JSON round trip', () => {
    const original = buildExportRecording(state([page('p', '/', [
      inShadow('click', { containerContext: card }),
      assert('visible', { type: 'visible' }),
      assert('list', listOf('product-card >>> span.price')),
      action('plain', 'app.test'),
    ], 0)]));
    const [click, visible, list, plain] = original.pages[0].steps;

    expect(click).toMatchObject({ shadowHosts: ['app-shell', 'price-calculator'], containerShadowHosts: ['app-shell'] });
    expect(visible).toMatchObject({ stepType: 'ASSERTION_WITH_ELEMENT', shadowHosts: ['app-shell', 'price-calculator'] });
    // The hosts of the list, not of the example item, and plain CSS inside the last one
    expect(list).toMatchObject({ shadowHosts: ['product-card'], collection: { selector: 'span.price' } });
    expect(plain).not.toHaveProperty('shadowHosts');
    expect(exportToJson(original)).not.toContain('>>>');

    const imported = normalizeImportedRecording(JSON.parse(exportToJson(original)));
    const actions = imported.pages[0].actions;
    expect(actions[0].selectors.shadowHost).toBe('app-shell >>> price-calculator');
    expect(actions[0].containerContext).toEqual(card);
    expect(actions[2].expectedResults![0].assertion!.collection!.selector).toBe('product-card >>> span.price');
    expect(buildExportRecording(state(imported.pages))).toEqual(original);
  });

  it('a list selector edited to the page itself has no hosts', () => {
    const [step] = buildExportRecording(state([page('p', '/', [assert('l', listOf('ul li'))], 0)])).pages[0].steps;
    expect(step).not.toHaveProperty('shadowHosts');
  });

  it('exports the hosts in the single-page shape too', () => {
    const [step] = buildSingleStepExport(state([page('p', '/', [inShadow('a', { containerContext: card })], 0)]));
    expect(step).toMatchObject({ shadowHosts: ['app-shell', 'price-calculator'], containerShadowHosts: ['app-shell'] });
  });
});

describe('step names', () => {
  // The description scan ran (descriptionHierarchy set) and found no text around the element
  const iconButton = (attributes: Record<string, string>, accessibleName: string) => action('i', 'app.test', {
    element: { tagName: 'button', textContent: '', accessibleName, innerText: '', attributes },
    selectors: { primary: { type: 'id', value: '#_R_2pt4b36_', score: 1 }, alternatives: [], contextText: '', descriptionHierarchy: '0' },
  });
  const name = (a: Action) => buildExportRecording(state([page('p', '/', [a], 0)])).pages[0].steps[0].actionName;

  it("uses the element's own accessible name instead of its selector", () => {
    expect(name(iconButton({ 'aria-labelledby': 'tip-1' }, 'Open Copilot menu'))).toBe('Click on "Open Copilot menu"');
  });

  it('does not take ancestor text for the name', () => {
    expect(name(iconButton({}, 'Text of the parent card'))).toBe('Click on "#_R_2pt4b36_"');
  });
});

describe('where a step ran', () => {
  const inFrame = action('f', 'app.test', {
    page: { url: '/tryit', title: '', domain: 'app.test', pathname: '/tryit', query: '?filename=demo&code=s3cret', frameUrl: 'https://app.test/tryit', frameId: 'iframeResult', frameName: 'result' },
    tab: 2,
  });
  const recording = () => buildExportRecording({
    ...state([page('p', '/tryit', [inFrame], 0)]),
    testMetadata: { name: 'T', startUrl: '/tryit?filename=demo&access_token=abc' },
  });

  it('exports the page domain, query (secrets masked), iframe and tab', () => {
    const r = recording();
    expect(r.startUrl).toBe('/tryit?filename=demo&access_token=••••••••');
    expect(r.pages[0].pageDomain).toBe('app.test');
    expect(r.pages[0].steps[0]).toMatchObject({
      pageQuery: '?filename=demo&code=••••••••', frameId: 'iframeResult', frameName: 'result', tab: 2,
    });
    expect(exportToJson(r)).not.toMatch(/s3cret|abc/);
  });

  it('keeps them through export → load → export', () => {
    const imported = normalizeImportedRecording(JSON.parse(exportToJson(recording())));
    const again = buildExportRecording(state(imported.pages, imported.manualSteps));
    expect(again.pages[0].pageDomain).toBe('app.test');
    expect(again.pages[0].steps[0]).toMatchObject({ frameId: 'iframeResult', frameName: 'result', tab: 2, pageQuery: '?filename=demo&code=••••••••' });
  });
});

describe('list and custom assertions', () => {
  // The capture was renamed after the rule named it: the export follows the step, not the old name
  const capture = action('cap', 'app.test', { type: 'capture', actionData: { value: 'Doc 1795200196740', captureName: 'Deleted title' } });
  const titles = { selector: '#results > div.result > a:nth-of-type(1)', matchedCount: 27, itemTexts: ['Process for Block Document', 'Other'] };
  const assert = (id: string, assertion: NonNullable<Action['expectedResults']>[number]['assertion']) => action(id, 'app.test', {
    type: 'assert',
    element: { tagName: 'a', textContent: 'Process for Block Document', accessibleName: '', innerText: 'Process for Block Document', attributes: { href: '/hb/335061' } },
    expectedResults: [{ description: id, assertion }],
  });
  const recording = () => buildExportRecording(state([page('p', '/', [
    capture,
    assert('none', {
      type: 'collection', expectedValue: 'Doc 1795200196740', expectedValueFrom: 'cap',
      collection: { ...titles, quantifier: 'every', match: 'not_contains' },
    }),
    assert('sorted', {
      type: 'collection', customRule: 'Sorted A to Z, and none is {Old name}', ruleValues: [{ name: 'Old name', from: 'cap' }],
      collection: { ...titles, quantifier: 'some', match: 'equals', allowEmpty: true }, // a custom rule drops the built-in one
    }),
    assert('date', { type: 'custom', customRule: 'Shows a date as DD.MM.YYYY' }),
    assert('field', { type: 'value_equals', expectedValue: 'demo' }),
  ], 0)]));

  it('exports a built-in list rule as ASSERTION_WITH_COLLECTION, with its saved value', () => {
    const [, none] = recording().pages[0].steps as unknown as Array<Record<string, unknown>>;
    expect(none).toMatchObject({
      stepType: 'ASSERTION_WITH_COLLECTION', assertElementType: 'collection', actionValue: 'Doc 1795200196740', valueFrom: 'Deleted title',
      assertElementTag: 'a',
      collection: { selector: titles.selector, rule: 'every', match: 'not_contains', allowEmpty: false },
    });
  });

  it('exports a custom rule with the current names of the values it uses, on a list or an element', () => {
    const [cap, , sorted, date, field] = recording().pages[0].steps as unknown as Array<Record<string, unknown>>;
    expect(cap.saveAs).toBe('Deleted title');
    expect(sorted).toMatchObject({
      stepType: 'ASSERTION_WITH_COLLECTION',
      customRule: 'Sorted A to Z, and none is {Deleted title}',
      ruleValues: [{ name: 'Deleted title', value: 'Doc 1795200196740' }],
      collection: { rule: 'custom', allowEmpty: true },
    });
    expect((sorted.collection as Record<string, unknown>).match).toBeUndefined();
    expect(date).toMatchObject({ stepType: 'ASSERTION_WITH_ELEMENT', assertElementType: 'custom', customRule: 'Shows a date as DD.MM.YYYY' });
    expect(field).toMatchObject({ assertElementType: 'value_equals', actionValue: 'demo' });
  });

  it('renumbers each original rule token once when a capture with the same name is inserted', () => {
    const price = (id: string, value: string) => action(id, 'app.test', {
      type: 'capture', actionData: { value, captureName: 'Price' },
    });
    const rule = assert('compare', {
      type: 'custom',
      customRule: '{Price} is less than {Price 2} (compare {Price} again)',
      ruleValues: [{ name: 'Price', from: 'first' }, { name: 'Price 2', from: 'second' }],
    });
    const steps = buildExportRecording(state([page('p', '/', [
      price('inserted', '5'), price('first', '10'), price('second', '20'), rule,
    ], 0)])).pages[0].steps;

    expect(steps[steps.length - 1]).toMatchObject({
      customRule: '{Price 2} is less than {Price 3} (compare {Price 2} again)',
      ruleValues: [{ name: 'Price 2', value: '10' }, { name: 'Price 3', value: '20' }],
    });
  });

  it('survives a JSON round trip, and lists the assertions in the test case text', () => {
    const original = recording();
    const imported = normalizeImportedRecording(JSON.parse(exportToJson(original)));
    expect(buildExportRecording(state(imported.pages))).toEqual(original);
    expect(generateTestCase(original)).toContain('none');
  });
});

describe('page checks, and checks without a target', () => {
  const capture = action('cap', 'app.test', { type: 'capture', actionData: { value: '4821', captureName: 'Booking ID' } });
  const check = (id: string, result: NonNullable<Action['expectedResults']>[number], element?: Action['element']) => action(id, 'app.test', {
    type: 'assert',
    element: element ?? { tagName: '', textContent: '', accessibleName: '', innerText: '', attributes: {} },
    selectors: { primary: { type: 'css', value: element ? '#old' : '', score: 1 }, alternatives: [] },
    expectedResults: [result],
  });
  const recording = () => buildExportRecording(state([page('p', '/', [
    capture,
    check('url', { description: 'Booking page opens', assertion: { type: 'page', page: { property: 'url', match: 'contains' }, expectedValue: '4821', expectedValueFrom: 'cap' } }),
    check('title', { description: 'Title says Orders', assertion: { type: 'page', page: { property: 'title', match: 'equals' }, expectedValue: 'Orders | Shop' } }),
    // From an older recording: words only, while the step still holds an element
    check('manual', { description: 'The PDF looks right' }, { tagName: 'h1', textContent: 'Old', accessibleName: 'Old', innerText: 'Old', attributes: {} }),
  ], 0)]));

  it('exports URL and title checks as ASSERTION_ON_PAGE, with the saved value', () => {
    const [, url, title] = recording().pages[0].steps as unknown as Array<Record<string, unknown>>;
    expect(url).toEqual({
      stepOrder: 2, stepType: 'ASSERTION_ON_PAGE', actionKind: 'assertion', actionName: 'Assert: Booking page opens',
      actionValue: '4821', valueFrom: 'Booking ID', expectedResultsDescription: 'Booking page opens',
      pageCheck: { property: 'url', match: 'contains' },
    });
    expect(title).toMatchObject({ stepType: 'ASSERTION_ON_PAGE', actionValue: 'Orders | Shop', pageCheck: { property: 'title', match: 'equals' } });
  });

  it('exports a words-only check from an older recording without an element, even when the step still has one', () => {
    const manual = recording().pages[0].steps[3] as unknown as Record<string, unknown>;
    expect(manual).toEqual({ stepOrder: 4, stepType: 'ASSERTION_WITHOUT_ELEMENT', actionKind: 'assertion', actionName: 'Assert: The PDF looks right' });
  });

  it('survives a JSON round trip, and the page checks are expected results in the test case text', () => {
    const original = recording();
    const imported = normalizeImportedRecording(JSON.parse(exportToJson(original)));
    expect(buildExportRecording(state(imported.pages)).pages[0].steps.slice(0, 3)).toEqual(original.pages[0].steps.slice(0, 3));
    expect(generateTestCase(original)).toContain('Booking page opens');
  });
});

describe('every assertion type in the JSON', () => {
  type Result = NonNullable<Action['expectedResults']>[number];
  const item = { tagName: 'a', textContent: 'Item 1', accessibleName: 'Item 1', innerText: 'Item 1', attributes: { href: '/i/1' } };
  const none = { tagName: '', textContent: '', accessibleName: '', innerText: '', attributes: {} };
  const list = { selector: 'a.item', matchedCount: 3, itemTexts: ['Item 1', 'Item 2', 'Item 3'] };
  const searchBox = { containerTag: 'section', containerLabel: 'Search results', selector: '#results' };
  const cases: Array<[string, Result, Record<string, unknown>, Partial<Action>?]> = [
    ...(['visible', 'hidden', 'enabled', 'disabled', 'checked', 'unchecked'] as const).map(type =>
      [type, { description: type, assertion: { type } }, { stepType: 'ASSERTION_WITH_ELEMENT', assertElementType: type, actionValue: '' }] as [string, Result, Record<string, unknown>]),
    ...(['text_equals', 'text_contains', 'value_equals', 'value_contains'] as const).map(type =>
      [type, { description: type, assertion: { type, expectedValue: 'v' } }, { stepType: 'ASSERTION_WITH_ELEMENT', assertElementType: type, actionValue: 'v' }] as [string, Result, Record<string, unknown>]),
    ['element custom', { description: 'date', assertion: { type: 'custom', customRule: 'Shows a date as DD.MM.YYYY' } },
      { stepType: 'ASSERTION_WITH_ELEMENT', assertElementType: 'custom', customRule: 'Shows a date as DD.MM.YYYY' }],
    ...(['some', 'every'] as const).flatMap(quantifier => (['equals', 'contains', 'not_equals', 'not_contains'] as const).map(match =>
      [`list ${quantifier} ${match}`, { description: 'list', assertion: { type: 'collection', expectedValue: 'v', collection: { ...list, quantifier, match } } },
        { stepType: 'ASSERTION_WITH_COLLECTION', assertElementType: 'collection', actionValue: 'v', collection: { selector: list.selector, rule: quantifier, match, allowEmpty: false } }] as [string, Result, Record<string, unknown>])),
    ['list attribute, empty allowed', { description: 'links', assertion: { type: 'collection', expectedValue: '/i/', collection: { ...list, quantifier: 'every', match: 'contains', attribute: 'href', allowEmpty: true } } },
      { collection: { selector: list.selector, rule: 'every', match: 'contains', attribute: 'href', allowEmpty: true } }],
    ['list in a container', { description: 'scoped', assertion: { type: 'collection', expectedValue: 'v', collection: { ...list, pageCount: 9, quantifier: 'some', match: 'equals' } } },
      { containerLabel: 'Search results', collection: { selector: list.selector, rule: 'some', match: 'equals', allowEmpty: false } },
      { containerContext: searchBox }],
    ['list custom', { description: 'sorted', assertion: { type: 'collection', customRule: 'Sorted A to Z', collection: list } },
      { stepType: 'ASSERTION_WITH_COLLECTION', customRule: 'Sorted A to Z', collection: { selector: list.selector, rule: 'custom', allowEmpty: false } }],
    ...(['url', 'title'] as const).flatMap(property => (['equals', 'contains', 'not_contains'] as const).map(match =>
      [`page ${property} ${match}`, { description: 'page', assertion: { type: 'page', page: { property, match }, expectedValue: '/orders' } },
        { stepType: 'ASSERTION_ON_PAGE', actionValue: '/orders', pageCheck: { property, match } }] as [string, Result, Record<string, unknown>])),
    ['words only (older recordings)', { description: 'The PDF looks right' }, { stepType: 'ASSERTION_WITHOUT_ELEMENT', actionName: 'Assert: The PDF looks right' }],
  ];
  const elementless = (r: Result) => !r.assertion || r.assertion.type === 'page';
  const recording = () => buildExportRecording(state([page('p', '/', cases.map(([id, result, , extra]) => action(id.replace(/\W+/g, '-'), 'app.test', {
    type: 'assert',
    element: elementless(result) ? none : item,
    selectors: { primary: { type: 'css', value: elementless(result) ? '' : 'a.item', score: 1 }, alternatives: [] },
    expectedResults: [result],
    ...extra,
  })), 0)]));

  it.each(cases.map(([name, , expected], i) => [name, i, expected] as const))('%s', (_name, i, expected) => {
    expect(recording().pages[0].steps[i]).toMatchObject(expected);
  });

  it('round-trips every assertion type and omits recording preview data', () => {
    const original = recording();
    const json = exportToJson(original);
    expect(json).not.toContain('#results');
    expect(json).not.toMatch(/"matchedCount"|"pageCount"|"itemTexts"/);
    expect(buildExportRecording(state(normalizeImportedRecording(JSON.parse(json)).pages))).toEqual(original);
  });
});
