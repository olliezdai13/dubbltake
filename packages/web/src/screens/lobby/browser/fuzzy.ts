/**
 * The Scene Browser's search: forgiving matching of what's typed against
 * a scene's name. Every word typed has to match some word of the name (or
 * run across words, "light house" for "Lighthouse"), as a prefix, inside a
 * word once it's 3 letters or more, or with a typo or two: one for words
 * of 4 to 6 letters, two from 7. Case and accents don't matter. Pure.
 */

/** Lower case, accents and punctuation gone, split into words. */
export function words(text: string): string[] {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
}

/** Whether every word in `query` matches `text`. An empty query matches everything. */
export function fuzzyMatch(query: string, text: string): boolean {
  const asked = words(query)
  if (asked.length === 0) return true
  const have = words(text)
  const joined = have.join("")
  return asked.every((q) => (q.length >= 3 && joined.includes(q)) || have.some((w) => wordMatches(q, w)))
}

function wordMatches(q: string, w: string): boolean {
  if (w.startsWith(q) || (q.length >= 3 && w.includes(q))) return true
  const typos = q.length >= 7 ? 2 : q.length >= 4 ? 1 : 0
  if (typos === 0) return false
  // Against the start of the word, a little shorter or longer than what's typed, so a dropped or extra letter counts once.
  for (let len = q.length - typos; len <= q.length + typos; len++) {
    if (len > 0 && len <= w.length && distance(q, w.slice(0, len), typos) <= typos) return true
  }
  return false
}

/** Edit distance with swapped neighbours as one edit (optimal string alignment), giving up past `max`. */
export function distance(a: string, b: string, max = Infinity): number {
  if (Math.abs(a.length - b.length) > max) return max + 1
  let prev2: number[] = []
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const row = [i]
    let best = i
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      let d = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, prev2[j - 2] + 1)
      row.push(d)
      best = Math.min(best, d)
    }
    if (best > max) return max + 1
    prev2 = prev
    prev = row
  }
  return prev[b.length]
}
