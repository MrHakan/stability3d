// Display labels for booklet condition titles. No DOM.

/** "NORMAL BALLAST DEP. COND." → "Normal ballast — departure". */
export function presetLabel(title) {
  let t = title.replace(/\s+/g, ' ').trim();
  const leg = /\bDEP\b\.?/.test(t) ? 'departure' : /\bARR\b\.?/.test(t) ? 'arrival' : /\bHALF\b/.test(t) ? 'half voyage' : '';
  t = t
    .replace(/\b(DEP|ARR|HALF)\b\.?\s*/g, '')
    .replace(/\bCOND(ITION)?\b\.?/g, '')
    .replace(/HOMO\.?/g, 'Homogeneous')
    .replace(/SEG\.?/g, 'Segregation ')
    .replace(/\(AT (DESIGN|SCANTLING)\)/, (_, m) => `(${m.toLowerCase()} draft)`)
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/^\w/, (c) => c.toUpperCase())
    .replace(/\bimo\b/gi, 'IMO')
    .replace(/\bmarpol\b/gi, 'MARPOL');
  return leg ? `${t} — ${leg}` : t;
}
