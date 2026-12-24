import blockedList from '../blocked-names.js';

// Letters of any script with their marks, single spaces, hyphens and apostrophes. Whoever submits
// a name may not own the address, so nothing that could pass for a link or hide text gets in.
const USABLE_NAME =
  /^(?=.*\p{L})(?!.* {2})(?!.*\p{Default_Ignorable_Code_Point})(?:\p{L}\p{M}*|[ '’-])+$/u;

// Without case and Latin accents. Marks of other scripts stay: there they tell words apart.
const fold = (text) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

// `line` counts from the start of the list, for the test that checks the file.
export const parseBlockedNames = (list) =>
  list
    .split(/\r?\n/)
    .map((text, line) => ({ text: text.trim(), word: fold(text.trim()), line }))
    .filter(({ text }) => text && !text.startsWith('#'));

export const blockedNames = new Set(parseBlockedNames(blockedList).map(({ word }) => word));

// Also used for the member wall, where names may hold digits and punctuation.
export function isBlocked(name) {
  const words = fold(name).split(/[^\p{L}\p{M}]+/u);
  return [...words, words.join('')].some((word) => blockedNames.has(word));
}

export function greeting({ preferred_name, first_name }) {
  const name = (preferred_name?.trim() || first_name || '').normalize('NFC').trim();
  const usable = [...name].length <= 30 && USABLE_NAME.test(name) && !isBlocked(name);
  return usable ? `Hey ${name},` : 'Hey there,';
}
