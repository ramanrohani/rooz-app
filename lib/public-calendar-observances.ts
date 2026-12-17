import data from './public-calendar-data/iran.json' with {type:'json'};

// Roozama index of featured Iranian official-calendar observances, including official appendices.
// Source: Calendar Center, Institute of Geophysics, University of Tehran; occasions approved by Iran's Public Culture Council.
// Calendar-1405: main printed tables pp. 3–14, appendices pp. 15–17.
// Calendar-1406-Edited: main printed tables pp. 4–15, appendices pp. 16–18.
// Short editorial labels, not a republication. The 1405–1406 index does not include any unofficial days or ad-hoc closures.
// Use holidays separately for legal closure. An official observance does not itself make a date a public holiday.
// Some short historical details are omitted; for the exact wording of the whole calendar, follow its PDF citation.
// Lunar and religious dates follow the published annual calendars, not an extrapolated Hijri formula.
// Classification is editorial: Iranian named days remain Iranian even when on the date of an Islamic observance.
// Public-holiday designation is independent from the tradition. E.g. Nowruz and Eid al-Fitr can share a date.
export type CalendarTradition = 'iranian' | 'islamic' | 'international';
type Section = 'main' | 'appendix' | 'professional';
type Occasion = {
  title: string;
  section?: Section;
  tradition?: CalendarTradition;
  aliases?: readonly string[];
  holidayTradition?: CalendarTradition;
};

const catalog = data.catalog as Record<string, Occasion>;

function groupDates(dates: Record<string, readonly string[]>): Record<string, readonly string[]> {
  return Object.fromEntries(Object.entries(dates).map(([date, ids]) => [date, ids.map(id => catalog[id].title)]));
}

function indexMetadata<K extends Exclude<keyof Occasion, 'title'>>(field: K) {
  const entries: [string, NonNullable<Occasion[K]>][] = [];
  for (const entry of Object.values(catalog)) {
    const value = entry[field];
    if (value !== undefined) entries.push([entry.title,value]);
  }
  return Object.fromEntries(entries);
}

export const officialObservances = groupDates(data.observances);
export const officialHolidayComponents = groupDates(data.holidays);
export const observanceAliases = indexMetadata('aliases');
export const observanceSections = indexMetadata('section');
export const observanceTraditions = indexMetadata('tradition');
export const holidayTraditions = indexMetadata('holidayTradition');
