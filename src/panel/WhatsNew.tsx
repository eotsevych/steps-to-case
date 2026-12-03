import React, { useState } from 'react';
import { Check, ChevronDown, Copy } from 'lucide-react';
import { Button } from './components/ui/button';
import { CHANGELOG_URL, RELEASE_NOTE } from '../lib/releaseNote';

/** The release note on the start screen, collapsed until the user opens it. */
export function WhatsNew() {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const { changes, action } = RELEASE_NOTE;

  const handleCopy = async (command: string) => {
    await navigator.clipboard.writeText(command);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <section data-qa="whats-new" className="rounded-md border border-border bg-secondary text-xs text-foreground">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls="whats-new-body"
        data-qa="whats-new-toggle"
        className="flex w-full items-center justify-between rounded-md p-3 text-sm font-semibold"
      >
        What's new
        <ChevronDown className={`w-4 h-4 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      <div id="whats-new-body" data-qa="whats-new-body" hidden={!open} className="space-y-2 px-3 pb-3">
        {changes.map(({ version, items }) => (
          <div key={version} className="space-y-1">
            <h3 className="font-semibold">{version}</h3>
            <ul className="list-disc space-y-1 pl-4">
              {items.map(item => <li key={item}>{item}</li>)}
            </ul>
          </div>
        ))}
        {action && (
          <div className="space-y-2 border-t border-border pt-2">
            <p>{action.text}</p>
            <div className="flex items-center gap-2 rounded border border-border bg-background py-1 pl-2 pr-1">
              <code className="flex-1 break-words">{action.command}</code>
              <Button
                variant="ghost"
                size="icon"
                className="shrink-0"
                onClick={() => { void handleCopy(action.command); }}
                title={copied ? 'Copied' : 'Copy command'}
                aria-label={copied ? 'Copied' : 'Copy command'}
                data-qa="whats-new-copy"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              </Button>
            </div>
          </div>
        )}
        <a href={CHANGELOG_URL} target="_blank" rel="noopener noreferrer" className="inline-block underline">
          All changes
        </a>
      </div>
    </section>
  );
}
