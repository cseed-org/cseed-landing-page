/** Links shared by the nav and the footer. Plain JS so node --test can import it. */

// Last day giving month is in the nav, Pacific time. The site rebuilds daily, so the first
// build after this date moves the link to the footer.
export const GIVING_MONTH_ENDS = '2027-03-31';

// Adding a program here puts it in both the nav and the footer.
const PROGRAMS = [
  { label: 'buildspace', href: '/buildspace/' },
  { label: 'buildHER', href: '/buildher/' },
  { label: 'launchpad', href: '/launchpad/' },
  { label: 'saturdays', href: '/saturdays/' },
];
const ABOUT = { label: 'about us', href: '/about-us/' };
const JOIN = { label: 'join', href: '/join/' };
const JOURNAL = { label: 'journal', href: '/journal/' };
const GIVING_MONTH = { label: 'giving month', href: '/giving-month/' };

export function isGivingMonth(now = new Date()) {
  // en-CA formats as YYYY-MM-DD, which compares correctly as text.
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(now);
  return today <= GIVING_MONTH_ENDS;
}

/** `journal` is whether the journal has any entries; without them nothing links to it. */
export function navigation(now = new Date(), { journal = false } = {}) {
  const giving = isGivingMonth(now);
  return {
    links: [...PROGRAMS, ABOUT, JOIN],
    /** The highlighted last item of the nav, or null once giving month is over. */
    highlight: giving ? GIVING_MONTH : null,
    footer: {
      programs: PROGRAMS,
      cseed: [
        ABOUT,
        JOIN,
        ...(journal ? [JOURNAL] : []),
        ...(giving ? [] : [GIVING_MONTH]),
        { label: 'sponsors', href: '/#sponsors' },
      ],
    },
  };
}
