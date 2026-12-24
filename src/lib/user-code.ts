/**
 * Generates a random 4-character alphanumeric user code (e.g., "A9H4", "7K2M").
 * Uses unambiguous characters (excluding easily confused 0/O, 1/I).
 */
export function generate4DigitUserCode(existingCodes?: Set<string>): string {
  const chars = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"; // 32 chars -> 1,048,576 combinations
  let code = "";
  let attempts = 0;
  
  do {
    code = "";
    for (let i = 0; i < 4; i++) {
      const randIdx = Math.floor(Math.random() * chars.length);
      code += chars.charAt(randIdx);
    }
    attempts++;
  } while (existingCodes && existingCodes.has(code) && attempts < 200);

  return code;
}
