import data from './public-calendar-data/world.json' with {type:'json'};

type WorldDay = {title:string; source:string; aliases?:readonly string[]};

// Use explicit reviewed dates so movable days are not copied to the same
// month and day next year. A catalog item owns its citation and aliases.
const catalog: Record<string, WorldDay> = data.catalog;
export const worldDays: Record<string, readonly WorldDay[]> = Object.fromEntries(
  Object.entries(data.dates).map(([date, ids]) => [date, ids.map(id => catalog[id])]),
);
