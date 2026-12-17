// Solar Hijri civil dates, checked against the final annual Iranian calendars:
// University of Tehran, Institute of Geophysics, Calendar Center (calendar.ut.ac.ir).
// 1405: Calendar-1405, pp. 3–14; 1406: Calendar-1406-Edited, pp. 4–15.
// Retain published dates for lunar observances; never extrapolate them to other years.
// Only calendar holidays are included, not weekly Fridays or ad-hoc closures.
// Coincident holidays share a date. Occasions are a selection and not days off.
export const sources: Record<number, string> = {
  1405: 'https://calendar.ut.ac.ir/documents/2139738/7092644/Calendar-1405.pdf/64228cbb-f4de-dc32-4d2b-57db3c8e322f?t=1761972997587',
  1406: 'https://calendar.ut.ac.ir/documents/2139738/7092644/Calendar-1406-Edited.pdf/5544e23e-f7e7-50f7-4cbf-48ece1c607a2?t=1794908705458',
};

import {officialHolidayComponents} from './public-calendar-observances';

export const holidays: Record<string,string> = Object.fromEntries(
  Object.entries(officialHolidayComponents).map(([key,names])=>[key,names.join('، ')]),
);
