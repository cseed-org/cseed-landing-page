import { getJournal } from './journal';

/** Shared by page metadata, sitemap, and the optional AI reading guide. */
export const SITE_URL = 'https://cseed.co';
export const ORGANIZATION_DESCRIPTION =
  'cseed is a community of builders at the University of Washington and across Seattle, helping students explore projects, creativity, and entrepreneurship.';

export const SOCIAL_PROFILES = [
  'https://www.instagram.com/cseeduw/',
  'https://www.linkedin.com/company/cseeduw/',
  'https://github.com/cseed-org',
];

/** The photo a page's link preview is cut from, at build time, by images/social/[card].jpg.ts. */
interface SocialCard {
  /** A site image path: one in public/, or a journal image. */
  source: string;
  alt: string;
}

export const DEFAULT_SOCIAL_CARD: SocialCard = {
  source: '/images/community-wide.webp',
  alt: 'cseed members posing together on a waterfront deck in Seattle',
};

interface PageSEO {
  title: string;
  description: string;
  label: string;
  /** Important images actually displayed on this page, for image search discovery. */
  images?: string[];
  type?: 'AboutPage' | 'WebPage';
  /** Link-preview photo. Defaults to the entry's cover, then DEFAULT_SOCIAL_CARD. */
  card?: SocialCard;
  /** Journal entries only. */
  article?: {
    headline: string;
    date: string;
    author?: string;
    /** Written by cseed itself. */
    statement?: boolean;
    image?: string;
  };
}

export const SEO_PAGES: Record<string, PageSEO> = {
  '/': {
    title: 'cseed',
    description:
      'Find your community of builders at the University of Washington and across Seattle. Explore cseed programs, build your ideas, and become a member.',
    label: 'Home',
    images: ['/images/hero.webp', '/images/community-wide.webp'],
  },
  '/about-us/': {
    title: 'cseed | about us',
    description:
      'Meet the cseed team and advisors: a welcoming community at UW and across Seattle, helping engineers, designers, and creators turn ideas into reality.',
    label: 'About us',
    images: [
      '/images/buildspace.webp',
      '/images/buildher/matcha1.webp',
      '/images/buildspace/endless.webp',
      '/images/giving-week/builders.webp',
    ],
    type: 'AboutPage',
  },
  '/buildspace/': {
    title: 'cseed | buildspace',
    description:
      'Build a passion project with cseed buildspace. Find community, mentorship, and weekly accountability, then showcase what you create after six weeks.',
    label: 'buildspace',
    card: {
      source: '/images/buildspace.webp',
      alt: 'A buildspace cohort making the c hand sign together',
    },
    images: [
      '/images/buildspace.webp',
      '/images/buildspace/endless.webp',
      '/images/buildspace/what-community.webp',
      '/images/buildspace/what-showcase.webp',
    ],
  },
  '/buildher/': {
    title: 'cseed | buildher',
    description:
      'Explore entrepreneurship with buildher: an inclusive cseed community for women and non-binary students, with workshops, mentorship, and a six-week cohort.',
    label: 'buildher',
    card: {
      source: '/images/buildher-wide.webp',
      alt: 'buildHER members making pipe-cleaner crafts at a workshop table',
    },
    images: [
      '/images/buildher/community.webp',
      '/images/buildher/launchpad.webp',
      '/images/buildher/mentors.webp',
    ],
  },
  '/launchpad/': {
    title: 'cseed | launchpad',
    description:
      'Join launchpad, buildHER’s six-week cohort for women and non-binary builders at cseed. It runs every winter quarter, for personal projects and startups.',
    label: 'launchpad',
    card: {
      source: '/images/buildher/launchpad5.webp',
      alt: 'Two builders smiling over a laptop at launchpad cohort 0',
    },
    images: ['/images/buildher/launchpad5.webp', '/images/buildher/launchpad2.webp'],
  },
  '/saturdays/': {
    title: 'cseed | saturdays',
    description:
      'Bring your laptop and ideas to saturdays, cseed’s weekly build session. Members can work on a project or find one with the community. No cohort required.',
    label: 'saturdays',
    card: {
      source: '/images/saturdays/photos/work-session.jpg',
      alt: 'A packed Saturday work session',
    },
  },
  '/join/': {
    title: 'cseed | join',
    description:
      'Apply to join cseed, a community for University of Washington student builders. Open to all majors at UW Seattle, Bothell, and Tacoma. Build with us.',
    label: 'Join cseed',
  },
  '/giving-month/': {
    title: 'cseed | giving month',
    description:
      'Become a Friend of cseed this giving month. Help Seattle student builders with tools, programs, and mentorship. Give by Zelle, ACH transfer, or check.',
    label: 'Give',
    card: {
      source: '/images/giving-week/event.webp',
      alt: 'A packed room of cseed members at a general event',
    },
    images: [
      '/images/giving-week/event.webp',
      '/images/giving-week/builders.webp',
      '/images/giving-week/hardware.webp',
    ],
  },
  '/code-of-conduct/': {
    title: 'cseed | code of conduct',
    description:
      'Read the cseed member code of conduct and learn the expectations for participating in our community of builders, programs, and events.',
    label: 'Member code of conduct',
  },
  '/mit-license/': {
    title: 'cseed | mit license',
    description:
      'Read the MIT license for the cseed website template code, including the frontend, backend, styles, and scripts you can reuse for your own community site.',
    label: 'Code license',
  },
  '/content-notice/': {
    title: 'cseed | content notice',
    description:
      'The cseed website copy, photographs, logos, and branding are all rights reserved. See which materials are excluded from the MIT license and how to reuse the template.',
    label: 'Content and brand rights',
  },
};

/** Every public page: the ones above, then the journal's once it has entries. */
export async function publicPages(): Promise<Record<string, PageSEO>> {
  const { entries } = await getJournal();
  if (!entries.length) return SEO_PAGES;
  return {
    ...SEO_PAGES,
    '/journal/': {
      title: 'cseed | journal',
      description:
        'Read the cseed journal: opinions from student builders in Seattle, notes from the founders and engineers who come to speak, and statements from cseed.',
      label: 'Journal',
    },
    ...Object.fromEntries(
      entries.map(({ slug, title, type, summary, date, author, cover }): [string, PageSEO] => [
        `/journal/${slug}/`,
        {
          title: `cseed | ${title}`,
          description: summary || `${title}: ${type.toLowerCase()} in the cseed journal.`,
          label: title,
          images: cover && [cover.src],
          article: {
            headline: title,
            date,
            author: author?.name,
            statement: type === 'Statement',
            image: cover?.src,
          },
        },
      ]),
    ),
  };
}

/** A page's link-preview card: a 1200x630 JPEG every major platform renders. */
export function socialCard(path: string, page?: PageSEO): SocialCard & { image: string } {
  const card =
    page?.card ??
    (page?.article?.image
      ? { source: page.article.image, alt: page.article.headline }
      : DEFAULT_SOCIAL_CARD);
  const name = page && path !== '/' ? path.slice(1, -1).replaceAll('/', '-') : 'home';
  return { ...card, image: `/images/social/${name}.jpg` };
}

export function canonicalPath(pathname: string): string {
  return pathname === '/' ? '/' : `${pathname.replace(/\/+$/, '')}/`;
}
