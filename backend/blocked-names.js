// Blocked names for the sign-up emails and the members wall.
//
// What it does: if someone's name contains one of these words, their email says "Hey there,"
// instead of the name, and the name stays off the members wall. They still become a member, and
// nothing is deleted. Only whole words count, so a longer name that happens to contain one is
// fine. Capitals and accents don't matter.
//
// To add a word: put it on its own line between the two marks below. Letters only.
// Please leave out words that are also real names. Blank lines and lines starting with #
// are ignored. After the change is merged, emails follow it at once and the wall at its next update.
export default `
arsehole
asshole
assholes
bitch
bitches
bullshit
cocksucker
cunt
cunts
dickhead
dumbass
fucker
fuckers
fucking
jackass
motherfucker
motherfuckers
motherfucking
nigga
niggas
nigger
niggers
raghead
retarded
shit
shithead
shitty
slut
sluts
towelhead
tranny
wetback
whore
whores
`;
