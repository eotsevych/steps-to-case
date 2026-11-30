import React, { useEffect, useRef, useState } from 'react';
import type {
  AssertionType,
  CollectionAssertion,
  CollectionMatch,
  CollectionPick,
  CollectionQuantifier,
  ContainerContext,
  ElementInfo,
  ExpectedResult,
  PageCheckMatch,
  PageCheckProperty,
  RecordingState,
  RuleValue,
  Selectors,
} from '../types';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from './components/ui/dialog';
import { Button } from './components/ui/button';
import { Input } from './components/ui/input';
import { Label } from './components/ui/label';
import { Checkbox } from './components/ui/checkbox';
import { ChevronDown, Container, Info, List } from 'lucide-react';
import type { VaultEntry } from '../lib/vault';
import { containerText } from '../lib/stepName';
import { collectionMatchLabels, collectionQuantifierLabels, pageMatchLabels, pagePropertyLabels } from './stepDisplay';

/**
 * What the assertion checks: one element, a list of look-alike elements, or the page (URL, title).
 * Every expected result checks something; a check only a person can do is a Manual step, not an assertion.
 */
export type AssertionTarget = 'element' | 'collection' | 'page';
export type PickTarget = 'element' | 'collection';

/** A picked element. For a list pick, `collection` is the selector that matches every item and how many it matched. */
export interface PickedElement {
  elementInfo: ElementInfo;
  selectors: Selectors;
  fieldValue?: string;
  collection?: CollectionPick; // count -1: not checked
}

interface Props {
  onSave: (result: ExpectedResult) => void;
  onCancel: () => void;
  onPickElement: (target?: PickTarget) => void;
  pickerTarget?: RecordingState['pickerTarget'];
  onCancelPick: () => void;
  pickedElement?: PickedElement | null;
  pendingContainer?: ContainerContext;
  onPickContainer?: () => void;
  onClearContainer?: () => void;
  initialResult?: ExpectedResult;
  title?: string;
  vault?: VaultEntry[]; // values of earlier steps the expected value can be taken from
  // What a list selector matches now (inside its container); shorten: also look for a shorter equivalent
  onCheckCollection?: (selector: string, shorten?: boolean) => Promise<CollectionPick | { error: string }>;
  currentPage?: { url: string; title: string }; // the page the check is about: url is the path (+ hash route)
}

const elementAssertionTypes: { value: AssertionType; label: string }[] = [
  { value: 'visible', label: 'Is visible' },
  { value: 'hidden', label: 'Is hidden' },
  { value: 'text_equals', label: 'Text equals' },
  { value: 'text_contains', label: 'Text contains' },
  { value: 'value_equals', label: 'Field value equals' },
  { value: 'value_contains', label: 'Field value contains' },
  { value: 'enabled', label: 'Is enabled' },
  { value: 'disabled', label: 'Is disabled' },
  { value: 'checked', label: 'Is checked' },
  { value: 'unchecked', label: 'Is unchecked' },
  { value: 'custom', label: 'Describe in words…' },
];

const valueTypes: AssertionType[] = ['text_equals', 'text_contains', 'value_equals', 'value_contains'];

/** The list rule: a built-in "how many items" choice, or the tester's own words. */
type ListRule = CollectionQuantifier | 'custom';

const targets: { value: AssertionTarget; label: string }[] = [
  { value: 'element', label: 'Element' },
  { value: 'collection', label: 'List' },
  { value: 'page', label: 'Page' },
];

const quantifiers: CollectionQuantifier[] = ['some', 'every'];
const matches: CollectionMatch[] = ['equals', 'contains', 'not_equals', 'not_contains'];
const pageProperties: PageCheckProperty[] = ['url', 'title'];
const pageMatches: PageCheckMatch[] = ['contains', 'equals', 'not_contains'];

const selectClass = 'flex h-8 w-full rounded-md border border-border bg-input-background px-2 py-1 text-sm focus:outline-hidden focus:ring-1 focus:ring-ring';
const textareaClass = 'flex w-full rounded-md border border-border bg-input-background px-3 py-2 text-sm placeholder:text-muted-foreground focus:outline-hidden focus:ring-1 focus:ring-ring resize-y';
const linkClass = 'text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline';

const descriptionPlaceholders: Record<AssertionTarget, string> = {
  element: 'e.g., Login success message appears',
  collection: 'e.g., No search result shows the deleted document',
  page: 'e.g., The booking page opens',
};

function initialTarget(result?: ExpectedResult): AssertionTarget {
  if (!result) return 'element';
  if (result.assertion?.type === 'collection') return 'collection';
  if (result.assertion?.type === 'page') return 'page';
  // An expected result without a check (older recordings) opens on Element, to choose what to check
  return 'element';
}

/** The element saved with an assertion being edited, shaped like a fresh pick. */
function savedPick(result?: ExpectedResult): PickedElement | null {
  const el = result?.assertion?.element;
  if (!el) return null;
  const collection = result?.assertion?.collection;
  return {
    elementInfo: {
      tagName: 'element',
      textContent: el.textContent || '',
      accessibleName: el.accessibleName || '',
      innerText: el.textContent || '',
      attributes: {},
    },
    selectors: {
      primary: { type: 'css', value: el.selector, score: 0 },
      alternatives: [],
    },
    collection: collection
      ? {
        selector: collection.selector, count: collection.matchedCount ?? -1, itemTexts: collection.itemTexts ?? [],
        ...(collection.pageCount !== undefined ? { pageCount: collection.pageCount } : {}),
      }
      : undefined,
  };
}

/** The expected value; a "Saved" menu fills it from a value an earlier step saved. */
function ValueField({ value, onChange, vault, linked, onLink, placeholder, suggestions = [] }: {
  value: string;
  onChange: (value: string) => void;
  vault: VaultEntry[];
  linked?: VaultEntry;
  onLink: (entry: VaultEntry) => void;
  placeholder: string;
  suggestions?: string[]; // values read from the page, e.g. the texts of the picked list's items
}) {
  const hasOptions = vault.length > 0 || suggestions.length > 0;
  return (
    <div className="space-y-1.5">
      <div className="relative">
        <Input
          id="qa-expected-value-input"
          data-qa="expected-value-input"
          aria-label="Expected value"
          className={`${hasOptions ? 'pr-9' : ''} ${linked ? 'border-green-500' : ''}`}
          value={value}
          onChange={e => onChange(e.target.value)}
          placeholder={hasOptions ? `${placeholder.replace(/…$/, "")}, or pick one` : placeholder}
        />
        {hasOptions && (
          // An invisible native select over the chevron: the field types, the chevron lists the values to pick
          <label title={vault.length ? 'Pick a value saved in an earlier step' : 'Pick a value from the page'}
                 className="absolute inset-y-0 right-0 flex w-8 cursor-pointer items-center justify-center rounded-r-md border-l border-border text-muted-foreground hover:bg-accent hover:text-foreground">
            <ChevronDown className="h-4 w-4" />
            <select
              data-qa="vault-values"
              aria-label="Pick a saved value"
              className="absolute inset-0 cursor-pointer opacity-0"
              value={linked ? `saved:${linked.actionId}` : ''}
              onChange={e => {
                const picked = e.target.value;
                if (picked.startsWith('page:')) { onChange(suggestions[Number(picked.slice(5))]); return; }
                const v = vault.find(x => `saved:${x.actionId}` === picked);
                if (v) onLink(v);
              }}
            >
              <option value="" disabled>Pick a value</option>
              {vault.length > 0 && (
                <optgroup label="Saved values">
                  {vault.map(v => <option key={v.actionId} value={`saved:${v.actionId}`}>{v.value}</option>)}
                </optgroup>
              )}
              {suggestions.length > 0 && (
                <optgroup label="From the list">
                  {suggestions.map((text, i) => <option key={i} value={`page:${i}`}>{text}</option>)}
                </optgroup>
              )}
            </select>
          </label>
        )}
      </div>
      {linked && (
        <p data-qa="vault-linked" className="text-xs text-muted-foreground">
          Uses the value saved as &ldquo;{linked.name}&rdquo;, not a typed copy.
        </p>
      )}
    </div>
  );
}

export function ExpectedResultModal({
  onSave,
  onCancel,
  onPickElement,
  pickerTarget,
  onCancelPick,
  pickedElement,
  pendingContainer,
  onPickContainer,
  onClearContainer,
  initialResult,
  title,
  vault = [],
  onCheckCollection,
  currentPage,
}: Props) {
  const initial = initialResult?.assertion;
  const [description, setDescription] = useState(initialResult?.description || '');
  const [target, setTarget] = useState<AssertionTarget>(initialTarget(initialResult));
  // The target the last pick was started for: a pick made as "Element" is not a list, and the other way round
  const [pickedFor, setPickedFor] = useState<AssertionTarget>(initialTarget(initialResult));
  const [assertionType, setAssertionType] = useState<AssertionType>(
    initial && initial.type !== 'collection' && initial.type !== 'page' ? initial.type : 'visible',
  );
  const [listRule, setListRule] = useState<ListRule>(
    initial?.type === 'collection' && initial.customRule ? 'custom' : (initial?.collection?.quantifier ?? 'every'),
  );
  const [customRule, setCustomRule] = useState(initial?.customRule ?? '');
  const [ruleValues, setRuleValues] = useState<RuleValue[]>(initial?.ruleValues ?? []);
  const ruleRef = useRef<HTMLTextAreaElement>(null);
  const [match, setMatch] = useState<CollectionMatch>(initial?.collection?.match ?? 'contains');
  const [attribute, setAttribute] = useState(initial?.collection?.attribute ?? '');
  const [readAttribute, setReadAttribute] = useState(!!initial?.collection?.attribute);
  const [allowEmpty, setAllowEmpty] = useState(!!initial?.collection?.allowEmpty);
  // What the page says the list selector matches after a container change
  const [checkedList, setCheckedList] = useState<CollectionPick | null>(null);
  const [checkError, setCheckError] = useState('');
  const [checking, setChecking] = useState(false);
  const checkRequest = useRef(0);
  const [pageProperty, setPageProperty] = useState<PageCheckProperty>(initial?.page?.property ?? 'url');
  const [pageMatch, setPageMatch] = useState<PageCheckMatch>(initial?.page?.match ?? 'contains');
  const [expectedValue, setExpectedValue] = useState(initial?.expectedValue || '');
  const [valueFrom, setValueFrom] = useState(initial?.expectedValueFrom);
  // Linked only while the text still equals the saved value; typing or re-picking unlinks it
  const linked = vault.find(v => v.actionId === valueFrom && v.value === expectedValue);
  const linkValue = (v: VaultEntry) => { setExpectedValue(v.value); setValueFrom(v.actionId); };

  const prefillExpectedValue = (element: PickedElement, type: AssertionType) => {
    const { elementInfo, fieldValue } = element;
    const value = type.startsWith('value_') ? fieldValue : (elementInfo.innerText || elementInfo.textContent);
    setExpectedValue((value ?? '').slice(0, 200));
    setValueFrom(undefined);
  };

  useEffect(() => {
    if (!pickedElement) return;
    checkRequest.current++;
    setChecking(false);
    setCheckedList(null);
    setCheckError('');
    prefillExpectedValue(pickedElement, pickedFor === 'element' ? assertionType : 'visible');
  }, [pickedElement]);

  /** What the page shows now: the start of a page check. */
  const pageValueNow = (property: PageCheckProperty) => (property === 'url' ? currentPage?.url : currentPage?.title) ?? '';
  const choosePageProperty = (property: PageCheckProperty) => {
    setPageProperty(property);
    setExpectedValue(pageValueNow(property));
  };
  const chooseTarget = (next: AssertionTarget) => {
    if (pickerTarget && next !== target) onCancelPick();
    // A new page check starts from what the tab shows; an edited one keeps its value
    if (next === 'page' && target !== 'page' && initial?.type !== 'page') setExpectedValue(pageValueNow(pageProperty));
    setTarget(next);
  };

  const pick = pickedElement
    ? (pickedFor === target ? pickedElement : null)
    : (initialTarget(initialResult) === target ? savedPick(initialResult) : null);
  const collection = target === 'collection' ? (checkedList ?? pick?.collection) : undefined;
  const checkSelector = async (selector: string, shorten = false) => {
    if (!onCheckCollection || !selector) return;
    const request = ++checkRequest.current;
    setChecking(true);
    const result = await onCheckCollection(selector, shorten);
    if (request !== checkRequest.current) return;
    setChecking(false);
    if ('error' in result) setCheckError(result.error);
    else {
      setCheckError('');
      setCheckedList(result);
    }
  };

  // A container picked or cleared after the list: count the items again, inside the new scope
  const containerSelector = pendingContainer?.selector;
  const firstContainer = useRef(containerSelector);
  useEffect(() => {
    if (containerSelector === firstContainer.current) return;
    firstContainer.current = containerSelector;
    if (target === 'collection' && collection?.selector) void checkSelector(collection.selector, true);
  }, [containerSelector]);
  const attributeName = readAttribute ? attribute.trim() : '';
  const sampleAttributes = Object.keys(pick?.elementInfo.attributes ?? {});
  // 0 items makes an "every" rule true without checking anything; a list that did not load also has 0 items
  const allowEmptyHint = listRule === 'some'
    ? '"At least one item" always fails when there are no items.'
    : `With 0 items, ${listRule === 'custom' ? 'the rule' : `"Every item ${collectionMatchLabels[match]} ${expectedValue || '…'}"`} passes without checking anything. `
      + 'Tick it only when 0 items is the right result, e.g., a filter that finds nothing. Leave it off if 0 items means the list did not load or the selector broke.';
  // Values to pick for a list check: the picked item's attribute value, or the texts of the items
  const valueSuggestions = readAttribute
    ? [pick?.elementInfo.attributes?.[attributeName]].filter((v): v is string => !!v)
    : [...new Set((collection?.itemTexts ?? []).map(t => t.trim().slice(0, 200)).filter(Boolean))];

  const startPick = (forTarget: PickTarget) => {
    setPickedFor(forTarget);
    onPickElement(forTarget);
  };

  const isCustom = (target === 'element' && assertionType === 'custom') || (target === 'collection' && listRule === 'custom');
  const needsValue = target === 'page'
    || (target === 'collection' && listRule !== 'custom')
    || (target === 'element' && valueTypes.includes(assertionType));
  const needsPick = target === 'element' || target === 'collection';
  const rule = customRule.trim();
  const canSave = !pickerTarget && (!!description.trim() || (isCustom && !!rule))
    && (!needsPick || !!pick)
    && (!needsValue || !!expectedValue)
    && (!isCustom || !!rule)
    && (!(target === 'collection' && !isCustom && readAttribute) || !!attributeName)
    && !(target === 'collection' && (checking || checkError));

  /** Put "{name}" of a saved value into the rule at the cursor; the rule keeps which step the value comes from. */
  const insertRuleValue = (v: VaultEntry) => {
    const token = `{${v.name}}`;
    const el = ruleRef.current;
    const start = el?.selectionStart ?? customRule.length;
    const end = el?.selectionEnd ?? customRule.length;
    setCustomRule(customRule.slice(0, start) + token + customRule.slice(end));
    setRuleValues(prev => [...prev.filter(r => r.name !== v.name), { name: v.name, from: v.actionId }]);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + token.length, start + token.length);
    });
  };

  const handleSave = () => {
    const result: ExpectedResult = { description: description.trim() || rule };
    if (target === 'page') {
      result.assertion = {
        type: 'page',
        page: { property: pageProperty, match: pageMatch },
        expectedValue,
        expectedValueFrom: linked?.actionId,
      };
      onSave(result);
      return;
    }
    if (!pick) return;
    const element = {
      selector: pick.selectors.primary.value,
      textContent: pick.elementInfo.textContent,
      accessibleName: pick.elementInfo.accessibleName,
    };
    // Only the values the rule still names; a deleted "{name}" drops its link
    const usedValues = ruleValues.filter(r => rule.includes(`{${r.name}}`));
    const custom = isCustom
      ? { customRule: rule, ruleValues: usedValues.length ? usedValues : undefined }
      : {};
    if (target === 'collection') {
      const details: CollectionAssertion = {
        selector: collection?.selector ?? element.selector,
        matchedCount: collection && collection.count >= 0 ? collection.count : undefined,
        pageCount: collection?.pageCount,
        itemTexts: collection?.itemTexts,
        ...(isCustom ? {} : { quantifier: listRule as CollectionQuantifier, match, attribute: attributeName || undefined }),
        allowEmpty: (allowEmpty && listRule !== 'some') || undefined,
      };
      result.assertion = {
        element,
        type: 'collection',
        expectedValue: isCustom ? undefined : expectedValue,
        expectedValueFrom: isCustom ? undefined : linked?.actionId,
        collection: details,
        ...custom,
      };
    } else if (isCustom) {
      result.assertion = { element, type: 'custom', ...custom };
    } else {
      result.assertion = {
        element,
        type: assertionType,
        expectedValue: needsValue ? expectedValue : undefined,
        expectedValueFrom: needsValue ? linked?.actionId : undefined,
      };
    }
    onSave(result);
  };

  const pickButton = (forTarget: PickTarget, replace = false) => {
    const picking = pickerTarget === 'element';
    const label = picking ? 'Cancel element pick' : replace ? 'Pick again'
      : forTarget === 'collection' ? 'Pick One Item of the List' : 'Pick Element on Page';
    const onClick = picking ? onCancelPick : () => startPick(forTarget);
    return replace ? (
      <button type="button" data-qa="pick-different-element-btn" className={linkClass} onClick={onClick}>
        {label}
      </button>
    ) : (
      <Button data-qa="pick-element-btn" variant="outline" className="w-full justify-center" onClick={onClick}>
        {label}
      </Button>
    );
  };

  const pickingContainer = pickerTarget === 'container';
  const onContainerClick = pickingContainer ? onCancelPick : onPickContainer;

  const customRuleField = (
    <div className="space-y-1.5">
      <textarea
        id="qa-custom-rule-input"
        data-qa="custom-rule-input"
        aria-label="What to check, in words"
        ref={ruleRef}
        className={`${textareaClass} min-h-14`}
        value={customRule}
        onChange={e => setCustomRule(e.target.value)}
        placeholder={target === 'collection'
          ? 'What every item must do, e.g., sorted by price, lowest first'
          : 'What to check on the element, e.g., shows a date as DD.MM.YYYY'}
      />
      <p data-qa="custom-rule-hint" className="text-xs text-muted-foreground">
        AI checks this on the {target === 'collection' ? 'list' : 'element'} you picked.
      </p>
      {vault.length > 0 && (
        <div data-qa="rule-vault-values" className="flex flex-wrap gap-1">
          {vault.map(v => (
            <button
              key={v.actionId}
              type="button"
              data-qa="rule-vault-value"
              title={`Insert {${v.name}}: ${v.value}`}
              onClick={() => insertRuleValue(v)}
              className="max-w-full truncate rounded-full border border-border px-2 py-0.5 text-xs text-muted-foreground hover:text-foreground"
            >
              + {v.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );

  return (
    <Dialog open={true} onClose={onCancel}>
      <DialogContent id="qa-expected-result-modal" data-qa="expected-result-modal" className="max-w-md">
        <DialogHeader>
          <DialogTitle data-qa="expected-result-title">{title || 'Add Expected Result'}</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <div role="tablist" data-qa="assertion-target" className="grid grid-cols-3 gap-1 rounded-md bg-secondary p-0.5">
            {targets.map(t => (
              <button
                key={t.value}
                type="button"
                role="tab"
                aria-selected={target === t.value}
                data-qa={`assertion-target-${t.value}`}
                onClick={() => chooseTarget(t.value)}
                className={`rounded px-2 py-1 text-xs ${
                  target === t.value ? 'bg-background font-medium text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="space-y-1.5">
            <Label data-qa="expected-result-description-label" htmlFor="qa-expected-result-description">
              Expected result
            </Label>
            <textarea
              id="qa-expected-result-description"
              data-qa="expected-result-description"
              className={`${textareaClass} min-h-14`}
              value={description}
              onChange={e => setDescription(e.target.value)}
              placeholder={isCustom ? 'Optional: your words below are used when empty' : descriptionPlaceholders[target]}
              autoFocus
            />
          </div>

          {(target === 'element' || target === 'collection') && (pendingContainer || onPickContainer) && (
            <div className="space-y-1.5">
              <Label data-qa="container-assertion-label">
                Container (optional{target === 'collection' ? ': only items inside it count' : ''})
              </Label>
              {pendingContainer ? (
                <div data-qa="picked-container-info" className="flex items-center gap-2 rounded-md border border-amber-300 bg-secondary px-3 py-2">
                  <Container className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                  <span className="min-w-0 flex-1 truncate text-sm text-foreground">{containerText(pendingContainer)}</span>
                  {onPickContainer && (
                    <button type="button" data-qa="pick-different-container-btn" className={linkClass} onClick={onContainerClick}>
                      {pickingContainer ? 'Cancel container pick' : 'Pick again'}
                    </button>
                  )}
                  {onClearContainer && (
                    <button type="button" data-qa="clear-container-btn" className={linkClass} onClick={onClearContainer}>Clear</button>
                  )}
                </div>
              ) : (
                <Button data-qa="pick-container-btn" variant="outline" className="w-full justify-center" onClick={onContainerClick}>
                  <Container className="mr-1 h-3.5 w-3.5" />
                  {pickingContainer ? 'Cancel container pick' : 'Pick Container on Page'}
                </Button>
              )}
            </div>
          )}

          {target === 'element' && (
            <>
              <div className="space-y-1.5">
                <Label data-qa="element-assertion-label">Element</Label>
                {pick ? (
                  <div data-qa="picked-element-info" className="flex items-center gap-2 rounded-md border border-green-500 bg-secondary px-3 py-2">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm text-foreground">
                        &lt;{pick.elementInfo.tagName}&gt;
                        {pick.elementInfo.innerText ? ` "${pick.elementInfo.innerText.slice(0, 40)}"` : ''}
                      </div>
                      <div className="truncate font-mono text-xs text-muted-foreground">{pick.selectors.primary.value}</div>
                    </div>
                    {pickButton('element', true)}
                  </div>
                ) : pickButton('element')}
              </div>

              {pick && (
                <div className="space-y-1.5">
                  <Label data-qa="assertion-type-label" htmlFor="qa-assertion-type-select">Check</Label>
                  <select
                    id="qa-assertion-type-select"
                    data-qa="assertion-type-select"
                    className={selectClass}
                    value={assertionType}
                    onChange={e => {
                      const next = e.target.value as AssertionType;
                      setAssertionType(next);
                      if (pickedElement && next.startsWith('value_') !== assertionType.startsWith('value_')) {
                        prefillExpectedValue(pickedElement, next);
                      }
                    }}
                  >
                    {elementAssertionTypes.map(at => <option key={at.value} value={at.value}>{at.label}</option>)}
                  </select>
                  {needsValue && (
                    <ValueField value={expectedValue} onChange={setExpectedValue} vault={vault} linked={linked} onLink={linkValue}
                                placeholder={assertionType.startsWith('value_') ? 'Expected field value…' : 'Expected text…'} />
                  )}
                  {isCustom && customRuleField}
                </div>
              )}
            </>
          )}

          {target === 'collection' && (
            <>
              <div className="space-y-1.5">
                <Label data-qa="element-assertion-label">Items</Label>
                {pick ? (
                  <div data-qa="picked-element-info" className="space-y-1 rounded-md border border-green-500 bg-secondary px-3 py-2">
                    <div className="flex items-center gap-2">
                      <List className="h-3.5 w-3.5 shrink-0 text-green-600" />
                      <span data-qa="collection-count" className="shrink-0 text-sm font-medium text-foreground">
                        {collection && collection.count >= 0 ? `${collection.count} item${collection.count === 1 ? '' : 's'}` : 'Items not counted'}
                      </span>
                      {collection?.pageCount !== undefined && (
                        <span data-qa="collection-page-count" className="shrink-0 text-xs text-muted-foreground">
                          of {collection.pageCount} on the page
                        </span>
                      )}
                      {!!collection?.itemTexts?.length && (
                        <span data-qa="collection-item-texts" className="min-w-0 truncate text-xs text-muted-foreground" title={collection.itemTexts.join('\n')}>
                          {collection.itemTexts.slice(0, 3).map(t => `“${t.slice(0, 60)}”`).join(', ')}
                        </span>
                      )}
                    </div>
                    {collection?.pickedOutside && (
                      <p data-qa="collection-outside-warning" className="text-xs text-amber-700">
                        The picked item is outside the container. Pick an item inside it, or clear the container.
                      </p>
                    )}
                    {collection?.count === 1 && (
                      <p data-qa="collection-single-warning" className="text-xs text-amber-700">
                        Only the picked item matched. Pick an item that repeats.
                      </p>
                    )}
                    {pickButton('collection', true)}
                    {checkError && <p data-qa="collection-check-error" className="text-xs text-red-600">{checkError}</p>}
                  </div>
                ) : pickButton('collection')}
              </div>

              {pick && (
                <div className="space-y-1.5">
                  <Label data-qa="collection-check-label">Rule</Label>
                  <div className={listRule === 'custom' ? '' : 'grid grid-cols-2 gap-2'}>
                    <select
                      data-qa="collection-quantifier-select"
                      aria-label="How many items"
                      className={selectClass}
                      value={listRule}
                      onChange={e => setListRule(e.target.value as ListRule)}
                    >
                      {quantifiers.map(q => <option key={q} value={q}>{collectionQuantifierLabels[q]}</option>)}
                      <option value="custom">Describe in words…</option>
                    </select>
                    {listRule !== 'custom' && (
                      <select
                        data-qa="collection-match-select"
                        aria-label="What each item must do"
                        className={selectClass}
                        value={match}
                        onChange={e => setMatch(e.target.value as CollectionMatch)}
                      >
                        {matches.map(m => <option key={m} value={m}>{collectionMatchLabels[m]}</option>)}
                      </select>
                    )}
                  </div>
                  {listRule === 'custom' ? customRuleField : (
                    <>
                      <div role="tablist" aria-label="What to compare" data-qa="collection-read" className="grid grid-cols-2 gap-1 rounded-md bg-secondary p-0.5">
                        {(['text', 'attribute'] as const).map(read => (
                          <button
                            key={read}
                            type="button"
                            role="tab"
                            aria-selected={readAttribute === (read === 'attribute')}
                            data-qa={`collection-read-${read}`}
                            onClick={() => setReadAttribute(read === 'attribute')}
                            className={`rounded px-2 py-1 text-xs ${
                              readAttribute === (read === 'attribute') ? 'bg-background font-medium text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
                          >
                            {read === 'text' ? 'Text' : 'Attribute'}
                          </button>
                        ))}
                      </div>
                      {readAttribute ? (
                        <div className="flex items-start gap-1.5">
                          <Input
                            data-qa="collection-attribute-input"
                            aria-label="Attribute name"
                            className="w-28 shrink-0"
                            list="qa-collection-attribute-names"
                            value={attribute}
                            onChange={e => setAttribute(e.target.value)}
                            placeholder="href, class…"
                          />
                          <datalist id="qa-collection-attribute-names">
                            {sampleAttributes.map(name => <option key={name} value={name} />)}
                          </datalist>
                          <span className="pt-1.5 text-muted-foreground">:</span>
                          <div className="min-w-0 flex-1">
                            <ValueField value={expectedValue} onChange={setExpectedValue} vault={vault} linked={linked} onLink={linkValue}
                                        suggestions={valueSuggestions}
                                        placeholder={readAttribute ? 'Expected attribute value…' : 'Expected text…'} />
                          </div>
                        </div>
                      ) : (
                        <ValueField value={expectedValue} onChange={setExpectedValue} vault={vault} linked={linked} onLink={linkValue}
                                    suggestions={valueSuggestions}
                                    placeholder={readAttribute ? 'Expected attribute value…' : 'Expected text…'} />
                      )}
                    </>
                  )}
                  {/* "At least one item" never passes with no items, so the choice is off for it */}
                  <div className="flex items-center justify-between gap-2">
                    <label className={`flex items-center gap-2 text-xs text-muted-foreground ${listRule === 'some' ? 'opacity-50' : ''}`}>
                      <Checkbox
                        data-qa="collection-allow-empty"
                        checked={allowEmpty && listRule !== 'some'}
                        disabled={listRule === 'some'}
                        onCheckedChange={setAllowEmpty}
                      />
                      Also pass when there are no items
                    </label>
                    <span tabIndex={0} aria-label={allowEmptyHint} data-qa="collection-allow-empty-hint"
                          className="group relative text-muted-foreground hover:text-foreground focus:text-foreground focus:outline-hidden">
                      <Info className="h-3.5 w-3.5" />
                      <span role="tooltip"
                            className="pointer-events-none absolute bottom-full right-0 z-10 mb-1 hidden w-64 rounded-md border border-border bg-popover p-2 text-xs text-foreground shadow-md group-hover:block group-focus:block">
                        {allowEmptyHint}
                      </span>
                    </span>
                  </div>
                </div>
              )}
            </>
          )}

          {target === 'page' && (
            <div className="space-y-1.5">
              <Label data-qa="page-check-label">Check</Label>
              <div className="grid grid-cols-2 gap-2">
                <select
                  data-qa="page-property-select"
                  aria-label="What to check"
                  className={selectClass}
                  value={pageProperty}
                  onChange={e => choosePageProperty(e.target.value as PageCheckProperty)}
                >
                  {pageProperties.map(p => <option key={p} value={p}>{pagePropertyLabels[p]}</option>)}
                </select>
                <select
                  data-qa="page-match-select"
                  aria-label="How to compare"
                  className={selectClass}
                  value={pageMatch}
                  onChange={e => setPageMatch(e.target.value as PageCheckMatch)}
                >
                  {pageMatches.map(m => <option key={m} value={m}>{pageMatchLabels[m]}</option>)}
                </select>
              </div>
              <ValueField value={expectedValue} onChange={setExpectedValue} vault={vault} linked={linked} onLink={linkValue}
                          placeholder={pageProperty === 'url' ? '/orders/42' : 'Orders | Shop'} />
              {pageValueNow(pageProperty) && pageValueNow(pageProperty) !== expectedValue && (
                <button type="button" data-qa="page-value-now" className={`${linkClass} block max-w-full truncate text-left`}
                        title={pageValueNow(pageProperty)} onClick={() => setExpectedValue(pageValueNow(pageProperty))}>
                  Now: {pageValueNow(pageProperty)}
                </button>
              )}
              {pageProperty === 'url' && (
                <p className="text-xs text-muted-foreground">The path, without the site: the test passes on any environment.</p>
              )}
            </div>
          )}

          {!initial && initialResult && (
            <p data-qa="no-check-hint" className="text-xs text-amber-700">
              This expected result checks nothing yet. Pick what to check, or make it a Manual step if a person has to check it.
            </p>
          )}
        </div>

        <DialogFooter>
          <Button data-qa="expected-result-cancel-btn" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
          <Button data-qa="expected-result-save-btn" onClick={handleSave} disabled={!canSave}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
