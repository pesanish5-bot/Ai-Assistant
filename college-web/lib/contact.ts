/** A WhatsApp number as +digits, or an email address. Ten digits are an Indian mobile number. */
export function contactOf(typed: string): string | undefined {
  const text = typed.trim();
  if (text.includes("@")) return text.length <= 254 && /^[^\s@,;:<>"'()?&/\\]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(text) ? text.toLowerCase() : undefined;
  if (!/^[+\d][\d\s().-]*$/.test(text)) return undefined;
  const digits = text.replace(/\D/g, "");
  const local = digits.replace(/^0/, "");
  if (!text.startsWith("+") && /^[6-9]\d{9}$/.test(local)) return `+91${local}`;
  return digits.length >= 11 && digits.length <= 15 && !digits.startsWith("0") ? `+${digits}` : undefined;
}

/** Opens their chat or a new mail with the words already in it. The owner still presses send. */
export function messageLink(contact: string, text: string): string {
  return contact.startsWith("+") ? `https://wa.me/${contact.slice(1)}?text=${encodeURIComponent(text)}` : `mailto:${encodeURIComponent(contact).replace("%40", "@")}?subject=${encodeURIComponent("Your invite to Bakshi")}&body=${encodeURIComponent(text)}`;
}
