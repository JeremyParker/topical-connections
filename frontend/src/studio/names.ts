/** Matches how the server stores names. */
export function normalize(name: string): string {
  return name.toLowerCase().normalize("NFC").replace(/\s+/g, " ").trim();
}
