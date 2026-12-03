import type {
  CollectionAssertion,
  ContainerContext,
  Action,
  ExpectedResult,
  ManualStep,
  ManualSubStep,
  RecordingState,
  StepPage,
  ExportActionStep,
  ExportAssertionStep,
  ExportAssertionType,
  ExportCommentStep,
  ExportCollection,
  ExportCombinedStep,
  ExportPage,
  ExportPageAssertionStep,
  ExportRecording,
  ExportRuleValue,
  ExportStep,
  ExportSingleStep,
  ExportSubgroupChildStep,
  ExportSubgroupStep,
} from '../types';
import { SHADOW_SEPARATOR, splitShadow } from './shadowHosts';
import { containerText, getElementName, resolveCustomText } from './stepName';
import { filterAndShortenTriggeredRequests } from './triggeredRequests';
import { buildVault, flattenActions, pageActions, type VaultEntry } from './vault';

// Values later assertions use (saveAs / valueFrom), by step id. Set only while buildExportRecording runs.
let linkedValues = new Map<string, VaultEntry>();

// ── Action name formatting ──────────────────────────────────

function formatActionName(action: Action): string {
  const name = getElementName(action);
  let result: string;

  switch (action.type) {
    case 'click':
      result = `Click on "${name}"`;
      break;
    case 'dblclick':
      result = `Double-click on "${name}"`;
      break;
    case 'fill': {
      const label = action.selectors?.contextText || name;
      result = `Fill "${label}" with "${displayFillValue(action)}"`;
      break;
    }
    case 'press':
      result = `Press ${action.actionData?.key || ''}`;
      break;
    case 'select':
      result = `Select "${action.actionData?.selectedOption || ''}" from "${name}"`;
      break;
    case 'check':
      result = `Check "${name}"`;
      break;
    case 'uncheck':
      result = `Uncheck "${name}"`;
      break;
    case 'navigate':
      result = `Navigate to ${action.page.url}`;
      break;
    case 'assert':
      result = `Verify: ${action.expectedResults?.[0]?.description || name}`;
      break;
    case 'capture':
      result = `Save text of "${name}" as "${action.actionData?.captureName ?? ''}"`;
      break;
    default:
      result = `${action.type} on "${name}"`;
  }

  if (action.containerContext?.containerLabel) {
    result += ` in "${containerText(action.containerContext)}"`;
  }
  return result;
}

// ── Password detection ──────────────────────────────────────

export const PASSWORD_MASK = '••••••••';

/** The tester's choice of what tells this container from similar ones; absent when nothing was chosen. */
function identityFields(container: ContainerContext | undefined) {
  if (!container?.identity?.length) return {};
  return {
    containerIdentity: container.identity,
    ...(container.identityUnique !== undefined ? { containerIdentityUnique: container.identityUnique } : {}),
  };
}

/** The hosts of the open shadow roots around an element, outermost first; nothing for one in the page itself. */
function shadowFields(action: Action, collection?: CollectionAssertion) {
  // A list selector can be edited, so it says itself where its items are
  const hosts = collection
    ? splitShadow(collection.selector).hosts
    : action.selectors?.shadowHost?.split(SHADOW_SEPARATOR) ?? [];
  return hosts.length ? { shadowHosts: hosts } : {};
}

function containerShadowFields(container: ContainerContext | undefined) {
  return container?.shadowHost ? { containerShadowHosts: container.shadowHost.split(SHADOW_SEPARATOR) } : {};
}

function containerFields(container: ContainerContext | undefined) {
  if (!container) return {};
  return {
    containerTag: container.containerTag,
    containerLabel: container.containerLabel,
    ...(container.containerHtml ? { containerHtml: container.containerHtml } : {}),
    ...containerShadowFields(container),
    ...identityFields(container),
  };
}

function isPasswordField(action: Action): boolean {
  if (action.type !== 'fill') return false;
  return !!(
    action.element.attributes['type'] === 'password' ||
    /(current|new)-password/i.test(action.element.attributes['autocomplete'] ?? '') ||
    action.selectors?.primary?.value?.toLowerCase().includes('password') ||
    action.element.ariaLabel?.toLowerCase().includes('password') ||
    action.element.label?.toLowerCase().includes('password') ||
    action.element.placeholder?.toLowerCase().includes('password')
  );
}

/** Fill value safe to show or export: masked for anything that looks like a password field. */
export function displayFillValue(action: Action): string {
  return isPasswordField(action) ? PASSWORD_MASK : action.actionData?.value ?? '';
}

// Query parameters that can carry credentials (OAuth code/state, tokens, signed links)
const SECRET_PARAM_RE = /token|secret|pass|auth|session|sig|key|code|nonce|state|jwt|otp|ticket|cred/i;

/** "?code=abc&tab=2" → "?code=••••••••&tab=2": keeps the page openable without leaking secrets. */
export function maskQuery(url: string): string {
  return url.replace(/([?&])([^=&#]+)=([^&#]*)/g, (pair, sep: string, key: string) =>
    SECRET_PARAM_RE.test(key) ? `${sep}${key}=${PASSWORD_MASK}` : pair);
}

/** Where the step ran: iframe, page query string and browser tab. Empty fields are left out. */
function stepContext(action: Action) {
  const { frameUrl, frameId, frameName, query } = action.page ?? {};
  return {
    ...(frameUrl ? { frameUrl } : {}),
    ...(frameId ? { frameId } : {}),
    ...(frameName ? { frameName } : {}),
    ...(query ? { pageQuery: maskQuery(query) } : {}),
    ...(action.tab ? { tab: action.tab } : {}),
  };
}

// ── Map a single Action to ExportActionStep ─────────────────

function mapActionToStep(
  action: Action,
  stepOrder: number,
): ExportActionStep {
  const actionValue = isPasswordField(action)
    ? PASSWORD_MASK
    : (action.actionData?.value ??
       action.actionData?.key ??
       action.actionData?.selectedOption ??
       action.actionData?.triggeredNavigation?.url ??
       '');

  const saveAs = linkedValues.get(action.id)?.name;
  const step: ExportActionStep = {
    stepOrder,
    stepType: action.type === 'capture' ? 'CAPTURE' : 'RECORDED',
    actionKind: 'action',
    actionType: action.type,
    actionName: resolveCustomText(action) || formatActionName(action),
    actionValue,
    ...(saveAs ? { saveAs } : {}),
    triggeredNavigationUrl: action.actionData?.triggeredNavigation?.url ?? '',
    triggeredNavigationTitle: action.actionData?.triggeredNavigation?.title ?? '',
    elementTag: action.element.tagName ?? '',
    elementText: action.element.textContent ?? '',
    elementInnerText: action.element.innerText ?? '',
    elementAccessibleName: action.element.accessibleName ?? '',
    elementLabel: action.element.label ?? '',
    elementPlaceholder: action.element.placeholder ?? '',
    elementAriaLabel: action.element.ariaLabel ?? '',
    elementTitle: action.element.title ?? '',
    elementAttributes: action.element.attributes ?? {},
    selectorContextText: action.selectors?.contextText ?? '',
    ...shadowFields(action),
    ...stepContext(action),
  };

  const triggeredRequests = filterAndShortenTriggeredRequests(
    action.actionData?.triggeredRequests,
    action.page.domain,
  );

  if (triggeredRequests.length) {
    step.triggeredRequests = triggeredRequests.map(r => ({
      url: r.url,
      method: r.method,
      status: r.status,
    }));
  }

  Object.assign(step, containerFields(action.containerContext));

  if (action.componentTag) step.componentTag = action.componentTag;

  return step;
}

// ── Map an assert Action to ExportAssertionStep ─────────────

type Assertion = NonNullable<ExpectedResult['assertion']>;

/** The custom rule with each "{name}" renamed to the saveAs of its step, which may have been renamed since. */
function customRuleFields(assertion: Assertion | undefined): Pick<ExportAssertionStep, 'customRule' | 'ruleValues'> {
  if (!assertion?.customRule) return {};
  const replacements = new Map<string, string>();
  const values: ExportRuleValue[] = [];
  for (const ref of assertion.ruleValues ?? []) {
    const source = linkedValues.get(ref.from);
    if (!source) continue; // the step is gone: "{name}" stays as the tester wrote it
    replacements.set(`{${ref.name}}`, `{${source.name}}`);
    if (!values.some(v => v.name === source.name)) values.push({ name: source.name, value: source.value });
  }
  if (!replacements.size) return { customRule: assertion.customRule };
  const tokens = [...replacements.keys()].map(token => token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const rule = assertion.customRule.replace(new RegExp(tokens.join('|'), 'g'), token => replacements.get(token) ?? token);
  return { customRule: rule, ...(values.length ? { ruleValues: values } : {}) };
}

function exportCollection(c: CollectionAssertion, custom: boolean): ExportCollection {
  const builtIn = !custom && c.quantifier && c.match;
  return {
    selector: splitShadow(c.selector).css,
    rule: builtIn ? c.quantifier! : 'custom',
    ...(builtIn ? { match: c.match } : {}),
    ...(builtIn && c.attribute ? { attribute: c.attribute } : {}),
    allowEmpty: !!c.allowEmpty,
  };
}

function mapAssertToStep(
  action: Action,
  stepOrder: number,
  er: ExpectedResult | undefined = action.expectedResults?.[0],
): ExportAssertionStep {
  // A linked value follows its source step, so editing that step's value updates the assertion
  const source = er?.assertion?.expectedValueFrom ? linkedValues.get(er.assertion.expectedValueFrom) : undefined;
  const collection = er?.assertion?.type === 'collection' ? er.assertion.collection : undefined;
  const step: ExportAssertionStep = {
    stepOrder,
    stepType: collection ? 'ASSERTION_WITH_COLLECTION' : 'ASSERTION_WITH_ELEMENT',
    actionKind: 'assertion',
    actionName: `Assert: ${er?.description ?? action.element.accessibleName ?? action.element.textContent ?? ''}`,
    actionValue: source?.value ?? er?.assertion?.expectedValue ?? '',
    ...(source ? { valueFrom: source.name } : {}),
    expectedResultsDescription: er?.description ?? '',
    assertElementType: (er?.assertion?.type ?? 'visible') as ExportAssertionType,
    assertElementTag: action.element.tagName ?? '',
    assertElementText: action.element.textContent ?? '',
    assertElementInnerText: action.element.innerText ?? '',
    assertElementAccessibleName: action.element.accessibleName ?? '',
    assertElementLabel: action.element.label ?? '',
    assertElementPlaceholder: action.element.placeholder ?? '',
    assertElementAriaLabel: action.element.ariaLabel ?? '',
    assertElementTitle: action.element.title ?? '',
    assertElementAttributes: action.element.attributes ?? {},
    assertSelectorContextText: action.selectors?.contextText ?? '',
    ...customRuleFields(er?.assertion),
    ...(collection ? { collection: exportCollection(collection, !!er?.assertion?.customRule) } : {}),
    ...shadowFields(action, collection),
    ...stepContext(action),
  };

  Object.assign(step, containerFields(action.containerContext));

  if (action.componentTag) step.componentTag = action.componentTag;

  return step;
}

// ── Map a page check (URL / title) to ExportPageAssertionStep ──

function mapPageAssertToStep(action: Action, stepOrder: number, er: ExpectedResult): ExportPageAssertionStep {
  const assertion = er.assertion!;
  const source = assertion.expectedValueFrom ? linkedValues.get(assertion.expectedValueFrom) : undefined;
  const { pageQuery, tab } = stepContext(action);
  return {
    stepOrder,
    stepType: 'ASSERTION_ON_PAGE',
    actionKind: 'assertion',
    actionName: `Assert: ${er.description}`,
    actionValue: source?.value ?? assertion.expectedValue ?? '',
    ...(source ? { valueFrom: source.name } : {}),
    expectedResultsDescription: er.description,
    pageCheck: { property: assertion.page?.property ?? 'url', match: assertion.page?.match ?? 'contains' },
    ...(pageQuery ? { pageQuery } : {}),
    ...(tab ? { tab } : {}),
  };
}

// ── Determine if an action is ASSERTION_WITHOUT_ELEMENT ─────

function isAssertWithoutElement(action: Action): boolean {
  return (
    action.type === 'assert' &&
    (!action.element?.tagName || !action.selectors?.primary?.value)
  );
}

// ── Determine if a manual step has a real element ───────────

function isManualWithElement(action: Action): boolean {
  return !!(action.element?.tagName && action.selectors?.primary?.value);
}

// ── Map a COMBINED action ───────────────────────────────────

function mapToCombined(action: Action, stepOrder: number): ExportCombinedStep {
  const combinedSteps: Array<ExportActionStep | ExportCommentStep> = [];
  let localOrder = 0;

  // Build a map: first subActionId of each ManualSubStep → ManualSubStep
  const subActionToLabel = new Map<string, ManualSubStep>();
  for (const mss of action.manualSubSteps ?? []) {
    const firstId = mss.subActionIds[0];
    if (firstId) subActionToLabel.set(firstId, mss);
  }
  const emittedLabelIds = new Set<string>();

  for (const sub of action.subActions ?? []) {
    const label = subActionToLabel.get(sub.id);
    if (label && !emittedLabelIds.has(label.id)) {
      combinedSteps.push({
        stepOrder: ++localOrder,
        stepType: 'MANUAL_WITHOUT_ELEMENT',
        actionKind: 'comment',
        actionName: label.name,
      });
      emittedLabelIds.add(label.id);
    }

    if (sub.type === 'assert') continue; // assertions not allowed in COMBINED — emitted after it instead
    combinedSteps.push(mapActionToStep(sub, ++localOrder));
  }

  return {
    stepOrder,
    stepType: 'COMBINED',
    actionKind: 'action',
    actionName: action.subStepName || resolveCustomText(action) || (action.subActions?.[0] ? formatActionName(action.subActions[0]) : ''),
    steps: combinedSteps,
  };
}

// ── Map a leaf action (no sub-actions) ──────────────────────

/** Assertion, manual step or regular action, plus a regular action's expected results. */
function mapLeafSteps(
  action: Action,
  nextOrder: () => number,
): ExportSubgroupChildStep[] {
  if (action.type === 'assert') {
    const er = action.expectedResults?.[0];
    if (er?.assertion?.type === 'page') return [mapPageAssertToStep(action, nextOrder(), er)];
    // An expected result without a check (older recordings) stays one, even when the step holds an element
    if (!isAssertWithoutElement(action) && (!er || er.assertion)) return [mapAssertToStep(action, nextOrder())];
    return [{
      stepOrder: nextOrder(),
      stepType: 'ASSERTION_WITHOUT_ELEMENT',
      actionKind: 'assertion',
      actionName: `Assert: ${action.expectedResults?.[0]?.description ?? ''}`,
    } as ExportCommentStep];
  }

  // MANUAL step (type === 'step') — added manually during recording or on the organize stage
  if (action.type === 'step') {
    if (isManualWithElement(action)) return [mapActionToStep(action, nextOrder())];
    return [{
      stepOrder: nextOrder(),
      stepType: 'MANUAL',
      actionKind: 'action',
      actionName: resolveCustomText(action) || '',
    } as ExportCommentStep];
  }

  // Regular action, then its expected results as assertion steps right after it
  const result: ExportSubgroupChildStep[] = [mapActionToStep(action, nextOrder())];
  for (const er of action.expectedResults ?? []) {
    result.push(mapAssertToStep(action, nextOrder(), er));
  }
  return result;
}

// ── Map action to top-level steps ───────────────────────────

function mapActionToTopLevelSteps(
  action: Action,
  nextOrder: () => number,
): ExportStep[] {
  if (!action.subActions?.length) return mapLeafSteps(action, nextOrder);

  // COMBINED: its assert sub-steps and the parent's expected results follow it
  const result: ExportStep[] = [mapToCombined(action, nextOrder())];
  for (const sub of action.subActions) {
    if (sub.type === 'assert') result.push(...mapLeafSteps(sub, nextOrder));
  }
  for (const er of action.expectedResults ?? []) {
    result.push(mapAssertToStep(action, nextOrder(), er));
  }
  return result;
}

// ── Map action to local steps (inside SUBGROUP) ─────────────

function mapActionToLocalSteps(
  action: Action,
  nextOrder: () => number,
): ExportSubgroupChildStep[] {
  if (!action.subActions?.length) return mapLeafSteps(action, nextOrder);

  // COMBINED inside a SUBGROUP: a comment label, then the sub-actions flattened
  const result: ExportSubgroupChildStep[] = [];
  const combinedName = action.subStepName || resolveCustomText(action) || formatActionName(action);
  if (combinedName) {
    result.push({
      stepOrder: nextOrder(),
      stepType: 'MANUAL_WITHOUT_ELEMENT',
      actionKind: 'comment',
      actionName: combinedName,
    } as ExportCommentStep);
  }
  for (const sub of action.subActions) {
    result.push(...mapLeafSteps(sub, nextOrder));
  }
  // Expected results on the parent → assertions after the flattened sub-actions
  for (const er of action.expectedResults ?? []) {
    result.push(mapAssertToStep(action, nextOrder(), er));
  }
  return result;
}

// ── Build subgroup steps ────────────────────────────────────

function buildSubgroupSteps(
  ms: ManualStep,
  allGroupActions: Action[],
): ExportSubgroupChildStep[] {
  let localOrder = 0;
  const result: ExportSubgroupChildStep[] = [];

  const coveredActions = ms.actionIds
    .map(id => allGroupActions.find(a => a.id === id))
    .filter(Boolean) as Action[];

  for (const action of coveredActions) {
    const steps = mapActionToLocalSteps(action, () => ++localOrder);
    result.push(...steps);
  }

  return result;
}

// ── Main export function ────────────────────────────────────

/** Identity of a page: same path on different domains (SSO login vs app) is a different page. */
function pageDomain(page: StepPage): string {
  return page.actions.find(a => a.page?.domain)?.page.domain ?? '';
}

export function pageKey(page: StepPage): string {
  if (!page.pageContext?.url) return page.id; // hand-made page: never merge with another
  return `${pageDomain(page)}|${page.pageContext?.url ?? ''}`;
}

export function buildExportRecording(
  state: RecordingState,
): ExportRecording {
  const steps = pageActions(state.pages);
  const all = flattenActions(steps);
  // Captures always get a name; typed and picked values only when an assertion uses them
  const named = new Set([
    ...all.filter(a => a.type === 'capture').map(a => a.id),
    ...all.flatMap(a => (a.expectedResults ?? []).map(er => er.assertion?.expectedValueFrom)),
    ...all.flatMap(a => (a.expectedResults ?? []).flatMap(er => (er.assertion?.ruleValues ?? []).map(r => r.from))),
  ]);
  linkedValues = new Map(buildVault(steps).filter(e => named.has(e.actionId)).map(e => [e.actionId, e]));
  try {
    return buildRecording(state);
  } finally {
    linkedValues = new Map();
  }
}

function buildRecording(state: RecordingState): ExportRecording {
  // Step A — Preconditions
  const preconditions = state.preconditions?.length
    ? state.preconditions
        .slice()
        .sort((a, b) => a.order - b.order)
        .map(p => p.name)
    : undefined;

  // Step B — Build pages
  let globalStepOrder = 0;
  const sortedPages = state.pages.slice().sort((a, b) => a.order - b.order);

  const pageKeys = sortedPages.map(pageKey);

  const pages: ExportPage[] = sortedPages.map((page, pi) => {
    const exportPage: ExportPage = {
      pageOrder: pi + 1,
      pageName: page.name,
      pageUrl: page.pageContext?.url ?? '',
      pageTitle: page.pageContext?.title ?? '',
      pageDomain: pageDomain(page),
      ...(page.pageTag ? { pageTag: page.pageTag } : {}),
      steps: [],
    };

    // Collect ManualSteps for this page
    const pageManualSteps = state.manualSteps
      .filter(ms => ms.pageId === page.id)
      .sort((a, b) => a.order - b.order);

    // Build lookup: actionId → ManualStep (first occurrence only)
    const actionIdToManualStep = new Map<string, ManualStep>();
    for (const ms of pageManualSteps) {
      for (const aid of ms.actionIds) {
        if (!actionIdToManualStep.has(aid)) actionIdToManualStep.set(aid, ms);
      }
    }

    // Track which ManualSteps have already been emitted
    const emittedSubgroupIds = new Set<string>();

    for (const action of page.actions) {
      const ms = actionIdToManualStep.get(action.id);

      if (ms && !emittedSubgroupIds.has(ms.id)) {
        // This action is the first one of a ManualStep → emit a SUBGROUP
        globalStepOrder++;
        const subgroupStep: ExportSubgroupStep = {
          stepOrder: globalStepOrder,
          stepType: 'SUBGROUP',
          actionKind: 'subgroup',
          actionName: ms.name,
          steps: buildSubgroupSteps(ms, page.actions),
        };
        exportPage.steps.push(subgroupStep);
        emittedSubgroupIds.add(ms.id);
      } else if (ms) {
        // This action is covered by an already-emitted ManualStep → skip
        continue;
      } else {
        // Action is not covered by any ManualStep → emit directly
        const topLevelSteps = mapActionToTopLevelSteps(action, () => ++globalStepOrder);
        exportPage.steps.push(...topLevelSteps);
      }
    }

    return exportPage;
  });

  const recording: ExportRecording = {
    testName: state.testMetadata.name || 'Untitled Test',
    baseUrl: state.baseUrl || '',
    startUrl: maskQuery(state.testMetadata.startUrl || ''),
    pages: deduplicatePages(pages, pageKeys),
  };

  if (preconditions) {
    recording.preconditions = preconditions;
  }

  return recording;
}

// ── Single-page (Page Object Context Scrapper) export ───────

/**
 * Map one Action to the minimal flat single-page step shape:
 * { stepOrder, pageName, stepType, actionKind, actionName, element*, container* }.
 */
function mapActionToSingleStep(
  action: Action,
  pageName: string,
  stepOrder: number,
): ExportSingleStep {
  const hasElement = !!(action.element?.tagName && action.selectors?.primary?.value);

  let stepType: string;
  let actionKind: string;
  let actionName: string;

  if (action.type === 'assert') {
    actionKind = 'assertion';
    const assertion = action.expectedResults?.[0]?.assertion;
    if (assertion?.type === 'page') {
      stepType = 'ASSERTION_ON_PAGE';
      actionName = `Assert: ${action.expectedResults?.[0]?.description ?? ''}`;
    } else if (hasElement && assertion) {
      stepType = action.expectedResults?.[0]?.assertion?.type === 'collection' ? 'ASSERTION_WITH_COLLECTION' : 'ASSERTION_WITH_ELEMENT';
      actionName = `Assert: ${action.expectedResults?.[0]?.description ?? action.element.accessibleName ?? action.element.textContent ?? ''}`;
    } else {
      stepType = 'ASSERTION_WITHOUT_ELEMENT';
      actionName = `Assert: ${action.expectedResults?.[0]?.description ?? ''}`;
    }
  } else if (action.type === 'step') {
    actionKind = 'action';
    if (hasElement) {
      stepType = 'RECORDED';
      actionName = resolveCustomText(action) || formatActionName(action);
    } else {
      stepType = 'MANUAL';
      actionName = resolveCustomText(action) || '';
    }
  } else {
    actionKind = 'action';
    stepType = 'RECORDED';
    actionName = resolveCustomText(action) || formatActionName(action);
  }

  return {
    stepOrder,
    pageName,
    stepType,
    actionKind,
    actionName,
    elementTag: action.element?.tagName ?? '',
    elementAttributes: action.element?.attributes ?? {},
    containerTag: action.containerContext?.containerTag ?? '',
    containerLabel: action.containerContext?.containerLabel ?? '',
    containerHtml: action.containerContext?.containerHtml ?? '',
    ...shadowFields(action, action.expectedResults?.[0]?.assertion?.collection),
    ...containerShadowFields(action.containerContext),
    ...identityFields(action.containerContext),
  };
}

/**
 * Build the single-page export: an ordered array of the flat step shapes.
 * The single-page flow records every step captured on one page and maps each
 * to the minimal Page Object Context Scrapper shape.
 */
export function buildSingleStepExport(state: RecordingState): ExportSingleStep[] {
  const page = state.pages.slice().sort((a, b) => a.order - b.order)[0];
  const actions = page?.actions?.length ? page.actions : state.actions;
  const pageName = page?.name ?? '';

  return actions.map((action, i) => mapActionToSingleStep(action, pageName, i + 1));
}

export function exportSingleStepToJson(state: RecordingState): string {
  return JSON.stringify(buildSingleStepExport(state), null, 2);
}

// ── Deduplicate pages by domain + url ─────────────────────

function deduplicatePages(pages: ExportPage[], keys: string[]): ExportPage[] {
  const map = new Map<string, ExportPage>();

  for (const [i, page] of pages.entries()) {
    const key = keys[i];
    const existing = map.get(key);
    if (!existing) {
      // First occurrence — clone with new pageOrder based on insertion order
      map.set(key, {
        pageOrder: map.size + 1,
        pageName: page.pageName,
        pageUrl: page.pageUrl,
        pageTitle: page.pageTitle,
        pageDomain: page.pageDomain,
        ...(page.pageTag ? { pageTag: page.pageTag } : {}),
        steps: [...page.steps],
      });
    } else {
      // Subsequent visit — append steps to the existing page
      existing.steps.push(...page.steps);
    }
  }

  return Array.from(map.values());
}

// ── Strip empty values ──────────────────────────────────────

function stripEmpty(obj: unknown): unknown {
  if (Array.isArray(obj)) return obj.map(stripEmpty);
  if (obj !== null && typeof obj === 'object') {
    const result: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      if (v === '') continue;
      if (typeof v === 'object' && v !== null) {
        const cleaned = stripEmpty(v);
        // skip empty objects (but keep arrays even if empty)
        if (!Array.isArray(cleaned) && typeof cleaned === 'object' && Object.keys(cleaned as object).length === 0) continue;
        result[k] = cleaned;
      } else {
        result[k] = v;
      }
    }
    return result;
  }
  return obj;
}

// ── Export helpers ───────────────────────────────────────────

export function exportToJson(recording: ExportRecording): string {
  return JSON.stringify(stripEmpty(recording));
}

export function makeFilenameBase(testName: string): string {
  const name = testName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const date = new Date().toISOString().split('T')[0];
  return `${name || 'test'}-${date}`;
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function downloadJson(recording: ExportRecording): void {
  const json = exportToJson(recording);
  downloadBlob(new Blob([json], { type: 'application/json' }), `${makeFilenameBase(recording.testName)}.json`);
}
