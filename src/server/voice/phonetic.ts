import { normalizeText } from "@/server/services/normalize-text";

const URDU_SCRIPT = /[\u0600-\u06ff]/;

const urduSounds: Record<string, string> = {
  ب: "b", پ: "p", ت: "t", ٹ: "t", ط: "t", ث: "s", س: "s", ص: "s", ج: "j", چ: "C", خ: "K",
  د: "d", ڈ: "d", ذ: "z", ز: "z", ض: "z", ظ: "z", ژ: "z", ر: "r", ڑ: "r", ش: "S", غ: "G",
  ف: "f", ق: "k", ک: "k", گ: "g", ل: "l", م: "m", ن: "n", ں: "n",
};

function urduKey(word: string) {
  const initialVowel = /^[اآعأإ]/.test(word) ? "a" : "";
  return initialVowel + Array.from(word, (letter) => urduSounds[letter] ?? "").join("");
}

function latinKey(word: string) {
  const initialVowel = /^[aeiou]/.test(word) ? "a" : "";
  const consonants = word
    .replace(/(.)\1+/g, "$1")
    .replace(/ch/g, "C").replace(/sh/g, "S").replace(/kh/g, "K").replace(/gh/g, "G").replace(/ph/g, "f")
    .replace(/c(?=[eiy])/g, "s").replace(/[cq]/g, "k").replace(/x/g, "ks")
    .replace(/[^bCdfGgjKklmnprSstz0-9]/g, "");
  return initialVowel + consonants;
}

/** Consonant outline of a name, so "چپس" and "chips" compare equal. */
export function phoneticKey(value: string) {
  return normalizeText(value)
    .split(/[^\p{L}\p{N}]+/u)
    .map((word) => URDU_SCRIPT.test(word) ? urduKey(word) : /^\d+$/.test(word) ? word : latinKey(word))
    .filter(Boolean)
    .join(" ");
}

export function usesDifferentScript(left: string, right: string) {
  return URDU_SCRIPT.test(left) !== URDU_SCRIPT.test(right);
}
