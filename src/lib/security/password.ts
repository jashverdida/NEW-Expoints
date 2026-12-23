/**
 * Password rules, following NIST SP 800-63B: length over composition rules,
 * plus a blocklist of the passwords attackers try first.
 *
 * Supabase hashes with bcrypt, which silently ignores everything past 72
 * BYTES. A longer password would look strong but be cut short, so it is
 * refused instead.
 */

const MIN_LENGTH = 8;
const MAX_BYTES = 72;

/** The most common passwords in public breach corpora, lower-cased. */
const COMMON = new Set([
  "password", "password1", "password12", "password123", "password1234", "passw0rd",
  "p@ssw0rd", "p@ssword", "pa$$word", "12345678", "123456789", "1234567890",
  "12341234", "11111111", "00000000", "87654321", "123123123", "1q2w3e4r",
  "1q2w3e4r5t", "qwertyui", "qwerty123", "qwerty12", "qwertyuiop", "asdfghjk",
  "asdfghjkl", "zxcvbnm1", "iloveyou", "iloveyou1", "sunshine", "princess",
  "football", "baseball", "basketball", "superman", "batman123", "welcome1",
  "welcome123", "letmein1", "letmein123", "trustno1", "dragon12", "monkey123",
  "starwars", "whatever", "freedom1", "abcd1234", "abc12345", "abcdefgh",
  "aa123456", "admin123", "administrator", "changeme", "computer", "internet",
  "master12", "michael1", "minecraft", "pokemon1", "fortnite", "roblox123",
  "gaming123", "gamer123", "playstation", "xbox360x", "nintendo", "valorant",
  "leagueoflegends", "eldenring", "expoints", "expoints1", "expoints123",
]);

export function passwordProblem(
  password: string,
  context: { email?: string; username?: string } = {},
): string | null {
  if (password.length < MIN_LENGTH) {
    return `Use at least ${MIN_LENGTH} characters for your password.`;
  }
  if (new TextEncoder().encode(password).length > MAX_BYTES) {
    return "Passwords can be at most 72 characters.";
  }

  const lower = password.toLowerCase();
  if (COMMON.has(lower) || /^(.)\1+$/.test(password)) {
    return "That password is too easy to guess. Try a short phrase instead.";
  }

  const name = context.username?.toLowerCase();
  const local = context.email?.split("@")[0]?.toLowerCase();
  if ((name && name.length >= 4 && lower.includes(name)) || (local && local.length >= 4 && lower.includes(local))) {
    return "Don't build your password from your username or e-mail.";
  }

  return null;
}
