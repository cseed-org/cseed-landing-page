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
 *
 * Alumni also take `years`, and their photos are 320x320 .webp in public/images/alumni/, as
 * alum('file-name'), cropped close to the face.
 *
 * Advisors and alumni with no photo yet get a cseed sprout. Give each person a different `sprout`,
 * and take it out when their photo arrives.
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

/** Mascots that stand in for a missing photo, drawn in components/about/SproutPortrait.astro. */
export type SproutLook = 'flower' | 'glasses' | 'headset' | 'beret';

export interface Advisor extends Person {
  /** Without one, the page shows a sprout; `sprout` picks which. */
  photo?: string;
  sprout?: SproutLook;
  /** Where they are from, in any words. */
  teams?: string[];
}

export interface Alum extends Omit<Person, 'bio'> {
  /** Without one, the page shows a sprout; `sprout` picks which. */
  photo?: string;
  sprout?: SproutLook;
  /** When they were on the team, such as '2023 – 2025'. */
  years?: string;
}

const alum = (file: string) => `/images/alumni/${file}.webp`;
const photo = (file: string) => `/images/team/${file}.webp`;

// Leaders first; the wall keeps this order.
export const TEAM: TeamMember[] = [
  {
    name: 'Leonard Paya',
    photo: photo('leonard'),
    role: 'President',
    teams: ['Leadership', 'Core', 'Buildspace', 'BuildHER', 'Saturdays'],
    linkedin: 'https://www.linkedin.com/in/lspaya/',
  },
  {
    name: 'Benya Vahdat',
    photo: photo('benya-vahdat'),
    role: 'President',
    teams: ['Leadership', 'Core'],
    linkedin: 'https://www.linkedin.com/in/vbenya/',
  },
  {
    name: 'Angela Wu',
    photo: photo('angela-wu'),
    role: 'Vice President',
    teams: ['Leadership', 'Core', 'BuildHER'],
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
    name: 'Jia Ruparel',
    photo: photo('jia-ruparel'),
    role: 'Director',
    teams: ['BuildHER'],
    linkedin: 'https://www.linkedin.com/in/jia-ruparel-11a069273/',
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
    group: 'Community advisors',
    people: [
      {
        name: 'Hawa Drammeh',
        sprout: 'flower',
        linkedin: 'https://www.linkedin.com/in/hawadrammeh/',
      },
      {
        name: 'Navneeth D',
        sprout: 'headset',
        linkedin: 'https://www.linkedin.com/in/navneethd/',
      },
      { name: 'Meiyao Li', sprout: 'beret' },
    ],
  },
  {
    group: 'Faculty & staff',
    people: [
      {
        name: 'Kurtis Heimerl',
        photo: photo('kurtis-heimerl'),
        role: 'Professor and Faculty Advisor',
        teams: ['Allen School'],
        linkedin: 'https://www.linkedin.com/in/kurtis-heimerl-8421aa58/',
      },
      {
        name: 'Kay Beck-Benton',
        sprout: 'glasses',
        role: 'Director of External Relations',
        teams: ['Allen School'],
        linkedin: 'https://www.linkedin.com/in/kay-beck-benton-435b86/',
      },
      {
        name: 'Linda Taing',
        photo: photo('linda-taing'),
        role: 'Leader Development Specialist',
        teams: ['Allen School'],
        linkedin: 'https://www.linkedin.com/in/lindavt/',
      },
    ],
  },
];

// Past team members, most recent first. The page keeps this order, so add new people at the top.
export const ALUMNI: Alum[] = [
  {
    name: 'Avni Rao',
    photo: alum('avni-rao'),
    role: 'Co-President',
    years: '2024 – 2026',
    linkedin: 'https://www.linkedin.com/in/avnirao/',
  },
  {
    name: 'Ayesha Khan',
    photo: alum('ayesha-khan'),
    role: 'Head of Design',
    years: '2025 – 2026',
    linkedin: 'https://www.linkedin.com/in/ayeshakhan25/',
  },
  {
    name: 'Vera Chuang',
    photo: alum('vera-chuang'),
    role: 'Director of BuildHER',
    years: '2024 – 2026',
    linkedin: 'https://www.linkedin.com/in/veraachuang/',
  },
  {
    name: 'Tim Avilov',
    photo: alum('tim-avilov'),
    role: 'Director of Outreach',
    years: '2024 – 2026',
    linkedin: 'https://www.linkedin.com/in/tim-avilov/',
  },
  {
    name: 'Chendur Jayavelu',
    photo: alum('chendur-jayavelu'),
    role: 'Co-Director of Buildspace',
    years: '2025 – 2026',
    linkedin: 'https://www.linkedin.com/in/chendurj/',
  },
  {
    name: 'Akshat Mundra',
    photo: alum('akshat-mundra'),
    role: 'Buildspace Community Lead',
    years: '2025 – 2026',
    linkedin: 'https://www.linkedin.com/in/akshat-mundra-185b5b237/',
  },
  {
    name: 'Arya Sanjay',
    photo: alum('arya-sanjay'),
    role: 'Buildspace Community Lead',
    years: '2025 – 2026',
    linkedin: 'https://www.linkedin.com/in/arya-sanjay-cs/',
  },
  {
    name: 'Prisha Ambekar',
    photo: alum('prisha-ambekar'),
    role: 'Buildspace Engagement Lead',
    years: '2025 – 2026',
    linkedin: 'https://www.linkedin.com/in/prisha-ambekar/',
  },
  {
    name: 'Bhavyahshree Navaneetha Krishnan',
    photo: alum('bhavyahshree-navaneetha-krishnan'),
    role: 'Buildspace Operations Lead',
    years: '2025 – 2026',
    linkedin: 'https://www.linkedin.com/in/bhavyahshree-navaneetha-krishnan/',
  },
  {
    name: 'Chloe Recupero',
    photo: alum('chloe-recupero'),
    role: 'BuildHER Project Lead',
    years: '2025 – 2026',
    linkedin: 'https://www.linkedin.com/in/chloe-recupero-764842260/',
  },
  {
    name: 'Aditi Rana',
    photo: alum('aditi-rana'),
    role: 'BuildHER Project Lead',
    years: '2025 – 2026',
    linkedin: 'https://www.linkedin.com/in/aditirrr/',
  },
  {
    name: 'Allison Yung',
    photo: alum('allison-yung'),
    role: 'Creator Series Lead',
    years: '2025 – 2026',
    linkedin: 'https://www.linkedin.com/in/allison-yung/',
  },
  {
    name: 'Karen Zhang',
    photo: alum('karen-zhang'),
    role: 'Creator Series Lead',
    years: '2025 – 2026',
    linkedin: 'https://www.linkedin.com/in/karen-zhang-538416225/',
  },
  {
    name: 'Hawa Drammeh',
    sprout: 'flower',
    role: 'Founder and President',
    years: '2023 – 2025',
    linkedin: 'https://www.linkedin.com/in/hawadrammeh/',
  },
  {
    name: 'Manasa Lingireddy',
    photo: alum('manasa-lingireddy'),
    role: 'Founder and Director of Buildspace',
    years: '2024 – 2025',
    linkedin: 'https://www.linkedin.com/in/manasa-lingireddy/',
  },
  {
    name: 'Niyati Trivedi',
    photo: alum('niyati-trivedi'),
    role: 'Founder and Director of BuildHER',
    years: '2024 – 2025',
    linkedin: 'https://www.linkedin.com/in/ntriv04/',
  },
  {
    name: 'Harshitha Rebala',
    photo: alum('harshitha-rebala'),
    role: 'Founding Team, Director of Outreach',
    years: '2023 – 2025',
    linkedin: 'https://www.linkedin.com/in/harshitha-rebala/',
  },
  {
    name: 'Yasmine Shubber',
    photo: alum('yasmine-shubber'),
    role: 'Founding Team, Director of Communications',
    years: '2023 – 2025',
    linkedin: 'https://www.linkedin.com/in/yshubber/',
  },
  {
    name: 'Gurucharan Lingamallu',
    photo: alum('gurucharan-lingamallu'),
    role: 'Marketing and Creative Lead, Co-President',
    years: '2023 – 2025',
    linkedin: 'https://www.linkedin.com/in/gurul/',
  },
  {
    name: 'Farrel Sudrajat',
    photo: alum('farrel-sudrajat'),
    role: 'Head of Design',
    years: '2024 – 2025',
    linkedin: 'https://www.linkedin.com/in/farrels/',
  },
  {
    name: 'Anaya Pandit',
    photo: alum('anaya-pandit'),
    role: 'Co-Director of Buildspace',
    years: '2024 – 2025',
    linkedin: 'https://www.linkedin.com/in/anaya-pandit/',
  },
  {
    name: 'Samuel Purnama',
    photo: alum('samuel-purnama'),
    role: 'Operations Lead',
    years: '2024 – 2025',
    linkedin: 'https://www.linkedin.com/in/samuel-purnama-705b872a6/',
  },
  {
    name: 'Jove Pendapotan',
    photo: alum('jove-pendapotan'),
    role: 'Co-Director of Buildspace',
    years: '2024 – 2025',
    linkedin: 'https://www.linkedin.com/in/jove-pendapotan/',
  },
  {
    name: 'Andrey Risukhin',
    photo: alum('andrey-risukhin'),
    role: 'Founding Advisor',
    years: '2023 – 2025',
    linkedin: 'https://www.linkedin.com/in/andreyrisukhin/',
  },
  {
    name: 'Elias Belzberg',
    photo: alum('elias-belzberg'),
    role: 'Founding Team and Advisor',
    years: '2023 – 2025',
    linkedin: 'https://www.linkedin.com/in/eliasbelz/',
  },
  {
    name: 'Thea Klein Balaji',
    photo: alum('thea-klein-balaji'),
    role: 'Buildspace Engagement Lead',
    years: '2024 – 2025',
    linkedin: 'https://www.linkedin.com/in/thea-shanthi-klein-balajee-94176b274/',
  },
  {
    name: 'Dhanshika Vijayaraj',
    photo: alum('dhanshika-vijayaraj'),
    role: 'Communications and Marketing Lead',
    years: '2024 – 2025',
    linkedin: 'https://www.linkedin.com/in/dhanshika-vijayaraj/',
  },
  {
    name: 'Chaitanya Sekhar',
    photo: alum('chaitanya-sekhar'),
    role: 'Buildspace Operations Lead',
    years: '2024 – 2025',
    linkedin: 'https://www.linkedin.com/in/chaitanya-chandra-sekhar/',
  },
  {
    name: 'Vani Agarwal',
    photo: alum('vani-agarwal'),
    role: 'Buildspace Operations Lead',
    years: '2024 – 2025',
    linkedin: 'https://www.linkedin.com/in/vaniagarwal-/',
  },
  {
    name: 'Ankith Tunuguntla',
    photo: alum('ankith-tunuguntla'),
    role: 'Engagement Lead',
    years: '2023 – 2025',
    linkedin: 'https://www.linkedin.com/in/ankith-tunuguntla/',
  },
  {
    name: 'Trang Tran',
    photo: alum('trang-tran'),
    role: 'Social Communications Lead',
    years: '2024 – 2025',
    linkedin: 'https://www.linkedin.com/in/trangtran10/',
  },
  {
    name: 'Judy Kang',
    photo: alum('judy-kang'),
    role: 'Co-Founder and Co-President',
    years: '2023 – 2024',
    linkedin: 'https://www.linkedin.com/in/judy-kang/',
  },
  {
    name: 'Sthiti Patnaik',
    photo: alum('sthiti-patnaik'),
    role: 'Founding Team, Director of Communications',
    years: '2023 – 2024',
    linkedin: 'https://www.linkedin.com/in/sthiti-patnaik/',
  },
  {
    name: 'Arman Mohammed',
    photo: alum('arman-mohammed'),
    role: 'Founding Team, Director of Outreach',
    years: '2023 – 2024',
    linkedin: 'https://www.linkedin.com/in/armanbmo/',
  },
];
