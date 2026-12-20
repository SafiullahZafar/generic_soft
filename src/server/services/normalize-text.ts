export function normalizeText(value: string) {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u0660-\u0669\u06f0-\u06f9]/g, (digit) => {
      const codePoint = digit.codePointAt(0)!;
      return String(codePoint - (codePoint <= 0x0669 ? 0x0660 : 0x06f0));
    })
    .replace(/\p{M}/gu, "")
    .replace(/[يى]/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/[هۀةھ]/g, "ہ")
    .trim()
    .replace(/\s+/g, " ");
}
