/** Which part of a photo to keep: across, down, and how far to zoom in. */
type Cut = [x: number, y: number, zoom: number];

export interface Picture {
  id: string;
  /** Its file on Unsplash, and the page and person it comes from. */
  file: string;
  page: string;
  by: string;
  /** What a project says when this is the right picture for it. None: it goes with anything. */
  words?: RegExp;
  wide?: Cut;
  tall?: Cut;
}

/**
 * Photos for the project tiles, free under the Unsplash licence and loaded from there.
 * The first one whose words fit is used, so the more particular subjects come first.
 */
export const PICTURES: Picture[] = [
  { id: "listening", file: "1786848237346-a62b75c45e4e", page: "892Ql5UvPaA", by: "Tim Yang", words: /\b(listening|hi-?fi|vinyl|speakers?|stereo)\b/i, wide: [0.45, 0.4, 1.15], tall: [0.4, 0.5, 1] },
  { id: "recipe", file: "1560119975-dd36552e1eb1", page: "-ZByQCXMucQ", by: "Alora Griffiths", words: /\b(recipes?|cook(book|ing)?|bak(e|ing|ery)|kitchen)\b/i },
  { id: "meal", file: "1542365887-1149961dccc7", page: "eRyMytuT0yg", by: "Amirali Mirhashemian", words: /\b(nutrition|macros?|meals?|diet|food|restaurants?|calories?)\b/i },
  { id: "trading", file: "1648275913341-7973ae7bc9b3", page: "lmV3gJSAgbo", by: "Tyler Prahm", words: /\b(trading|trad(e|es|ers?)|stocks?|markets?|invest(ing|ors?|ments?)?|crypto)\b/i, wide: [0.5, 0, 1], tall: [0.34, 0, 1] },
  { id: "job", file: "1753104429187-64c23ec2adaa", page: "UQ716eQauSw", by: "Nathan Sack", words: /\b(jobs?|careers?|resumes?|hiring|recruit\w*)\b/i, wide: [0.55, 1, 1], tall: [0.6, 1, 1] },
  { id: "music", file: "1635611578171-829a8119a3cc", page: "YPpFk6niPf4", by: "Mick Haupt", words: /\b(music|songs?|beats?|albums?|audio|sounds?|podcasts?|instrumentals?|playlists?)\b/i, wide: [0.58, 0.1, 1.4], tall: [0.57, 0.12, 1.3] },
  { id: "decks", file: "1777734448565-9655048cf444", page: "eoffdp6jDZY", by: "Keido wvtvnvbe", words: /\b(music|songs?|beats?|albums?|djs?|audio|parties|party)\b/i },
  { id: "family", file: "1788843304296-91818b2676b5", page: "v__jFytEOwM", by: "Ashwini Chaudhary", words: /\b(family|families|reunions?|cousins?|weddings?|cookouts?)\b/i },
  { id: "creative", file: "1499233487337-1f815a25be4e", page: "XHZa1W7_F4w", by: "Tim Mossholder", words: /\b(creatives?|design(s|er|ers)?|brand(s|ing)?|art|artists?|artwork|studios?)\b/i },
  { id: "robot", file: "1576967590891-07995d029da5", page: "0buo9oK7Ofg", by: "Krzysztof Kotkowicz", words: /\b(bots?|agents?|robots?|assistants?|ai)\b/i, wide: [0.8, 0.5, 2], tall: [0.81, 0.42, 2] },
  { id: "code", file: "1628089700970-0012c5718efc", page: "KxG85yV48Fw", by: "RK Lokesh", words: /\b(terminals?|cli|cod(e|ing)|developers?|api|software|programming|workspaces?|websites?)\b/i },
  { id: "dash", file: "1584310881889-93bc9c4577ff", page: "-UAmLjpbFis", by: "Gabe Pierce", words: /\b(dashboards?|life|personal|habits?|planners?|cars?|driv(e|ing))\b/i },
  { id: "company", file: "1480944657103-7fed22359e1d", page: "lFv0V3_2H6s", by: "Mike Kononov", words: /\b(contracts?|clients?|technolog(y|ies)|agenc(y|ies)|consult\w*|compan(y|ies)|business|corporate|enterprise|inc|llc)\b/i },
  { id: "shop", file: "1472898965229-f9b06b9c9bbe", page: "FQgI8AD-BSg", by: "Finn Hackshaw", words: /\b(shops?|stores?|shopify|e-?commerce|boutique|merch|sell(ing)?)\b/i, tall: [0.53, 0.5, 1] },
  { id: "game", file: "1759171053256-bf1b480a310a", page: "W1XwbCyJN1Y", by: "Jason Leung", words: /\b(games?|gaming|arcades?|players?)\b/i },
  { id: "film", file: "1624357590862-7ad826c99807", page: "Qde88Wa47PY", by: "Siri Louis", words: /\b(films?|videos?|youtube|movies?|content|photos?|photography|cameras?)\b/i },
  { id: "gym", file: "1734630341082-0fec0e10126c", page: "m4Jqyv5VwqY", by: "Jason Grant", words: /\b(fitness|gyms?|workouts?|training|sports?|health)\b/i },
  { id: "travel", file: "1529905270444-b5e32acc3bdd", page: "Nukqi6L_5DU", by: "Eduardo Velazco Guart", words: /\b(travel|trips?|flights?|tours?|tourism|hotels?|vacations?)\b/i },
  { id: "home", file: "1602075432748-82d264e2b463", page: "L6-yKzsrJzE", by: "Lotus Design N Print", words: /\b(real estate|houses?|homes?|propert(y|ies)|rentals?|apartments?)\b/i },
  { id: "school", file: "1766506075741-325cd3f44fea", page: "iCy0QOTGzKE", by: "Tat Linh Nguyen", words: /\b(schools?|courses?|classes|learning|librar(y|ies)|books?|study|education)\b/i },
  { id: "money", file: "1611605862651-c91b8778ce01", page: "7Q1lhdgbyNU", by: "Jake Allen", words: /\b(bank(s|ing)?|budget\w*|financ(e|es|ial)|money|payments?|invoices?)\b/i },
  { id: "phone", file: "1761224651167-4f0b1c84b152", page: "FILOyRPTtPY", by: "Daniyar Orazov", words: /\b(apps?|mobile|ios|android|phones?|messag\w*|chat|social|telegram|discord)\b/i },
  { id: "garage", file: "1756575527484-2839c593ed84", page: "WbKt-WmdMf8", by: "Lorenzo Fustaino" },
  { id: "drive", file: "1666032800277-607511d3869a", page: "0E8zq_98bi8", by: "Beres Ioan" },
  { id: "hotel", file: "1748615093163-eb11f94875fe", page: "tUpYpALLM3A", by: "Zoshua Colah" },
  { id: "palm", file: "1670349218709-1c246063c319", page: "zAU1Hw8Ts2c", by: "Rolando Yera" },
  { id: "county", file: "1585188990562-c6428e37e790", page: "0tajO18L_bM", by: "Luis Montejo" },
];

const ANY = PICTURES.filter((p) => !p.words);

interface Project { _id: string; name: string; description?: string; notes?: string }

/** What a tile shows: the project's own picture when it has one, else a stock photo and who took it. */
export interface Shown { wide: string; tall: string; stock?: Picture }

export function shownFor(projects: (Project & { picture?: { wide: string; tall: string } })[]): Map<string, Shown> {
  const stock = picturesFor(projects);
  return new Map(projects.map(({ _id, picture }) => {
    const p = stock.get(_id)!;
    return [_id, picture ?? { wide: photo(p, 480, 270), tall: photo(p, 260, 340), stock: p }];
  }));
}

/**
 * A picture for every project, by what it is about: its name first, then what is written
 * about it. Nobody gets one that an earlier project already has until they run out.
 */
export function picturesFor(projects: Project[]): Map<string, Picture> {
  const given = new Map<string, Picture>();
  const used = new Set<string>();
  projects.forEach(({ _id, name, description = "", notes = "" }, i) => {
    const about = (text: string) => PICTURES.filter((p) => p.words?.test(text));
    const fits = [...about(name), ...about(description), ...about(notes)];
    const picture = [...fits, ...ANY].find((p) => !used.has(p.id)) ?? fits[0] ?? ANY[i % ANY.length];
    used.add(picture.id);
    given.set(_id, picture);
  });
  return given;
}

/** The address of a picture cut to a tile this size, sharp on a double-density screen. */
export function photo(picture: Picture, width: number, height: number): string {
  const cut = height > width ? picture.tall : picture.wide;
  const focus = cut ? `&crop=focalpoint&fp-x=${cut[0]}&fp-y=${cut[1]}&fp-z=${cut[2]}` : "";
  return `https://images.unsplash.com/photo-${picture.file}?auto=format&fit=crop&q=70&w=${width * 2}&h=${height * 2}${focus}`;
}
