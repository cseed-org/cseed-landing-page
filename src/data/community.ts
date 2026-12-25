/*
 * The people on /about-us/.
 *
 * To add someone, copy a line and fill in what you know. Leave out anything you don't:
 * the page shows nothing in its place.
 *
 *   photo     a 720x900 .webp in public/images/team/, as photo('file-name')
 *   role      what they do, such as 'Project Lead'
 *   teams     one or more of TEAM_NAMES; these are the filters above the wall
 *   bio       one line in their own words, about 90 characters at most
 *   linkedin  the full https:// address of their profile
 *   x         the same, for X
 *
 * On the team wall, a card flips only when the person has both a role and a team.
 */
interface Person {
  name: string;
  role?: string;
  bio?: string;
  linkedin?: string;
  x?: string;
}

/** The filters above the team wall, in order. One with nobody in it is not shown. */
export const TEAM_NAMES = [
  'Leadership',
  'Core',
  'Design',
  'Storytelling',
  'Buildspace',
  'BuildHER',
  'Saturdays',
] as const;

export interface TeamMember extends Person {
  /** Required: the journal also uses it beside entries they write. */
  photo: string;
  teams?: (typeof TEAM_NAMES)[number][];
}

export interface Advisor extends Person {
  /** Without one, the page shows their initials. */
  photo?: string;
  /** Where they are from, in any words. */
  teams?: string[];
}

const photo = (file: string) => `/images/team/${file}.webp`;

// Leaders first; the wall keeps this order.
export const TEAM: TeamMember[] = [
  {
    name: 'Leonard Paya',
    photo: photo('leonard'),
    role: 'President',
    teams: ['Leadership'],
    linkedin: 'https://www.linkedin.com/in/lspaya/',
  },
  {
    name: 'Benya Vahdat',
    photo: photo('benya-vahdat'),
    role: 'President',
    teams: ['Leadership'],
    linkedin: 'https://www.linkedin.com/in/vbenya/',
  },
  {
    name: 'Angela Wu',
    photo: photo('angela-wu'),
    role: 'Vice President',
    teams: ['Core', 'BuildHER'],
    linkedin: 'https://www.linkedin.com/in/angela-s-wu/',
  },
  {
    name: 'Amy Lu',
    photo: photo('amy-lu'),
    role: 'Vice President',
    teams: ['Leadership', 'Buildspace'],
    linkedin: 'https://www.linkedin.com/in/amyluyx/',
  },
  {
    name: 'Shiloh Dhasan',
    photo: photo('shiloh-dhasan'),
    role: 'Co-Director',
    teams: ['Buildspace'],
    linkedin: 'https://www.linkedin.com/in/shiloh-dh/',
  },
  {
    name: 'Talal Kheiry',
    photo: photo('talal-kheiry'),
    role: 'Co-Director',
    teams: ['Buildspace'],
    linkedin: 'https://www.linkedin.com/in/talal-kheiry/',
  },
  {
    name: 'Angela Yang',
    photo: photo('angela-yang'),
    role: 'Director of Design',
    teams: ['Design'],
    linkedin: 'https://www.linkedin.com/in/angelaxy/',
  },
  {
    name: 'Aarav Gupta',
    photo: photo('aarav-gupta'),
    role: 'Operations Lead',
    teams: ['Core'],
    linkedin: 'https://www.linkedin.com/in/aarav-gupta-016055310/',
  },
  {
    name: 'Adam Esayas',
    photo: photo('adam-esayas'),
    role: 'Operations Lead',
    teams: ['Core'],
    linkedin: 'https://www.linkedin.com/in/adam-esayas-27b26b31b/',
  },
  {
    name: 'Avi Agola',
    photo: photo('avi-agola'),
    role: 'Special Projects',
    teams: ['Saturdays'],
    linkedin: 'https://www.linkedin.com/in/avi-agola/',
  },
  {
    name: 'Maia Womack',
    photo: photo('maia-womack'),
    role: 'Operations Lead',
    teams: ['Core'],
    linkedin: 'https://www.linkedin.com/in/maia-womack/',
  },
  {
    name: 'Maya Ma',
    photo: photo('maya-ma'),
    role: 'Special Projects',
    teams: ['Core', 'BuildHER', 'Buildspace'],
    linkedin: 'https://www.linkedin.com/in/yushang-ma/',
  },
  {
    name: 'Nel Alaimaleata',
    photo: photo('nel-alaimaleata'),
    role: 'Narrative Engineer',
    teams: ['Design', 'Storytelling'],
    linkedin: 'https://www.linkedin.com/in/ranelda/',
  },
  {
    name: 'Ria Kharade',
    photo: photo('ria-kharade'),
    role: 'Project Lead',
    teams: ['BuildHER'],
    linkedin: 'https://www.linkedin.com/in/riakharade/',
  },
  {
    name: 'Riley Fang',
    photo: photo('riley-fang'),
    role: 'Visual and Brand Designer',
    teams: ['Design'],
    linkedin: 'https://www.linkedin.com/in/rileyfang/',
  },
  {
    name: 'Shuhui Yang',
    photo: photo('shuhui-yang'),
    role: 'Community Lead',
    teams: ['BuildHER'],
    linkedin: 'https://www.linkedin.com/in/shuhuiyang-uofwa/',
  },
  {
    name: 'Sky Bisht',
    photo: photo('sky-bisht'),
    role: 'Special Projects',
    teams: ['Design', 'Core'],
    linkedin: 'https://www.linkedin.com/in/lakshitabisht/',
  },
  {
    name: 'Victoria Tchervenski',
    photo: photo('victoria-tchervenski'),
    role: 'Special Projects',
    teams: ['Buildspace', 'Saturdays', 'BuildHER'],
    linkedin: 'https://www.linkedin.com/in/victoria-tchervenski/',
  },
];

export const ADVISORS: { group: string; people: Advisor[] }[] = [
  {
    group: 'Faculty & staff',
    people: [
      {
        name: 'Kurtis Heimerl',
        role: 'Professor and Faculty Advisor',
        teams: ['Allen School'],
        linkedin: 'https://www.linkedin.com/in/kurtis-heimerl-8421aa58/',
      },
      {
        name: 'Kay Beck-Benton',
        role: 'Director of External Relations',
        teams: ['Allen School'],
        linkedin: 'https://www.linkedin.com/in/kay-beck-benton-435b86/',
      },
      {
        name: 'Linda Taing',
        role: 'Leader Development Specialist',
        teams: ['Allen School'],
        linkedin: 'https://www.linkedin.com/in/lindavt/',
      },
    ],
  },
  {
    group: 'Community advisors',
    people: [
      { name: 'Hawa Drammeh' },
      {
        name: 'Navneeth D',
        role: 'Advisor',
        teams: ['cseed leadership'],
        linkedin: 'https://www.linkedin.com/in/navneethd/',
      },
      { name: 'Meiyao Li' },
    ],
  },
];
