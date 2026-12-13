import type { Rng } from '../rng';

const STARTS = [
  'Ash', 'Bel', 'Cor', 'Dun', 'El', 'Fen', 'Gar', 'Hal', 'Ivr', 'Kel', 'Lor', 'Mor', 'Nor', 'Os',
  'Pen', 'Quen', 'Ros', 'Sar', 'Tor', 'Ul', 'Ven', 'Wyn', 'Yar', 'Brae', 'Cal', 'Dra', 'Gil',
  'Har', 'Lin', 'Mar', 'Ost', 'Rav', 'Stan', 'Thorn', 'Wil', 'Alder', 'Bram', 'Cress', 'Dor',
  'Eld', 'Frost', 'Glen', 'Hart', 'Kings', 'Lang', 'Mist', 'Oak', 'Red', 'Silver', 'Stone',
];

const ENDS = [
  'mere', 'ford', 'holt', 'wick', 'dale', 'moor', 'stead', 'haven', 'crest', 'fell', 'brook',
  'ridge', 'vale', 'garth', 'mouth', 'wold', 'by', 'ton', 'march', 'reach', 'field', 'hollow',
  'gate', 'mark', 'wood', 'cliff', 'water', 'heath', 'ley', 'burn',
];

/** One random place name; the caller checks it is not taken. */
export function randomPlaceName(rng: Rng): string {
  const start = rng.pick(STARTS);
  let end = rng.pick(ENDS);
  if (start.toLowerCase().endsWith(end[0])) end = rng.pick(ENDS);
  return start + end;
}

/** Generates unique place names such as "Ashford" or "Thornvale". */
export function makeNameGenerator(rng: Rng): () => string {
  const used = new Set<string>();
  return () => {
    for (let attempt = 0; attempt < 200; attempt++) {
      const start = rng.pick(STARTS);
      let end = rng.pick(ENDS);
      if (start.toLowerCase().endsWith(end[0])) end = rng.pick(ENDS);
      const name = start + end;
      if (!used.has(name)) {
        used.add(name);
        return name;
      }
    }
    const fallback = `${rng.pick(STARTS)}${rng.pick(ENDS)} ${used.size}`;
    used.add(fallback);
    return fallback;
  };
}
