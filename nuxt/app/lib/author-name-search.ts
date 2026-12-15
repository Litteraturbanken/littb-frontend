// Client-side copy of lb-backend's `lbapi/v2/name_folding.py`, for dropdowns that
// filter their options in the browser. Keep the two in step.
//
// Å, ä and ö are letters of their own in Swedish and never fold to a or o.
// Every other diacritic folds away (ë → e, é → e, ü → u). The Nordic æ and ø
// match both their Swedish counterparts (ä, ö) and their plain spellings
// (ae, o). The Icelandic ð matches both d (Guðrún as Gudrun) and dh; þ is th.
const SWEDISH_LETTERS = new Set(["å", "ä", "ö"])
const LETTERS: Readonly<Record<string, string>> = { þ: "th", œ: "oe", ł: "l", đ: "d", ı: "i" }
const NORDIC_AS_SWEDISH: Readonly<Record<string, string>> = { æ: "ä", ø: "ö", ð: "d" }
const NORDIC_AS_PLAIN: Readonly<Record<string, string>> = { æ: "ae", ø: "o", ð: "dh" }

type FoldedName = readonly [swedish: string, plain: string]

function fold(value: string, nordic: Readonly<Record<string, string>>) {
  let folded = ""
  // Python's casefold() also turns ß into ss; toLowerCase() does not.
  for (const character of value.normalize("NFC").toLowerCase().replaceAll("ß", "ss")) {
    if (SWEDISH_LETTERS.has(character)) folded += character
    else if (nordic[character]) folded += nordic[character]
    else if (LETTERS[character]) folded += LETTERS[character]
    else folded += character.normalize("NFKD").replace(/\p{M}/gu, "")
  }
  return folded
}

export function foldName(value: string): FoldedName {
  return [fold(value, NORDIC_AS_SWEDISH), fold(value, NORDIC_AS_PLAIN)]
}

export function foldedNameContains(name: FoldedName, word: string) {
  const [swedish, plain] = foldName(word)
  return name[0].includes(swedish) || name[1].includes(plain)
}

// Unlike the library, which keeps any author matching one word, a dropdown
// needs every word to match or "August Strindberg" lists every August.
export function authorNameMatchesQuery(name: string, query: string) {
  const words = query.split(/\s+/).filter(Boolean)
  if (!words.length) return true
  const folded = foldName(name)
  return words.every(word => foldedNameContains(folded, word))
}
