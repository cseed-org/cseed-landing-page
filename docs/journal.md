# Writing for the journal

For officers. The journal at [cseed.co/journal](https://cseed.co/journal/) is written in Notion. Publishing there updates the site; no code is involved.

## Add an entry

1. In the **journal** database in Notion, click **New**.
2. Fill in the properties:

| Property       | What to put there                                                                                                                   |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Title          | The title, with the capitals you want readers to see                                                                                |
| Slug           | The end of the web address: lowercase words joined by hyphens, like `finish-the-ugly-version`                                       |
| Status         | `Draft` while writing, `In review` when another officer should read it, `Published` to put it on the site                           |
| Type           | `Opinion`, `Talk notes` or `Statement`                                                                                              |
| Topics         | One or two, optional for statements. Reuse an existing topic where you can; they become the filters on the page                     |
| Summary        | One sentence. It shows in the list and in search results                                                                            |
| Author         | Your name exactly as on the about us page, and your headshot appears by itself                                                      |
| Author role    | For example `design officer`                                                                                                        |
| Author photo   | Only for someone who is not on the about us page. Without one, the entry shows no photo                                             |
| Published date | The date shown on the entry. Newest entries come first                                                                              |
| Cover          | Optional. A wide photo works best. It fills the whole screen behind the title, so use one at least 2400 pixels wide                 |
| Featured       | Tick it to put the entry at the top. If several are ticked, the newest wins; if none, the newest entry is used                      |
| Speaker        | Talk notes only                                                                                                                     |
| Event          | Talk notes only                                                                                                                     |
| Event date     | Talk notes only                                                                                                                     |
| Quote          | Talk notes only, optional. One line the speaker said. It opens the entry in large handwriting, so keep it under about 90 characters |
| Signed by      | Statements only, optional. Without it, the entry says `The cseed officer team`                                                      |

3. Write the entry in the page itself. Headings, lists, quotes, callouts, toggles, tables, code and links all work.

Title, Slug, Type and Published date are required. An entry missing one of them, or with a type that isn't one of the three, is left off the site.

## Photos

Use JPEG, PNG or WebP, up to 25 MB. Photos straight from an iPhone may be HEIC, which the site can't read: export them as JPEG first. Animated GIFs show their first frame.

- **One photo:** add an image block. Its Notion caption shows underneath.
- **Two photos in one frame:** put two photos side by side in Notion columns, with nothing else in the columns. The site shows them in one frame that fades from one to the other, each with its own caption.

Always write a caption. Screen readers read it out as the description of the photo.

Embeds (YouTube, Figma, posts) and bookmarks become plain links. Uploaded PDFs, videos and other files are left out, because Notion's links to them expire. Link to a public copy instead. Sub-pages and databases inside an entry are left out too.

## Publish

1. Set **Status** to `In review` and ask another officer to read it.
2. Check that everyone in the photos is fine with being on the site.
3. Set **Status** to `Published`. The site rebuilds and the entry is up a few minutes later.
4. Open it on your phone and check the photos.

**Changing a published entry:** just edit it. The site rebuilds after each batch of edits, so half-finished changes can go live. For a big rewrite, set it back to `Draft` first, which takes it down until you publish it again.

**Taking one down:** set it back to `Draft`, or delete the page.

**Slugs:** don't change a slug after publishing, because old links stop working. Duplicating a page copies its slug: give the copy a new one. Until you do, the older page keeps the address and the copy stays off the site.

## Talk notes

- Before the talk, tell the speaker we'd like to publish notes and ask if anything is off the record.
- Write what you took from it, in your own words. Check quotes with the speaker before using them.
- When the notes go up, send the speaker the link and thank them. Offer to fix or remove anything they want changed.

## Statements

A statement is cseed speaking formally as an organization, not an event notice. It is shown as from cseed, so Author, Author role and Author photo are ignored. Open with the position itself: the first paragraph is shown larger. A cover shows on the front page only. Agree on the text with the other officers before publishing.

## It isn't showing up

- Is **Status** exactly `Published`, with a title, a slug, a type and a published date?
- Is the slug lowercase words and hyphens only, and not used by another entry?
- Wait ten minutes. The site also rebuilds every day at 7 a.m. Pacific.
- Still missing? Ask whoever looks after the site to read the latest `cseed-site` build log in Cloudflare. Lines starting with `[journal]` name each entry or image that was left out, and why.
