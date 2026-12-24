/*
 * The photos around the headline on /about-us/. Each spot fades between its two photos.
 *
 * To swap a photo, change its `src` (any file in public/images) and describe it in `alt`.
 * `position` is the part to keep when the photo is cropped, as CSS object-position. The build
 * makes the smaller copies visitors download (src/pages/images/about/).
 *
 * Order matters: phones show the first 5 spots, large phones and small tablets the first 7,
 * tablets on their side and small laptops 9, larger screens all 12. PhotoWall.astro places them.
 */
export interface WallPhoto {
  src: string;
  alt: string;
  position: string;
  /** Instead of `position` where the spot is tall and narrow (spots 5 and 7 on small laptops). */
  tallPosition?: string;
}

const photo = (
  src: string,
  alt: string,
  position = '50% 50%',
  tallPosition?: string,
): WallPhoto => ({ src: `/images/${src}`, alt, position, tallPosition });

export const WALL: [first: WallPhoto, second: WallPhoto][] = [
  [
    photo('buildspace.webp', 'A buildspace cohort together in a classroom', '50% 38%'),
    photo('buildher/mochi.webp', 'A large group at Mochis and Mentors', '50% 72%'),
  ],
  [
    photo('buildher/matcha1.webp', 'Two members holding matcha drinks', '35% 50%'),
    photo('buildspace/intro-talk.webp', 'Members listening to each other', '50% 35%'),
  ],
  [
    photo('buildspace/endless.webp', 'Cohort 3 cheering together', '50% 55%'),
    photo('buildspace/what-community.webp', 'A crowd gathered around project demos', '50% 60%'),
  ],
  [
    photo(
      'buildspace/intro-hardware-build.webp',
      'Members working on a small robot car',
      '50% 60%',
    ),
    photo('buildspace/intro-laptops.webp', 'Members helping each other at laptops', '35% 50%'),
  ],
  [
    photo(
      'giving-week/builders.webp',
      'Two members smiling behind their laptops',
      '50% 50%',
      '72% 50%',
    ),
    photo('buildher-wide.webp', 'Members making crafts together', '60% 50%'),
  ],
  [
    photo('buildher/community.webp', 'A table of buildHER members sharing drinks'),
    photo('buildher/mentors.webp', 'Members talking with mentors around a table', '50% 65%'),
  ],
  [
    photo('saturdays/photos/yesss.jpg', 'Members laughing and clapping', '45% 50%', '36% 50%'),
    photo('saturdays/photos/work-session.jpg', 'A lively work session', '48% 50%'),
  ],
  [
    photo('hero.webp', 'Two members in cseed shirts', '42% 50%'),
    photo(
      'buildspace/intro-cohort3-poster.webp',
      'Three members in front of the Cohort 3 poster',
      '50% 70%',
    ),
  ],
  [
    photo('giving-week/hardware.webp', 'Hands wiring a hardware project'),
    photo('buildher/launchpad2.webp', 'A member presenting a project timeline', '70% 50%'),
  ],
  [
    photo('community-wide.webp', 'Members stretching together by the water', '45% 50%'),
    photo('giving-week/event.webp', 'A full room at a cseed event', '50% 55%'),
  ],
  [
    photo('join-band/intro-demo-day.webp', 'Everyone together at buildspace demo day', '50% 60%'),
    photo('saturdays/photos/pizza-break.jpg', 'Members around a table with pizza', '50% 60%'),
  ],
  [
    photo('buildher/launchpad5.webp', 'Two members working side by side'),
    photo('join-band/saturdays.webp', 'Three members posing at Saturdays'),
  ],
];
