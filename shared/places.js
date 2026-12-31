// Finds a place by what a person types. Indian place names have many spellings, so
// "Srikalahasti" must find "Srikalahasthi".

/** The same key for spellings that differ only in h, doubled letters, w or v. */
export function soundKey(name) {
  return name.toLowerCase().normalize("NFD").replace(/[^a-z0-9 ]/g, " ").replace(/ph/g, "f")
    .replace(/h/g, "").replace(/w/g, "v").replace(/ee/g, "i").replace(/oo/g, "u").replace(/([a-z])\1+/g, "$1")
    .replace(/\s+/g, " ").trim();
}

/** Other names people use for a city. */
const ALIASES = { vizag: "visakhapatnam", madras: "chennai", bombay: "mumbai", calcutta: "kolkata", cuddapah: "kadapa",
  bezawada: "vijayawada", waltair: "visakhapatnam", trivandrum: "thiruvananthapuram", hyd: "hyderabad", cocanada: "kakinada",
  bellary: "ballari", hubli: "hubballi", mysore: "mysuru", rajamundry: "rajahmundry" };

/** True when two words differ by one or two typing slips: a letter added, missed or changed. */
function nearly(a, b) {
  const most = a.length > 8 ? 2 : 1;
  if (a.length < 5 || a[0] !== b[0] || Math.abs(a.length - b.length) > most) return false;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= b.length; j += 1) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] !== b[j - 1]));
    row = next;
  }
  return row[b.length] <= most;
}

/**
 * The places that match what was typed, best first. `items` are objects with a `name`, and
 * maybe a `code` such as GNT. `weight` puts busier places first when names match equally.
 */
export function findPlaces(items, typed, { limit = 8, weight = () => 0 } = {}) {
  const said = typed.trim().toLowerCase();
  const asked = ALIASES[said] ?? said;
  const key = soundKey(asked);
  if (!asked || !key) return [];
  const score = ({ name, code }) => {
    if (name.toLowerCase() === asked || code?.toLowerCase() === asked) return 0;
    const sound = soundKey(name);
    if (sound === key) return 1;
    // The start of the name, or of any word in it. The busiest of these comes first.
    if (sound.replaceAll(" ", "").startsWith(key.replaceAll(" ", "")) || ` ${sound}`.includes(` ${key}`)) return 2;
    return null;
  };
  let found = items.map((item) => ({ item, score: score(item) })).filter(({ score: s }) => s !== null);
  // Only when nothing matches, allow for a typing slip.
  if (!found.length) found = items.filter(({ name }) => nearly(key, soundKey(name).split(" ")[0]) || nearly(key, soundKey(name))).map((item) => ({ item, score: 3 }));
  return found
    .sort((a, b) => a.score - b.score || weight(b.item) - weight(a.item) || a.item.name.length - b.item.name.length
      || a.item.name.localeCompare(b.item.name))
    .slice(0, limit).map(({ item }) => item);
}
