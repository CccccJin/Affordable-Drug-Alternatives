// Compare decimal digits directly. Number() would round some user-entered
// quantities to a nearby FDA strength. An empty denominator denotes a plain mass.
function decimalKey(text: string, shift: number) {
  const [whole, fraction = ''] = text.split('.');
  const digits = (whole + fraction).replace(/^0+/, '');
  if (!digits) return null;
  let end = digits.length;
  while (digits[end - 1] === '0') end--;
  return digits.slice(0, end) + 'e' + (shift - fraction.length + digits.length - end);
}

/** A total amount and an explicit volume are independent search criteria.
 * Never reduce a ratio or infer a 1 mL fill from a concentration per mL. */
export function strengthKey(text: string) {
  const percent = /^(\d+(?:\.\d+)?|\.\d+)\s*%$/.exec(text);
  if (percent) {
    const value = decimalKey(percent[1], 0);
    return value && value + '%';
  }
  const match = /^(\d+(?:\.\d+)?|\.\d+)\s*(MCG|UG|ΜG|MG|GM|G)(?:\s*\/\s*(?:(\d+(?:\.\d+)?|\.\d+)\s*)?(ML))?$/.exec(text);
  if (!match) return null;
  // Both micro signs (µ, μ) uppercase to Greek capital mu.
  const shift = ['G', 'GM'].includes(match[2]) ? 3 : match[2] === 'MG' ? 0 : -3;
  const mass = decimalKey(match[1], shift);
  if (!mass) return null;
  if (!match[4]) return mass;
  if (!match[3]) return mass + '/ML';
  const ml = decimalKey(match[3], 0);
  return ml ? mass + '/' + ml + 'ML' : null;
}

/** Input is folded with indexKey. Check the full name first, including any digits. */
export function splitStrength(text: string) {
  const suffix = / ([\d.]+\s*(?:[A-ZΜ]+|%)(?:\s*\/\s*[\d.]*\s*ML)?)$/.exec(text);
  if (!suffix) return null;
  const key = strengthKey(suffix[1]);
  return key ? { name: text.slice(0, suffix.index), key } : null;
}
