// Blocked names for the sign-up emails.
//
// What it does: if someone's name contains one of these words, their email says "Hey there,"
// instead of the name. Their sign-up still goes through. Only whole words count, so a longer
// name that happens to contain one is fine. Capitals and accents don't matter.
//
// To add a word: put it on its own line between the two marks below. Letters only.
// Please leave out words that are also real names. Blank lines and lines starting with #
// are ignored. The change goes live after it is merged.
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
