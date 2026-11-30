// List assertions in the built extension: pick one item, every look-alike is highlighted and counted, the rule is saved.
// Covers a flat list (title links between other links), rows with fields, a table column and a custom rule.
// Run after `npm run build`: node scripts/probe-list-assertion.mjs  (needs Playwright from examples/roomdesk-playwright)
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const { chromium } = createRequire(`${root}examples/roomdesk-playwright/package.json`)('playwright');

// Search results as flat siblings: title link, snippet, category link, four times
const result = n => `<a class="hit" href="/hb/hb-block-product/${1000 + n}">Process for <em>Block Document</em> ${n}</a>`
  + `<p><i>Some block document with variable ${n}</i></p><a class="hit" href="/hb/hb-block-product">HB_Block_Product</a><br>`;
const html = `<main>
  <div id="results">${[1, 2, 3, 4].map(result).join('')}</div>
  <ul class="cart">${['$12.00', '$15.50', '$1,299.00'].map((p, i) => `<li class="row"><span class="name">Item ${i}</span><span class="price">${p}</span></li>`).join('')}</ul>
  <table><tbody>${[1, 2, 3, 4, 5].map(n => `<tr><td>Row ${n}</td><td>${n * 10}</td></tr>`).join('')}</tbody></table>
  ${['new', 'old'].map(id => `<section id="${id}" class="box"><h2>${id}</h2>${[1, 2, 3].map(n => `<div class="card"><h3 class="name">${id} ${n}</h3></div>`).join('')}</section>`).join('')}
  <input id="live-field" value="old">
  <input id="empty-field" value="">
  <input id="password-field" type="password" value="secret-default">
</main>`;
const server = createServer((_, res) => res.setHeader('content-type', 'text/html').end(html)).listen(0);
const ctx = await chromium.launchPersistentContext(mkdtempSync(`${tmpdir()}/stc-list-`), {
  channel: 'chromium', headless: true,
  args: [`--disable-extensions-except=${root}dist`, `--load-extension=${root}dist`],
});

try {
  const sw = ctx.serviceWorkers()[0] ?? await ctx.waitForEvent('serviceworker', { timeout: 15000 });
  const site = await ctx.newPage();
  await site.goto(`http://localhost:${server.address().port}/`);
  const tabId = await sw.evaluate(async url => (await chrome.tabs.query({ url }))[0].id, site.url());

  const panel = await ctx.newPage();
  await panel.goto(`chrome-extension://${new URL(sw.url()).host}/sidepanel.html`);
  await panel.evaluate(id => chrome.runtime.sendMessage({ type: 'START_RECORDING', tabId: id }), tabId);
  const qa = name => panel.locator(`[data-qa="${name}"]`);
  const boxes = () => site.locator('#qa-recorder-collection-highlight > div').count();

  /** Open the assertion dialog on List, pick `selector` on the site; returns the count line. */
  const pickList = async (selector, { hoverCount } = {}) => {
    await panel.getByRole('button', { name: 'Assertion', exact: true }).click();
    await qa('assertion-target-collection').click();
    await qa('pick-element-btn').click();
    await site.bringToFront();
    await site.hover(selector);
    if (hoverCount !== undefined) await expectEventually(boxes, hoverCount, `boxes while hovering ${selector}`);
    await site.click(selector);
    await panel.bringToFront();
    await qa('collection-count').waitFor();
    return qa('collection-count').innerText();
  };
  const save = async description => {
    await qa('expected-result-description').fill(description);
    await qa('expected-result-save-btn').click();
    await qa('expected-result-modal').waitFor({ state: 'detached' });
  };

  // Switching directly from container picking to element picking uses the new mode.
  const pickerBanner = site.locator('#qa-recorder-picker-banner');
  const assertPickButton = (name, label) =>
    expectEventually(() => qa(name).innerText(), label, 'picker button label');
  await panel.getByRole('button', { name: 'Assertion', exact: true }).click();
  await qa('expected-result-description').fill('Keep this draft');
  await qa('pick-container-btn').click();
  await assertPickButton('pick-container-btn', 'Cancel container pick');
  await pickerBanner.waitFor();
  await qa('pick-container-btn').click();
  await assertPickButton('pick-container-btn', 'Pick Container on Page');
  await pickerBanner.waitFor({ state: 'hidden' });

  await qa('pick-element-btn').click();
  await assertPickButton('pick-element-btn', 'Cancel element pick');
  await pickerBanner.waitFor();
  await qa('pick-element-btn').click();
  await assertPickButton('pick-element-btn', 'Pick Element on Page');
  await pickerBanner.waitFor({ state: 'hidden' });

  await qa('pick-container-btn').click();
  await pickerBanner.waitFor();
  await qa('pick-element-btn').click();
  await assertPickButton('pick-element-btn', 'Cancel element pick');
  await expectEventually(
    () => site.locator('#qa-recorder-highlight').evaluate(el => el.style.borderColor),
    'rgb(37, 99, 235)',
    'element picker replaces the container picker on the page',
  );
  await site.bringToFront();
  await site.click('#live-field');
  await panel.bringToFront();
  await qa('picked-element-info').waitFor();
  assert.equal(await qa('pre-pick-container-confirm-btn').count(), 0);
  assert.equal(await qa('expected-result-description').inputValue(), 'Keep this draft');

  await qa('pick-different-element-btn').click();
  await assertPickButton('pick-different-element-btn', 'Cancel element pick');
  await pickerBanner.waitFor();
  await panel.keyboard.press('Escape');
  await pickerBanner.waitFor({ state: 'hidden' });
  await assertPickButton('pick-different-element-btn', 'Pick again');
  assert.match(await qa('picked-element-info').innerText(), /live-field/);
  await qa('expected-result-cancel-btn').click();

  // 1. Flat list: the title links, not the category links next to them; hovering shows the same four
  assert.equal(await pickList('#results > a[href$="/1002"]', { hoverCount: 4 }), '4 items');
  assert.match(await qa('collection-item-texts').innerText(), /“Process for Block Document 1”/);
  await qa('collection-quantifier-select').selectOption('every');
  await qa('collection-match-select').selectOption('not_contains');
  assert.equal(await qa('collection-allow-empty').isEnabled(), true);
  await qa('expected-value-input').fill('1795200196740');
  await save('No result shows the deleted document');

  // 2. Rows with fields: the price of every row
  assert.equal(await pickList('ul.cart li:nth-child(2) .price'), '3 items');
  // A custom rule: the built-in "equals / contains" is hidden, the rule text is required, the description optional
  await qa('collection-quantifier-select').selectOption('custom');
  assert.equal(await qa('collection-match-select').count(), 0);
  assert.equal(await qa('expected-result-save-btn').isDisabled(), true);
  await qa('custom-rule-input').fill('Prices are sorted from lowest to highest');
  await qa('expected-result-save-btn').click();
  await qa('expected-result-modal').waitFor({ state: 'detached' });

  // 3. A table cell: its column, not the other cells of its row
  assert.equal(await pickList('tbody tr:nth-child(3) td:nth-child(2)'), '5 items');
  await qa('expected-result-description').fill('Row 3 is in the table');
  await qa('expected-value-input').fill('Row 3');
  assert.equal(await qa('expected-result-save-btn').isEnabled(), true);
  await qa('collection-quantifier-select').selectOption('some');
  // "At least one item" never passes on no items, so the empty-list choice is shown but off
  assert.equal(await qa('collection-allow-empty').isDisabled(), true);
  await qa('collection-match-select').selectOption('equals');
  // The value dropdown offers the item texts of the list
  const fromList = await qa('vault-values').locator('optgroup[label="From the list"] option').allInnerTexts();
  assert.deepEqual(fromList.slice(0, 2), ['10', '20']);
  await qa('vault-values').selectOption({ label: '30' });
  assert.equal(await qa('expected-value-input').inputValue(), '30');
  await qa('expected-value-input').fill('Row 3');
  await save('Row 3 is in the table');

  // 5. An element's own rule: Custom rule on one element, the description falls back to the rule
  await panel.getByRole('button', { name: 'Assertion', exact: true }).click();
  await qa('pick-element-btn').click();
  await site.bringToFront();
  await site.click('tbody tr:nth-child(1) td:nth-child(2)');
  await panel.bringToFront();
  await qa('picked-element-info').waitFor();
  await qa('assertion-type-select').selectOption('custom');
  await qa('custom-rule-input').fill('Shows a whole number');
  await qa('expected-result-save-btn').click();
  await qa('expected-result-modal').waitFor({ state: 'detached' });

  // 6. Editing a saved list assertion opens on List with its rule; a changed rule is saved over it
  await qa('edit-assertion-btn').first().click();
  assert.equal(await qa('assertion-target-collection').getAttribute('aria-selected'), 'true');
  assert.equal(await qa('collection-count').innerText(), '4 items');
  assert.equal(await qa('collection-match-select').inputValue(), 'not_contains');
  await qa('collection-match-select').selectOption('not_equals');
  await qa('expected-result-save-btn').click();
  await qa('expected-result-modal').waitFor({ state: 'detached' });

  // 7. List in a container. Container first: only its items count, the others on the page are shown as a second number
  const pickContainer = async selector => {
    const dialog = qa('expected-result-modal');
    await dialog.locator('[data-qa="pick-container-btn"], [data-qa="pick-different-container-btn"]').click();
    await site.bringToFront();
    await site.click(selector);
    await panel.bringToFront();
    await qa('pre-pick-container-confirm-btn').click();
    await qa('picked-container-info').waitFor();
  };
  await panel.getByRole('button', { name: 'Assertion', exact: true }).click();
  await qa('assertion-target-collection').click();
  await pickContainer('#new');
  await qa('pick-different-container-btn').click();
  await assertPickButton('pick-different-container-btn', 'Cancel container pick');
  await pickerBanner.waitFor();
  await qa('pick-different-container-btn').click();
  await pickerBanner.waitFor({ state: 'hidden' });
  await assertPickButton('pick-different-container-btn', 'Pick again');
  assert.match(await qa('picked-container-info').innerText(), /^new/);
  await qa('pick-element-btn').click();
  await site.bringToFront();
  await site.hover('#new .card:nth-child(3) h3');
  await expectEventually(boxes, 6, 'green items in the container and grey ones outside it');
  await site.click('#new .card:nth-child(3) h3');
  await panel.bringToFront();
  await expectEventually(() => qa('collection-count').innerText(), '3 items', 'count inside the container');
  assert.equal(await qa('collection-page-count').innerText(), 'of 6 on the page');
  // Cleared: the same list is counted again on the whole page
  await qa('clear-container-btn').click();
  await expectEventually(() => qa('collection-count').innerText(), '6 items', 'count after clearing the container');
  assert.equal(await qa('collection-page-count').count(), 0);
  // Picked again after the list: counted inside it again
  await pickContainer('#old');
  await expectEventually(() => qa('collection-count').innerText(), '3 items', 'count after picking the container later');
  await qa('expected-result-description').fill('Old items are listed');
  await qa('collection-match-select').selectOption('contains');
  await qa('expected-value-input').fill('old');
  await save('Old items are listed');
  const scoped = await sw.evaluate(async () => (await chrome.storage.local.get('recorderState')).recorderState.actions
    .filter(a => a.type === 'assert').at(-1));
  assert.equal(scoped.containerContext.containerLabel, 'old');
  assert.equal(scoped.expectedResults[0].assertion.collection.matchedCount, 3);
  assert.equal(scoped.expectedResults[0].assertion.collection.pageCount, 6);

  // Reopening shows the saved scope and count after pendingContainer has cleared.
  const checkScoped = async () => {
    assert.equal(await qa('picked-container-info').innerText(), 'old');
    assert.equal(await qa('collection-count').innerText(), '3 items');
    assert.equal(await qa('collection-page-count').innerText(), 'of 6 on the page');
  };
  await qa('edit-assertion-btn').last().click();
  await checkScoped();
  await save('Old items are listed');

  // 8. Page: the URL starts from the tab's path; Title is another choice
  await panel.getByRole('button', { name: 'Assertion', exact: true }).click();
  await qa('assertion-target-page').click();
  assert.equal(await qa('expected-value-input').inputValue(), '/');
  await qa('page-match-select').selectOption('equals');
  await save('The start page is open');

  // 9. Page after picking an element and a container: saved without either. There is no Manual tab
  await panel.getByRole('button', { name: 'Assertion', exact: true }).click();
  assert.equal(await qa('assertion-target-manual').count(), 0);
  await pickContainer('#new');
  await qa('pick-element-btn').click();
  await site.bringToFront();
  await site.click('ul.cart li:nth-child(1) .name');
  await panel.bringToFront();
  await qa('picked-element-info').waitFor();
  await qa('assertion-target-page').click();
  await qa('page-property-select').selectOption('title');
  await qa('expected-value-input').fill('Cart');
  await save('The cart page is open');
  const tidy = await sw.evaluate(async () => (await chrome.storage.local.get('recorderState')).recorderState);
  assert.equal(tidy.pendingContainer, undefined);

  const steps = tidy.actions.filter(a => a.type === 'assert');
  const [titleStep, urlStep] = [steps.pop(), steps.pop()];
  const editedScoped = steps.pop();
  assert.equal(editedScoped.containerContext.containerLabel, 'old');
  assert.equal(editedScoped.expectedResults[0].assertion.collection.selector, 'h3.name');
  assert.equal(editedScoped.expectedResults[0].assertion.collection.matchedCount, 3);
  assert.equal(editedScoped.expectedResults[0].assertion.collection.pageCount, 6);
  assert.equal(titleStep.containerContext, undefined);
  assert.equal(titleStep.element.tagName, '');
  assert.deepEqual(titleStep.expectedResults[0].assertion,
    { type: 'page', page: { property: 'title', match: 'contains' }, expectedValue: 'Cart' });
  assert.deepEqual(urlStep.expectedResults[0].assertion,
    { type: 'page', page: { property: 'url', match: 'equals' }, expectedValue: '/' });
  const saved = steps.map(a => a.expectedResults[0]);
  const own = saved.pop();
  assert.deepEqual([own.description, own.assertion.type, own.assertion.customRule], ['Shows a whole number', 'custom', 'Shows a whole number']);
  assert.deepEqual(saved.map(r => [r.description, r.assertion.type, r.assertion.collection.selector, r.assertion.collection.matchedCount]), [
    ['No result shows the deleted document', 'collection', 'a.hit[href^="/hb/hb-block-product/"]', 4],
    ['Prices are sorted from lowest to highest', 'collection', 'span.price', 3],
    ['Row 3 is in the table', 'collection', 'tbody > tr > td:nth-of-type(2)', 5],
  ]);
  assert.deepEqual(saved[0].assertion.collection, {
    selector: 'a.hit[href^="/hb/hb-block-product/"]', matchedCount: 4,
    itemTexts: [1, 2, 3, 4].map(n => `Process for Block Document ${n}`),
    quantifier: 'every', match: 'not_equals',
  });
  assert.equal(saved[0].assertion.expectedValue, '1795200196740');
  assert.equal(saved[1].assertion.customRule, 'Prices are sorted from lowest to highest');
  assert.deepEqual(saved[1].assertion.collection.itemTexts, ['$12.00', '$15.50', '$1,299.00']);
  assert.equal(saved[1].assertion.collection.quantifier, undefined);

  // Native controls use the live value and an empty or password pick replaces the prior value.
  await site.locator('#live-field').evaluate(el => { el.value = 'new'; });
  await site.locator('#password-field').evaluate(el => { el.value = 'secret-live'; });
  assert.equal(await site.locator('#live-field').getAttribute('value'), 'old');
  const pickField = async (button, selector) => {
    await qa(button).click();
    await site.bringToFront();
    await site.click(selector);
    await panel.bringToFront();
    await qa('picked-element-info').waitFor();
  };
  await panel.getByRole('button', { name: 'Assertion', exact: true }).click();
  await pickField('pick-element-btn', '#live-field');
  await qa('assertion-type-select').selectOption('value_equals');
  assert.equal(await qa('expected-value-input').inputValue(), 'new');
  await pickField('pick-different-element-btn', '#empty-field');
  await expectEventually(() => qa('expected-value-input').inputValue(), '', 'value after picking an empty field');
  await pickField('pick-different-element-btn', '#password-field');
  await expectEventually(() => qa('expected-value-input').inputValue(), '••••••••', 'masked password value');
  await qa('expected-result-cancel-btn').click();

  // Review shows the rule and value. The editor still uses the saved selector and scope.
  await panel.evaluate(() => chrome.runtime.sendMessage({ type: 'STOP_RECORDING' }));
  await qa('organizer-container').waitFor();
  const reviewCard = panel.locator('[data-step-card]').filter({ hasText: 'Old items are listed' });
  const reviewText = await reviewCard.innerText();
  assert.match(reviewText, /Every item contains\s+“old”/);
  assert.ok(!reviewText.includes('.name'));
  await reviewCard.getByTitle('Edit assertion').click();
  await checkScoped();
  await save('Old items are listed');

  console.log(JSON.stringify({ ok: true, selectors: saved.map(r => r.assertion.collection.selector) }));
} finally {
  await ctx.close();
  server.close();
}

async function expectEventually(read, expected, what) {
  let actual;
  for (let i = 0; i < 40; i++) {
    actual = await read();
    if (actual === expected) return;
    await new Promise(r => setTimeout(r, 100));
  }
  assert.fail(`${what}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}
