/** Links shared by the nav and the footer. Plain JS so node --test can import it. */

// Every program is in the footer; `nav: false` keeps one out of the nav.
const PROGRAMS = [
  { label: 'buildspace', href: '/buildspace/' },
  { label: 'buildHER', href: '/buildher/' },
  { label: 'launchpad', href: '/launchpad/', nav: false },
  { label: 'saturdays', href: '/saturdays/' },
];
const ABOUT = { label: 'about us', href: '/about-us/' };
const JOIN = { label: 'join', href: '/join/' };
const JOURNAL = { label: 'journal', href: '/journal/' };
// The giving month page is the sponsors page in the nav.
const SPONSORS = { label: 'sponsors', href: '/giving-month/' };

/** `journal` is whether the journal has any entries; without them nothing links to it. */
export function navigation(_now = new Date(), { journal = false } = {}) {
  return {
    links: [...PROGRAMS.filter(({ nav = true }) => nav), ABOUT, SPONSORS],
    /** The highlighted last item of the nav. */
    highlight: JOIN,
    footer: {
      programs: PROGRAMS,
      cseed: [ABOUT, JOIN, ...(journal ? [JOURNAL] : []), SPONSORS],
    },
  };
}
