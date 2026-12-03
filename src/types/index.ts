// ============================================================
// StepsToCase - Type Definitions
// ============================================================

export interface TestRecording {
  testMetadata: TestMetadata;
  preconditions?: Precondition[];
  pages: StepPage[];
  manualSteps?: ManualStep[];
}

export interface TestMetadata {
  name: string;
  description: string;
  timestamp: string; // ISO 8601
  duration: number; // milliseconds
  startUrl: string;
  endUrl: string;
  browserInfo?: {
    userAgent: string;
    viewport: { width: number; height: number };
  };
}

export interface StepPage {
  id: string;
  name: string;
  type: 'auto' | 'manual';
  pageContext?: {
    url: string;
    title: string;
  };
  pageTag?: string; // Design/layout tag from page recognition rules
  actions: Action[];
  order: number;
}

export type ActionType = 'click' | 'fill' | 'press' | 'navigate' | 'select' | 'check' | 'uncheck' | 'dblclick' | 'assert' | 'step' | 'capture';

export interface ElementInfo {
  tagName: string;
  textContent: string;
  accessibleName: string;
  innerText: string;
  label?: string;
  placeholder?: string;
  ariaLabel?: string;
  title?: string;
  attributes: Record<string, string>;
}

export interface PageContext {
  url: string;
  title: string;
  domain: string;
  pathname: string;
  pageTag?: string; // Design/layout tag matched by page recognition rules
  frameUrl?: string; // Set when the step happened inside an iframe; selectors are relative to that frame
  frameId?: string;   // id of that <iframe> element (same-origin frames only)
  frameName?: string; // name of that <iframe> element
  query?: string;     // the page URL's query string ("?tab=2"); url drops it so visits group into one page
}

export type SelectorType = 'testid' | 'role' | 'label' | 'placeholder' | 'text' | 'css' | 'id' | 'name' | 'aria' | 'href' | 'alt' | 'title' | 'data-attr' | 'sibling' | 'parent-scoped';

export interface SelectorOption {
  type: SelectorType;
  value: string;
  score: number;
}

export interface Selectors {
  primary: SelectorOption;
  alternatives: SelectorOption[];
  shadowHost?: string; // the element is in an open shadow root: CSS of its hosts, outermost first, joined with " >>> "
  contextText?: string; // Best descriptive text found during hierarchy analysis
  descriptionHierarchy?: HierarchyOption;
  descriptionSource?: string;
  descriptionDepth?: number | null;
  descriptionCandidates?: DescriptionCandidate[]; // All texts scraped across hierarchy levels
}

/** A description text scraped at a specific hierarchy level (Algorithm 1, all-levels scan) */
export interface DescriptionCandidate {
  text: string;
  level: HierarchyOption; // hierarchy level the text was found at
  source: string;         // human-readable source, e.g. "1+ upper sibling 2"
  attr: string;           // anchor attribute that produced the text
}

export interface TriggeredRequest {
  url: string;
  method: string;
  status?: number;
  type?: string;
  duration?: number;
}

export interface ActionData {
  value?: string;
  button?: 'left' | 'right' | 'middle';
  modifiers?: string[];
  selectedOption?: string;
  key?: string;
  triggeredRequests?: TriggeredRequest[];
  triggeredNavigation?: {
    url: string;
    title?: string;
  };
  captureName?: string; // 'capture' steps: the name the text is saved under (the text is in value)
}

export type AssertionType =
  | 'text_equals'
  | 'text_contains'
  | 'visible'
  | 'hidden'
  | 'enabled'
  | 'disabled'
  | 'checked'
  | 'unchecked'
  | 'value_equals'   // the current value of a field (input, textarea, select), not its text
  | 'value_contains'
  | 'custom'         // the tester's own rule in words (assertion.customRule), checked on the picked element
  | 'collection'     // a check over a list of look-alike elements; the details are in assertion.collection
  | 'page';          // a check on the page itself (URL or title); the details are in assertion.page

/** What a page check reads, and how it compares it with the expected value. */
export type PageCheckProperty = 'url' | 'title';
export type PageCheckMatch = 'equals' | 'contains' | 'not_contains';

export interface PageAssertion {
  property: PageCheckProperty; // url: path + query + hash, without the origin, so it holds on any environment
  match: PageCheckMatch;
}

/** How many items of the list must pass: at least one, or every one. "None equals" is "every item does not equal". */
export type CollectionQuantifier = 'some' | 'every';
/** What one item must do. Each item is read on its own, so text from two items never joins into one. */
export type CollectionMatch = 'equals' | 'contains' | 'not_equals' | 'not_contains';

export interface CollectionAssertion {
  selector: string;       // matches every item of the list, not one element
  matchedCount?: number;  // items the selector matched while recording (inside the container, if any); undefined = not checked
  pageCount?: number;     // with a container: items the selector matched on the whole page
  itemTexts?: string[];   // sample item texts for the recording preview
  // The built-in rule; both unset when the rule is the tester's own words (assertion.customRule)
  quantifier?: CollectionQuantifier;
  match?: CollectionMatch;
  attribute?: string;     // read this attribute of each item; unset = the item's text, child elements included
  allowEmpty?: boolean;   // true: a list with no items passes; default: no items fails the check
}

/** A list the tester picked one item of: the selector of all its items, how many it matched, and their texts. */
export interface CollectionPick {
  selector: string;
  count: number;           // items in scope: inside the container when the list has one
  itemTexts: string[];
  pageCount?: number;      // with a container: how many the selector finds on the whole page
  pickedOutside?: boolean; // with a container: the picked item is not inside it
}

/** A saved value a custom rule refers to: "{name}" in the rule text stands for the value of step `from`. */
export interface RuleValue {
  name: string;
  from: string; // id of the step that saved the value (see lib/vault.ts)
}

export interface ExpectedResult {
  description: string;
  assertion?: {
    element?: {           // the element checked; for a collection, the item the tester picked as the example
      selector: string;
      textContent?: string;
      accessibleName?: string;
    };
    type: AssertionType;
    expectedValue?: string;
    expectedValueFrom?: string; // id of the earlier step expectedValue was taken from (see lib/vault.ts)
    collection?: CollectionAssertion; // set when type is 'collection'
    page?: PageAssertion;             // set when type is 'page'; the expected value is expectedValue
    // The tester's own rule, in words: what the generator must check on the element (type 'custom')
    // or on the list (type 'collection' without quantifier/match). Not a label: the description is the label.
    customRule?: string;
    ruleValues?: RuleValue[]; // saved values the rule refers to as "{name}"
  };
}

/** One fact that tells a container from its look-alikes (the other rows, cards). */
export interface ContainerIdentityField {
  // Where the value is: "text" (the container's own text), "@attr" (its attribute),
  // else CSS of the element inside the container that holds the text ("h3", "span.name")
  source: string;
  value: string; // the value seen while recording ("Item 1")
}

/** A field offered to the tester; sharedWith lists the look-alike containers (by index) that have the same value. */
export interface ContainerIdentityCandidate extends ContainerIdentityField {
  sharedWith: number[];
}

export interface ContainerContext {
  containerTag: string;    // e.g. "section", "dialog", "div"
  containerLabel: string;  // the reusable name of this kind of container: "Product card", "Confirm dialog"
  containerHtml?: string;  // stripped outerHTML of the container for LLM locator generation
  identity?: ContainerIdentityField[]; // chosen by the tester: which instance this is; several fields = all must match
  identityUnique?: boolean; // whether identity singled the container out on the page while recording; undefined = not checked
  selector?: string; // CSS of the container on the recorded page, to scope a list's items while recording; not exported
  shadowHost?: string; // the container is in an open shadow root: its hosts, as in Selectors.shadowHost
}

export interface Action {
  id: string;
  type: ActionType;
  timestamp: number; // relative to test start
  element: ElementInfo;
  page: PageContext;
  selectors: Selectors;
  actionData?: ActionData;
  expectedResults?: ExpectedResult[];
  subActions?: Action[];
  manualSubSteps?: ManualSubStep[];
  customText?: string; // User-edited step description
  subStepName?: string; // Custom label for nested sub-actions
  containerContext?: ContainerContext;
  componentTag?: string; // Component tag matched by component recognition rules (e.g. "header", "nav")
  tab?: number; // Browser tab the step ran in: 2 = the first tab opened during recording, ...; unset = the starting tab
}

// A precondition for the test — named requirement that must be true before the test starts
export interface Precondition {
  id: string;
  name: string;
  order: number;
}

// A manual test step that references a range of automation actions
export interface ManualStep {
  id: string;
  name: string;
  actionIds: string[]; // ordered IDs of the automation steps this covers
  pageId: string;     // which page these steps belong to
  order: number;
}

// A manual sub-step that covers contiguous sub-actions within a parent action
export interface ManualSubStep {
  id: string;
  name: string;
  subActionIds: string[]; // ordered IDs of the sub-actions this covers
  parentActionId: string; // which parent action these sub-actions belong to
  order: number;
}

// ============================================================
// Algorithm configuration types
// ============================================================

export type HierarchyOption = '0' | '1' | '1+' | '2' | '2+' | '3' | '3+';

/** A single entry in the description anchors list (Algorithm 1) */
export interface DescriptionAnchor {
  attr: string;     // e.g. 'innerText', 'textContent', 'aria-label', 'placeholder', 'value', 'title'
  builtin: boolean; // true = cannot be removed, only reordered
}

/** A single entry in the locator attributes list (Algorithm 2) */
export interface LocatorAttr {
  attr: string;       // e.g. 'id', 'data-testid', 'data-*', 'class', 'name'
  isWildcard: boolean; // true if ends with '*', e.g. 'data-*'
  builtin: boolean;
}

// ============================================================
// Message types for extension communication
// ============================================================

export type RecordingPhase = 'idle' | 'recording' | 'review';

export interface RecordingState {
  phase: RecordingPhase;
  mode?: 'full' | 'single'; // 'single' = single-step recorder (Page Object Context Scrapper)
  testMetadata: Partial<TestMetadata>;
  actions: Action[];
  pages: StepPage[];
  manualSteps: ManualStep[];
  preconditions: Precondition[];
  startTime?: number;
  isPaused?: boolean;
  lastPagePath?: string;
  baseUrl?: string;
  isElementPickerActive: boolean;
  pickerTarget?: 'element' | 'container';
  pendingContainer?: ContainerContext; // set before an action to pre-assign container
  tabIds?: number[]; // Chrome tab ids in the order the recording first used them; Action.tab is the index + 1
}

// Messages: Content Script <-> Background
export interface PickerLocation {
  pageUrl?: string;
  pageDomain?: string;
  within?: string;
}

export type BackgroundMessage =
  | { type: 'START_RECORDING'; tabId: number }
  | { type: 'START_SINGLE_STEP'; tabId: number }
  | { type: 'STOP_RECORDING' }
  | { type: 'PAUSE_RECORDING' }
  | { type: 'CONTINUE_RECORDING'; tabId: number }
  | { type: 'GET_TARGET_TAB' }
  | { type: 'ACTION_CAPTURED'; action: Action }
  | { type: 'GET_STATE' }
  | { type: 'IS_RECORDING' }
  | { type: 'UPDATE_METADATA'; metadata: Partial<TestMetadata> }
  | { type: 'UPDATE_PAGES'; pages: StepPage[] }
  | { type: 'UPDATE_MANUAL_STEPS'; manualSteps: ManualStep[] }
  | { type: 'UPDATE_PRECONDITIONS'; preconditions: Precondition[] }
  | ({ type: 'ELEMENT_PICKER_START'; tabId?: number; collection?: boolean } & PickerLocation) // collection: pick one item of a list, inside the container `within`
  | ({ type: 'CHECK_COLLECTION'; selector: string; shorten?: boolean } & PickerLocation) // what a list selector matches on the page being picked from
  | { type: 'ELEMENT_PICKER_STOP'; tabId?: number }
  | { type: 'PICKER_NAV'; direction: 'up' | 'down'; tabId?: number }
  | { type: 'ELEMENT_PICKED'; pickerRequest?: number; elementInfo: ElementInfo; selectors: Selectors; fieldValue?: string; containerHtml?: string; identityCandidates?: ContainerIdentityCandidate[]; similarContainers?: number; collection?: CollectionPick; containerSelector?: string }
  | { type: 'PICK_CANCELLED'; pickerRequest?: number; error?: string }
  | { type: 'ATTACH_REQUESTS'; actionId: string; requests: TriggeredRequest[] }
  | { type: 'RESET_RECORDING' }
  | { type: 'REMOVE_SUB_ACTION'; parentActionId: string; subActionId: string }
  | { type: 'DELETE_ACTION'; actionId: string }
  | { type: 'UPDATE_ACTION_TEXT'; actionId: string; customText: string }
  | { type: 'SELECT_DESCRIPTION'; actionId: string; text: string; source?: string; level?: HierarchyOption }
  | { type: 'UPDATE_SUB_STEP_NAME'; actionId: string; subStepName: string }
  | { type: 'REORDER_SUB_ACTIONS'; parentActionId: string; subActionIds: string[] }
  | { type: 'UPDATE_MANUAL_SUB_STEPS'; parentActionId: string; manualSubSteps: ManualSubStep[] }
  | { type: 'UPDATE_FILL'; actionId: string; value: string }
  | { type: 'UPDATE_EXPECTED_RESULT'; actionId: string; resultIndex: number; result: ExpectedResult; element?: ElementInfo; selectors?: Selectors }
  | { type: 'LOAD_RECORDING'; recording: TestRecording }
  | { type: 'BACK_TO_RECORDING' }
  | { type: 'REMOVE_ACTION_CONTAINER'; actionId: string }
  | { type: 'HIGHLIGHT_AND_PICK_CONTAINER'; actionId: string; selector: string; candidateSelectors?: string[]; targetText?: string; tabId?: number }
  | { type: 'PICK_CONTAINER_PRE'; tabId?: number; pageUrl?: string }
  | { type: 'SET_PENDING_CONTAINER'; containerContext: ContainerContext }
  | { type: 'SET_ACTION_CONTAINER'; actionId: string; containerContext: ContainerContext }
  | { type: 'CLEAR_PENDING_CONTAINER' };

// ============================================================
// Export format types — produced by buildExportRecording()
// These are separate from the internal RecordingState types.
// ============================================================

export type ExportStepType =
  | 'RECORDED'
  | 'CAPTURE'
  | 'MANUAL'
  | 'MANUAL_WITHOUT_ELEMENT'
  | 'ASSERTION_WITH_ELEMENT'
  | 'ASSERTION_WITHOUT_ELEMENT'
  | 'COMBINED'
  | 'SUBGROUP';

export type ExportActionKind = 'action' | 'comment' | 'assertion' | 'subgroup';

export type ExportAssertionType =
  | 'visible' | 'hidden' | 'enabled' | 'disabled'
  | 'checked' | 'unchecked' | 'text_equals' | 'text_contains'
  | 'value_equals' | 'value_contains'
  | 'custom'       // customRule says what to check on the element
  | 'collection';  // stepType ASSERTION_WITH_COLLECTION: see collection

// Leaf step with element info (RECORDED, or CAPTURE: read the element's text into saveAs)
export interface ExportActionStep {
  stepOrder: number;
  stepType: 'RECORDED' | 'CAPTURE';
  actionKind: 'action';
  actionType: ActionType; // what the user did; wins over guessing from actionName, which can be renamed
  actionName: string;
  actionValue: string;
  saveAs?: string; // later assertions use this value through valueFrom
  triggeredNavigationUrl: string;
  triggeredNavigationTitle: string;
  triggeredRequests?: Array<{ url: string; method: string; status?: number }>;
  elementTag: string;
  elementText: string;
  elementInnerText: string;
  elementAccessibleName: string;
  elementLabel: string;
  elementPlaceholder: string;
  elementAriaLabel: string;
  elementTitle: string;
  elementAttributes: Record<string, string>;
  selectorContextText: string;
  frameUrl?: string; // iframe the element lives in
  frameId?: string;
  frameName?: string;
  shadowHosts?: string[]; // the element is in an open shadow root: CSS of its hosts, outermost first
  pageQuery?: string; // query string of the page the step ran on, secrets masked
  tab?: number; // 2+ = a tab opened during the recording; absent = the starting tab
  containerTag?: string;
  containerLabel?: string;
  containerHtml?: string;
  containerShadowHosts?: string[]; // the container itself is in an open shadow root
  containerIdentity?: ContainerIdentityField[]; // the tester's choice of what tells this container from similar ones
  containerIdentityUnique?: boolean; // false: the choice matched other containers too while recording
  componentTag?: string; // Component tag matched by component recognition rules
}

// Comment step — no element (MANUAL, MANUAL_WITHOUT_ELEMENT, ASSERTION_WITHOUT_ELEMENT)
export interface ExportCommentStep {
  stepOrder: number;
  stepType: 'MANUAL' | 'MANUAL_WITHOUT_ELEMENT' | 'ASSERTION_WITHOUT_ELEMENT';
  actionKind: 'action' | 'comment' | 'assertion';
  actionName: string;
}

/** A list assertion: which elements are the items, and the rule they are checked by. */
export interface ExportCollection {
  selector: string;          // CSS of every item (not one element); scoped by the container and the step's shadowHosts, if any
  rule: 'some' | 'every' | 'custom'; // custom: the step's customRule says what to check
  match?: CollectionMatch;   // for some / every: what one item must do with actionValue
  attribute?: string;        // read this attribute of each item instead of its text
  allowEmpty: boolean;       // false: a list with no items fails the assertion
}

/** A saved value a custom rule names as "{name}": the value of the step with this saveAs. */
export interface ExportRuleValue {
  name: string;
  value: string; // the value while recording
}

// Assertion step with element (ASSERTION_WITH_ELEMENT), or with a list (ASSERTION_WITH_COLLECTION):
// for a list the assertElement* fields describe the item the tester picked as the example
export interface ExportAssertionStep {
  stepOrder: number;
  stepType: 'ASSERTION_WITH_ELEMENT' | 'ASSERTION_WITH_COLLECTION';
  actionKind: 'assertion';
  actionName: string;
  actionValue: string;
  valueFrom?: string; // actionValue is the value saved by the step with this saveAs
  expectedResultsDescription: string;
  assertElementType: ExportAssertionType;
  assertElementTag: string;
  assertElementText: string;
  assertElementInnerText: string;
  assertElementAccessibleName: string;
  assertElementLabel: string;
  assertElementPlaceholder: string;
  assertElementAriaLabel: string;
  assertElementTitle: string;
  assertElementAttributes: Record<string, string>;
  assertSelectorContextText: string;
  customRule?: string;           // the tester's own rule in words: what to check, on this element or list
  ruleValues?: ExportRuleValue[]; // saved values customRule names as "{name}"
  collection?: ExportCollection;  // set for ASSERTION_WITH_COLLECTION
  frameUrl?: string; // iframe the element lives in
  frameId?: string;
  frameName?: string;
  shadowHosts?: string[]; // the element is in an open shadow root: CSS of its hosts, outermost first
  pageQuery?: string; // query string of the page the step ran on, secrets masked
  tab?: number; // 2+ = a tab opened during the recording; absent = the starting tab
  containerTag?: string;
  containerLabel?: string;
  containerHtml?: string;
  containerShadowHosts?: string[]; // the container itself is in an open shadow root
  containerIdentity?: ContainerIdentityField[]; // the tester's choice of what tells this container from similar ones
  containerIdentityUnique?: boolean; // false: the choice matched other containers too while recording
  componentTag?: string; // Component tag matched by component recognition rules
}

// COMBINED container — holds only action leaf steps + comment labels
export interface ExportCombinedStep {
  stepOrder: number;
  stepType: 'COMBINED';
  actionKind: 'action';
  actionName: string;
  steps: Array<ExportActionStep | ExportCommentStep>;
}

// SUBGROUP container — holds any leaf step type
// Assertion on the page itself (ASSERTION_ON_PAGE): its URL or title, compared with actionValue
export interface ExportPageAssertionStep {
  stepOrder: number;
  stepType: 'ASSERTION_ON_PAGE';
  actionKind: 'assertion';
  actionName: string;
  actionValue: string;
  valueFrom?: string; // actionValue is the value saved by the step with this saveAs
  expectedResultsDescription: string;
  pageCheck: PageAssertion;
  pageQuery?: string;
  tab?: number; // 2+ = a tab opened during the recording; absent = the starting tab
}

export type ExportSubgroupChildStep =
  | ExportActionStep
  | ExportCommentStep
  | ExportAssertionStep
  | ExportPageAssertionStep;

export interface ExportSubgroupStep {
  stepOrder: number;
  stepType: 'SUBGROUP';
  actionKind: 'subgroup';
  actionName: string;
  steps: ExportSubgroupChildStep[];
}

// Union of all top-level step types
export type ExportStep =
  | ExportActionStep
  | ExportCommentStep
  | ExportAssertionStep
  | ExportPageAssertionStep
  | ExportCombinedStep
  | ExportSubgroupStep;

export interface ExportPage {
  pageOrder: number;
  pageName: string;
  pageUrl: string;
  pageTitle: string;
  pageDomain?: string; // host of the page; pageUrl is a path on it
  pageTag?: string; // Design/layout tag from page recognition rules
  steps: ExportStep[];
}

export interface ExportRecording {
  testName: string;
  baseUrl?: string; // origin of the tested site; startUrl and pageUrl are paths on it
  startUrl: string; // path + query on baseUrl, secrets masked
  preconditions?: string[];
  pages: ExportPage[];
}

// Flat export shape for one step of the single-page (Page Object Context Scrapper) flow
export interface ExportSingleStep {
  stepOrder: number;
  pageName: string;
  stepType: string;
  actionKind: string;
  actionName: string;
  elementTag: string;
  elementAttributes: Record<string, string>;
  containerTag: string;
  containerLabel: string;
  containerHtml: string;
  shadowHosts?: string[];
  containerShadowHosts?: string[];
  containerIdentity?: ContainerIdentityField[];
  containerIdentityUnique?: boolean;
}
