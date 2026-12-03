/**
 * What's new on the start screen. Rewrite it for a release users should know about (with the changelog);
 * leave it alone for the others.
 */
export const RELEASE_NOTE: {
  /** Oldest version first. */
  changes: { version: string; items: string[] }[];
  /** What the user has to do to get all of it, when there is something to do. */
  action?: { text: string; command: string };
} = {
  changes: [
    {
      version: '1.2.0',
      items: [
        'Check a list: at least one item or every item, by text or attribute.',
        'Check the page URL or title, or the value of a field.',
        'Describe a check in words, and the AI that writes the test does it.',
      ],
    },
    {
      version: '1.2.1',
      items: [
        'Pick and check elements inside web components (shadow DOM).',
        'Clicks on icon buttons and slotted buttons get the right element and name.',
        'Web components work as containers and list items.',
      ],
    },
  ],
  action: {
    text: 'Using /generate-autotest? Update the setup skill in your test repository, then run /stepstocase-setup again. It rewrites the generator, so commit your own changes to it first.',
    command: 'npx skills update stepstocase-setup',
  },
};

export const CHANGELOG_URL = 'https://github.com/eotsevych/steps-to-case/blob/main/CHANGELOG.md';
