import type { EntryDraft, EntryType } from './entries.ts';
import type { JournalImage } from './markdown.ts';

/* Shown only when Notion is not configured in development or CI, so the pages can be worked
   on without credentials. Every address starts with "sample-", every author is a sample, and
   the pages say so (`samples` in ../journal.ts). The bodies are in the format Notion returns
   and go through the same renderer. */

const photo = (name: string, width: number, height: number): JournalImage => ({
  src: `/images/${name}.webp`,
  width,
  height,
});
/** Sample image addresses, and the site images they stand for. */
export const SAMPLE_IMAGES: Record<string, JournalImage> = {
  'sample:builders': photo('giving-week/builders', 1600, 1066),
  'sample:cohort': photo('buildspace/endless', 1800, 1200),
  'sample:community': photo('community-wide', 2106, 1009),
  'sample:event': photo('giving-week/event', 1600, 1066),
  'sample:hardware': photo('giving-week/hardware', 1600, 1066),
  'sample:hero': photo('hero', 1541, 1021),
  'sample:launchpad': photo('buildher/launchpad', 1100, 850),
  'sample:showcase': photo('buildspace/what-showcase', 1200, 800),
  'sample:workshop': photo('buildspace/what-community', 1200, 800),
};

const pair = `<columns>
<column>
![Two photos share one frame and fade between them.](sample:workshop)
</column>
<column>
![The second photo, with its own caption.](sample:community)
</column>
</columns>`;

const BODIES = {
  opinion: `This is sample writing, here to show how a real entry will read. Most projects stall before anyone sees them. The plan keeps growing, the first screen gets redrawn, and the part that might fail stays untested.

Try it the other way around. Build the riskiest piece <i>badly</i>, this week, and put it in front of one person.

![A photo between two paragraphs, with its caption.](sample:launchpad)

## Show it before you like it

You will want to wait until it looks right. By then you will have made a dozen choices nobody asked for, and changing them will hurt.

A rough version gets better feedback too. People are honest about something that is <b>clearly unfinished</b>, and they start suggesting instead of judging.

> People are honest about something that is clearly unfinished.

${pair}

<callout icon="💡" color="yellow_bg">
A callout, for a note that sits outside the text. It can hold a [link](/saturdays/).
</callout>

- fix the one thing that got in their way
- show it again
`,
  talk: `This is sample writing, here to show how notes from a talk will read. The speaker opened with the projects that went nowhere, and spent longer on those than on the one that worked.

![A photo from the event, with its caption.](sample:event)

## Pick a problem you can visit

The advice was to choose something close enough to watch in person. If you can sit next to the problem for an afternoon, you will learn more than a survey can tell you.

${pair}

The last question from the room was about knowing when to stop. The answer was to decide the date before you start.
`,
  statement: `This is sample writing, here to show how a statement will read. It is written in the voice of the organization, and it opens with the position itself.

The next paragraph gives the background: what happened, who it affects, and when it was first discussed.

## What we are doing

This part names each step, who is responsible for it, and the date it will be done.
`,
  short: 'This is sample writing, here to show an entry with only a few words and no pictures.',
};

type Sample = [
  title: string,
  type: EntryType,
  topic: string,
  date: string,
  image: string,
  summary: string,
  body: keyof typeof BODIES,
];
/** Newest first. An empty topic or image is left out, as in a real entry without one. */
const SAMPLES: Sample[] = [
  [
    'Finish the ugly version first',
    'Opinion',
    'Building',
    '2026-12-18',
    'hardware',
    'A rough thing that works will teach you more than a polished plan.',
    'opinion',
  ],
  [
    'A sample statement from cseed',
    'Statement',
    '',
    '2026-12-14',
    'builders',
    'What a formal statement looks like in the journal.',
    'statement',
  ],
  [
    'What to build when nobody is asking',
    'Talk notes',
    'Startups',
    '2026-12-11',
    'cohort',
    'Notes from a founder on picking a first project with no users and no deadline.',
    'talk',
  ],
  [
    'Designing for exactly one person',
    'Opinion',
    'Design',
    '2026-12-04',
    'showcase',
    'Skip the persona. Pick a friend and make something they would use.',
    'short',
  ],
  [
    'How to ask someone to mentor you',
    'Talk notes',
    'Careers',
    '2026-11-20',
    'workshop',
    'Ask a small question first. The rest tends to follow.',
    'talk',
  ],
  [
    'Your side project needs a demo date',
    'Opinion',
    'Building',
    '2026-11-13',
    '',
    'A date on the calendar does what motivation will not.',
    'short',
  ],
  [
    'You can start without a cofounder',
    'Opinion',
    'Startups',
    '2026-10-30',
    'hero',
    'Build the first piece alone and let people find you through it.',
    'short',
  ],
  [
    'A second sample statement',
    'Statement',
    '',
    '2026-10-23',
    '',
    'A shorter one, without a picture.',
    'statement',
  ],
  [
    'Hardware is mostly waiting',
    'Talk notes',
    'Hardware',
    '2026-10-16',
    'launchpad',
    'What one engineer learned from parts that shipped late.',
    'talk',
  ],
  [
    'The case for very small teams',
    'Opinion',
    'Startups',
    '2026-10-09',
    'event',
    'Two people who talk every day beat five who meet on Sundays.',
    'short',
  ],
  [
    'How a portfolio actually gets read',
    'Talk notes',
    'Careers',
    '2026-10-02',
    'community',
    'A recruiter walked us through the first thirty seconds.',
    'talk',
  ],
  [
    'Write down what broke',
    'Opinion',
    'Hardware',
    '2026-09-25',
    '',
    'A short failure log is the most useful file in the project.',
    'short',
  ],
];

export const SAMPLE_ENTRIES: { draft: EntryDraft; markdown: string }[] = SAMPLES.map(
  ([title, type, topic, date, image, summary, body], index) => {
    const slug = `sample-${title.toLowerCase().replaceAll(' ', '-')}`;
    return {
      draft: {
        id: slug,
        slug,
        title,
        type,
        date,
        topics: topic ? [topic] : [],
        summary,
        featured: index === 0,
        author: type === 'Statement' ? undefined : { name: 'Sample Officer', role: 'Officer role' },
        coverUrl: image ? `sample:${image}` : undefined,
        talk:
          type === 'Talk notes'
            ? {
                speaker: 'Sample Speaker',
                event: 'Sample event',
                // Two days before the notes.
                date: new Date(Date.parse(date) - 2 * 86_400_000).toISOString().slice(0, 10),
                // The older talks have none, to show the opener without it.
                quote: index < 6 ? 'Keep the first version small enough to throw away.' : undefined,
              }
            : undefined,
        signedBy: type === 'Statement' ? 'The cseed officer team' : undefined,
      },
      markdown: BODIES[body],
    };
  },
);
