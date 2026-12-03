// Open shadow roots in the built extension: the picker reaches the elements inside, a container, a list and a click there work.
// Run after `npm run build`: node scripts/probe-shadow-dom.mjs  (needs Playwright from examples/roomdesk-playwright)
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const { chromium } = createRequire(`${root}examples/roomdesk-playwright/package.json`)('playwright');

// price-calculator: the shape of the page in the bug report. Its host has a twin before it that is hidden.
const html = `<h1 id="top">Pricing</h1>
<price-calculator style="display:none"></price-calculator>
<section id="deal"><price-calculator></price-calculator></section>
<ul id="light"><li>one</li><li>two</li></ul>
<button id="outer"><icon-x></icon-x></button>
<slot-button>Save changes</slot-button>
<ul><li tabindex="0"><buy-box></buy-box></li></ul>
<main id="cards">${['Item 1', 'Item 2', 'Item 3'].map((n, i) => `<div><product-card name="${n}" price="$${i + 1}0"></product-card></div>`).join('')}</main>
<script>
const define = (name, inner) => customElements.define(name, class extends HTMLElement {
  constructor() { super(); this.attachShadow({ mode: 'open' }).innerHTML = inner; }
});
define('fee-note', '<style>p{margin:8px}</style><div><p>note one</p></div><p class="fee">A fee applies</p>');
define('price-calculator', '<style>section, .card{padding:20px}</style><style>b{color:red}</style>'
  + '<div>top bar</div><div class="theme"><section data-variant="contractor"><h2>How much does your deal cost?</h2>'
  + '<div class="tabs"><button type="button">Flex</button><button type="button">Comfort</button></div>'
  + '<div class="card"><p class="sum">2,569</p><input id="amount" value="2500"></div>'
  + '<ol>' + ['a', 'b', 'c'].map(n => '<li class="row"><span class="cost">' + n + '</span></li>').join('') + '</ol>'
  + '<fee-note></fee-note></section></div><div class="line">x</div><div class="line">y</div>');
define('icon-x', '<svg width="30" height="30"><rect width="30" height="30"></rect></svg>');
customElements.define('product-card', class extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' }).innerHTML = '<style>.box{padding:15px}</style><div class="box"><h3>' + this.getAttribute('name') + '</h3><span class="price">'
      + this.getAttribute('price') + '</span><button>Buy</button><input type="password" value="hunter2"></div>';
  }
});
define('buy-box', '<div class="buy">Buy</div>');
define('slot-button', '<button style="padding:20px"><slot></slot></button>');
</script>`;
const server = createServer((_, res) => res.setHeader('content-type', 'text/html').end(html)).listen(0);
const ctx = await chromium.launchPersistentContext(mkdtempSync(`${tmpdir()}/stc-shadow-`), {
  channel: 'chromium', headless: true, viewport: { width: 1200, height: 1000 },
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
  const watchPicks = () => panel.evaluate(() => {
    window.picks = [];
    chrome.runtime.onMessage.addListener(m => { if (m.type === 'CONTAINER_PRE_PICKED' || m.type === 'ELEMENT_PICKED') window.picks.push(m); });
  });
  await watchPicks();

  const start = message => panel.evaluate(([m, id]) => chrome.runtime.sendMessage({ ...m, tabId: id }), [message, tabId]);
  /** Hover and click `target` with the picker `message` starts (null: already started); what the panel gets. */
  const pick = async (message, target, { keys = [], position } = {}) => {
    await panel.evaluate(() => { window.picks.length = 0; });
    if (message) await start(message);
    await site.locator('#qa-recorder-picker-banner').waitFor();
    const box = await (typeof target === 'string' ? site.locator(target).last() : target).boundingBox();
    const at = position ?? { x: box.width / 2, y: box.height / 2 };
    await site.mouse.move(box.x + at.x, box.y + at.y);
    for (const key of keys) await site.keyboard.press(key);
    const highlight = await site.locator('#qa-recorder-highlight').boundingBox();
    // Not mouse.click: it moves the mouse again, which resets the arrow keys
    await site.mouse.down();
    await site.mouse.up();
    await panel.waitForFunction(() => window.picks.length > 0, null, { timeout: 5000 });
    return { ...(await panel.evaluate(() => window.picks[0])), highlight };
  };
  const element = { type: 'ELEMENT_PICKER_START' };
  const list = { type: 'ELEMENT_PICKER_START', collection: true };
  const pickContainer = async (target, opts) => {
    await panel.getByRole('button', { name: 'Container', exact: true }).click();
    return pick(null, target, opts);
  };
  /** What a ">>>" selector finds, the way the extension reads it, as outerHTML. */
  const found = selector => site.evaluate(sel => {
    const parts = sel.split(' >>> ');
    let scope = document;
    for (const host of parts.slice(0, -1)) scope = scope.querySelector(host).shadowRoot;
    return [...scope.querySelectorAll(parts.at(-1))].map(el => el.outerHTML);
  }, selector);
  const visible = selector => `#deal ${selector}`;
  const sameBox = async (highlight, selector) => {
    const box = await site.locator(visible(selector)).boundingBox();
    for (const side of ['x', 'y', 'width', 'height']) assert.ok(Math.abs(box[side] - highlight[side]) <= 4, // the overlay has a 2px border
      `${selector}: highlight ${side}`);
  };

  // 1. The report: the picker reaches the elements inside, and the highlight is theirs, not the host's
  let p = await pick(element, visible('.sum'));
  assert.equal(p.elementInfo.innerText, '2,569');
  assert.equal(p.selectors.shadowHost, '#deal > price-calculator');
  await sameBox(p.highlight, '.sum');
  p = await pick(element, visible('#amount'));
  assert.equal(p.elementInfo.attributes.id, 'amount');
  p = await pick(element, visible('fee-note .fee'));
  assert.equal(p.elementInfo.innerText, 'A fee applies');
  assert.equal(p.selectors.shadowHost, '#deal > price-calculator >>> fee-note');

  // 2. A container inside: its HTML is its own, and its selector finds it again (not the hidden twin's)
  p = await pickContainer(visible('.card'), { position: { x: 3, y: 3 } });
  assert.match(p.containerHtml, /^<div class="card"><p class="sum">/);
  assert.equal((await found(p.containerSelector)).length, 1);
  assert.match(p.containerSelector, /^#deal > price-calculator >>> /);
  await sameBox(p.highlight, '.card');
  await panel.getByRole('button', { name: 'Cancel', exact: true }).click();

  // Right under the shadow root, without an id or a class of its own
  p = await pickContainer(visible('.line >> nth=1'));
  const positional = p.selectors.alternatives.find(s => s.value.includes(':nth-child')).value;
  assert.deepEqual([await found(p.containerSelector), await found(`${p.selectors.shadowHost} >>> ${positional}`)],
    [['<div class="line">y</div>'], ['<div class="line">y</div>']]);
  await panel.getByRole('button', { name: 'Cancel', exact: true }).click();

  // 3. The arrow keys go up out of the shadow root, and back in to the hovered element
  p = await pickContainer(visible('.line >> nth=0'), { keys: ['ArrowUp'] });
  assert.equal(p.elementInfo.tagName, 'price-calculator');
  await panel.getByRole('button', { name: 'Cancel', exact: true }).click();
  p = await pickContainer(visible('.line >> nth=0'), { keys: ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown'] });
  assert.equal(p.elementInfo.attributes.class, 'line');
  await panel.getByRole('button', { name: 'Cancel', exact: true }).click();

  // 4. A list inside, and the same list counted in a container that is outside the shadow root
  p = await pick(list, visible('.cost >> nth=1'));
  assert.equal(p.collection.count, 3);
  assert.equal(p.collection.selector, '#deal > price-calculator >>> span.cost');
  p = await pick({ ...list, within: '#deal' }, visible('.cost >> nth=1'));
  assert.equal(p.collection.count, 3);
  assert.equal(p.collection.pickedOutside, undefined);
  p = await pick(list, visible('.line >> nth=0'));
  assert.deepEqual([p.collection.count, p.collection.selector], [2, '#deal > price-calculator >>> div.line']);
  const check = extra => panel.evaluate(m => chrome.runtime.sendMessage(m), { type: 'CHECK_COLLECTION', tabId, ...extra });
  assert.equal((await check({ selector: '#deal > price-calculator >>> ol > li.row > span.cost', shorten: true })).selector,
    '#deal > price-calculator >>> span.cost');
  assert.equal((await check({ selector: '#deal > price-calculator >>> span.cost', within: '#light' })).count, 0);

  // A list with one item per component, also inside a container; the rows can be the components themselves
  const card = n => `product-card >> nth=${n}`;
  p = await pick(list, `${card(1)} >> .price`);
  assert.deepEqual([p.collection.count, p.collection.itemTexts], [3, ['$10', '$20', '$30']]);
  assert.match(p.collection.selector, /product-card >>> span\.price$/);
  p = await pick({ ...list, within: '#cards' }, `${card(1)} >> .price`);
  assert.deepEqual([p.collection.count, p.collection.pageCount, p.collection.pickedOutside], [3, 3, undefined]);
  p = await pick({ ...list, within: '#light' }, `${card(1)} >> .price`);
  assert.deepEqual([p.collection.count, p.collection.pickedOutside], [0, true]);
  p = await pick(list, `${card(1)} >> .box`, { position: { x: 4, y: 4 }, keys: ['ArrowUp'] });
  assert.equal(p.collection.count, 3);
  assert.equal(p.collection.itemTexts[1], 'Item 2 $20Buy');

  // A component as the container: what is in its shadow root tells it from the others, and is in its HTML, without the password
  p = await pickContainer(`${card(1)} >> .box`, { position: { x: 4, y: 4 }, keys: ['ArrowUp'] });
  assert.equal(p.elementInfo.tagName, 'product-card');
  assert.match(p.containerHtml, /^<product-card [^>]*><template shadowrootmode="open"><div class="box"><h3>Item 2<\/h3>/);
  assert.ok(!p.containerHtml.includes('hunter2'));
  assert.equal(p.similarContainers, 2);
  assert.deepEqual(p.identityCandidates.find(c => c.value === 'Item 2'), { source: 'h3', value: 'Item 2', sharedWith: [] });
  assert.deepEqual(p.identityCandidates.find(c => c.value === 'Buy').sharedWith, [0, 1]);
  await panel.getByRole('button', { name: 'Cancel', exact: true }).click();
  // The box inside it is compared with the boxes of the other components
  p = await pickContainer(`${card(1)} >> .box`, { position: { x: 4, y: 4 } });
  assert.equal(p.similarContainers, 2);
  assert.ok(!p.containerHtml.includes('hunter2'));
  await panel.getByRole('button', { name: 'Cancel', exact: true }).click();

  // 5. Outside a shadow root nothing changed
  p = await pick(list, '#light li');
  assert.deepEqual([p.collection.count, p.collection.selector], [2, '#light li']);
  p = await pick(element, '#top');
  assert.deepEqual([p.elementInfo.tagName, p.selectors.shadowHost], ['h1', undefined]);

  // 6. Text in a <slot> belongs to the element that holds it; an icon with a shadow root belongs to its button
  p = await pick(element, 'slot-button');
  assert.deepEqual([p.elementInfo.tagName, p.elementInfo.innerText], ['slot-button', 'Save changes']);
  p = await pick(element, 'slot-button', { position: { x: 4, y: -10 } });
  assert.deepEqual([p.elementInfo.tagName, p.elementInfo.innerText], ['button', 'Save changes']);
  p = await pick(element, '#outer');
  assert.equal(p.elementInfo.attributes.id, 'outer');

  // 7. Recorded clicks, the same way
  await site.locator('slot-button').click();
  await site.waitForTimeout(700);
  await site.locator('#outer').click();
  await site.waitForTimeout(700);
  await site.locator(visible('.tabs button >> nth=1')).click();
  await site.waitForTimeout(700);
  // A row around the component is not the thing clicked
  await site.locator('.buy').click();
  await site.waitForTimeout(700);
  const { recorderState } = await panel.evaluate(() => chrome.storage.local.get('recorderState'));
  assert.deepEqual(recorderState.actions.map(a => [a.element.tagName, a.element.accessibleName]),
    [['button', 'Save changes'], ['button', ''], ['button', 'Comfort'], ['div', 'Buy']]);

  // 8. The review stage, through the panel: what is added there is in the shadow root too, and the export says so
  const qa = name => panel.locator(`[data-qa="${name}"]`);
  const onSite = async (selector, opts) => {
    await site.bringToFront();
    await pick(null, selector, opts);
    await panel.bringToFront();
  };
  const nameContainer = async name => {
    await qa('pre-pick-container-name-input').fill(name);
    await qa('container-identity-option').filter({ hasText: 'Item 2' }).first().locator('button, input').first().click();
    await qa('pre-pick-container-confirm-btn').click();
  };
  await panel.evaluate(() => chrome.runtime.sendMessage({ type: 'STOP_RECORDING' }));
  await panel.reload(); // the picks above went around the dialogs and are still in the panel
  await watchPicks();
  const more = async item => {
    await panel.getByTitle('More actions').first().click();
    await panel.locator(`[id^="${item}"]`).click();
  };
  const boxOf = { position: { x: 4, y: 4 }, keys: ['ArrowUp'] };

  // A step with a container and an element
  await more('qa-add-step-btn');
  await qa('add-step-modal-input').fill('Buy the second item');
  await panel.getByRole('button', { name: 'Pick Container (optional)' }).click();
  await onSite(`${card(1)} >> .box`, boxOf);
  await nameContainer('Product card');
  await panel.getByRole('button', { name: 'Pick Element (optional)' }).click();
  await onSite(`${card(1)} >> button`);
  await qa('add-step-modal-save-btn').click();

  // An assertion on an element
  await more('qa-add-assertion-btn');
  await qa('pick-element-btn').click();
  await onSite(visible('.sum'));
  await qa('picked-element-info').waitFor();
  await qa('assertion-type-select').selectOption('text_equals');
  await qa('expected-value-input').fill('2,569');
  await qa('expected-result-description').fill('Sum is shown');
  await qa('expected-result-save-btn').click();

  // An assertion on a list
  await more('qa-add-assertion-btn');
  await qa('assertion-target-collection').click();
  await qa('pick-element-btn').click();
  await onSite(`${card(1)} >> .price`);
  await qa('collection-count').waitFor();
  assert.equal(await qa('collection-count').innerText(), '3 items');
  await qa('collection-quantifier-select').selectOption('every');
  await qa('collection-match-select').selectOption('contains');
  await qa('expected-value-input').fill('$');
  await qa('expected-result-description').fill('Prices in dollars');
  await qa('expected-result-save-btn').click();
  await qa('expected-result-modal').waitFor({ state: 'detached' });

  // Editing it, with another element picked
  await panel.locator('[data-step-card]').filter({ hasText: 'Sum is shown' }).getByTitle('Edit assertion').click();
  await qa('pick-different-element-btn').click();
  await onSite(visible('fee-note .fee'));
  await expect(() => qa('picked-element-info').innerText(), /A fee applies/);
  await qa('expected-value-input').fill('A fee applies');
  await qa('expected-result-save-btn').click();
  await qa('expected-result-modal').waitFor({ state: 'detached' });

  // A container for a recorded step: the step's own element is highlighted first
  await panel.locator('[data-step-card]').filter({ hasText: 'Comfort' }).getByTitle('Pick container').click();
  await site.bringToFront();
  await site.locator('#qa-recorder-target-highlight').waitFor();
  await sameBox(await site.locator('#qa-recorder-target-highlight').boundingBox(), '.tabs button >> nth=1');
  await onSite(visible('section[data-variant]'), { position: { x: 4, y: 4 } });
  await qa('pre-pick-container-name-input').fill('Calculator');
  await qa('pre-pick-container-confirm-btn').click();

  const steps = async () => {
    await qa('export-btn').click();
    await panel.getByRole('tab', { name: 'JSON' }).or(panel.getByRole('button', { name: 'JSON', exact: true })).first().click();
    const text = await qa('json-content').innerText();
    assert.ok(!text.includes('>>>') && !text.includes('hunter2'));
    return JSON.parse(text).pages.flatMap(page => page.steps);
  };
  const exported = await steps();
  const step = text => exported.find(s => s.actionName.includes(text));
  const calculator = '#deal > price-calculator';
  const buy = step('Buy the second item');
  assert.match(buy.shadowHosts.join(), /product-card/);
  assert.equal(buy.containerShadowHosts, undefined); // the container is the host: it is in the page itself
  assert.equal(buy.containerTag, 'product-card');
  assert.deepEqual(buy.containerIdentity, [{ source: 'h3', value: 'Item 2' }]);
  assert.equal(buy.containerIdentityUnique, true);
  assert.deepEqual([step('Sum is shown').shadowHosts, step('Sum is shown').assertElementInnerText], [[calculator, 'fee-note'], 'A fee applies']);
  const prices = step('Prices in dollars');
  assert.match(prices.shadowHosts.join(), /product-card$/);
  assert.equal(prices.collection.selector, 'span.price');
  assert.deepEqual([step('Comfort').shadowHosts, step('Comfort').containerShadowHosts, step('Comfort').containerTag], [[calculator], [calculator], 'section']);
  assert.equal(exported.filter(s => s.elementAttributes?.id === 'outer')[0].shadowHosts, undefined);
  if (process.env.SHOW) console.log(JSON.stringify([buy, prices, step('Comfort')], null, 2));
  console.log('OK: shadow DOM');
} finally {
  await ctx.close();
  server.close();
}

async function expect(read, pattern) {
  for (let i = 0; i < 40; i++) {
    if (pattern.test(await read())) return;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.match(await read(), pattern);
}
