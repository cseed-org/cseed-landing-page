import type { EntryDraft } from './entries.ts';
import type { JournalImage } from './markdown.ts';

/* Shown only when Notion is not configured in development or CI, so the pages can be worked
   on without credentials. Every entry says it is a sample. The bodies are in the same format
   Notion returns, and go through the same renderer. */

const photo = (name: string, width: number, height: number): JournalImage => ({
  src: `/images/${name}.webp`,
  width,
  height,
});
/** Sample image addresses, and the site images they stand for. */
export const SAMPLE_IMAGES: Record<string, JournalImage> = {
  'sample:community': photo('community-wide', 2688, 1288),
  'sample:saturdays': photo('saturdays', 2200, 1060),
  'sample:hero': photo('hero', 1541, 1021),
  'sample:workshop': photo('buildspace/what-community', 1200, 800),
  'sample:showcase': photo('buildspace/what-showcase', 1200, 800),
};

const opinion = `This is sample writing, here to show how a real entry will read. Most projects stall before anyone sees them. The plan keeps growing, and the part that might fail stays untested.

Try it the other way around. Build the riskiest piece <i>badly</i>, this week, and put it in front of one person.

![A photo between two paragraphs, with its caption.](sample:showcase)

## show it before you like it

![polaroid: week two, still ugly](sample:workshop)

You will want to wait until it looks right. By then you will have made a dozen choices nobody asked for, and changing them will hurt.

A rough version gets better feedback too. People are honest about something that is <b>clearly unfinished</b>.

> People are honest about something that is clearly unfinished.

<columns>
<column>
![Two photos side by side.](sample:community)
</column>
<column>
![They stack on phones.](sample:hero)
</column>
</columns>

<callout icon="💡" color="yellow_bg">
A callout, for a note that sits outside the text. It can hold a [link](/saturdays/).
</callout>

- fix the one thing that got in their way
- show it again
`;

const talk = `This is sample writing, here to show how notes from a talk will read. The speaker opened with the projects that went nowhere, and spent longer on those than on the one that worked.

![A photo from the event, with its caption.](sample:community)

## pick a problem you can visit

![polaroid: questions after](sample:hero)

The advice was to choose something close enough to watch in person. If you can sit next to the problem for an afternoon, you will learn more than a survey can tell you.

> Keep the first version small enough to throw away.

The last question from the room was about knowing when to stop. The answer was to decide the date before you start.
`;

const sample = (
  entry: Pick<EntryDraft, 'slug' | 'title' | 'type' | 'date' | 'topics' | 'summary'> &
    Partial<EntryDraft>,
): EntryDraft => ({
  id: entry.slug,
  featured: false,
  author: { name: 'Sample Officer', role: 'officer role' },
  ...entry,
  title: `sample: ${entry.title}`,
  summary: `Sample entry. ${entry.summary}`,
});

export const SAMPLE_ENTRIES: { draft: EntryDraft; markdown: string }[] = [
  {
    draft: sample({
      slug: 'sample-finish-the-ugly-version-first',
      title: 'finish the ugly version first',
      type: 'opinion',
      date: '2026-12-18',
      topics: ['building'],
      summary: 'A rough thing that works will teach you more than a polished plan.',
      coverUrl: 'sample:showcase',
      featured: true,
    }),
    markdown: opinion,
  },
  {
    draft: sample({
      slug: 'sample-what-to-build-when-nobody-is-asking',
      title: 'what to build when nobody is asking',
      type: 'talk notes',
      date: '2026-12-11',
      topics: ['startups', 'building'],
      summary: 'Notes on picking a first project with no users and no deadline.',
      coverUrl: 'sample:community',
      talk: { speaker: 'Sample Speaker', event: 'sample event', date: '2026-12-09' },
    }),
    markdown: talk,
  },
  {
    draft: sample({
      slug: 'sample-designing-for-exactly-one-person',
      title: 'designing for exactly one person',
      type: 'opinion',
      date: '2026-12-04',
      topics: ['design'],
      summary: 'Skip the persona. Pick a friend and make something they would use.',
    }),
    markdown: 'This sample entry has no cover and no photos, to show the text-only treatment.',
  },
  {
    draft: sample({
      slug: 'sample-how-to-ask-someone-to-mentor-you',
      title: 'how to ask someone to mentor you',
      type: 'talk notes',
      date: '2026-11-20',
      topics: ['careers'],
      summary: 'Ask a small question first. The rest tends to follow.',
      coverUrl: 'sample:saturdays',
      talk: { speaker: 'Sample Speaker', event: 'sample event', date: '2026-11-18' },
    }),
    markdown: talk,
  },
];
