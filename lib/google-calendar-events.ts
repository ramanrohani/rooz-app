import { digest } from './multiuser-auth';

export type GoogleDateTime = {
 date?: string;
 dateTime?: string;
 timeZone?: string;
};

export type GoogleAttendee = {
 self?: boolean;
 responseStatus?: string;
};

export type GoogleApiEvent = {
 id?: string;
 status?: string;
 etag?: string;
 updated?: string;
 summary?: string;
 description?: string;
 location?: string;
 transparency?: string;
 start?: GoogleDateTime;
 end?: GoogleDateTime;
 recurrence?: string[];
 recurringEventId?: string;
 originalStartTime?: GoogleDateTime;
 attendees?: GoogleAttendee[];
 extendedProperties?: {
  private?: Record<string, string>;
 };
};

export type NormalizedCalendarEvent = {
 title: string;
 date: string;
 end_date: string;
 all_day: boolean;
 ends_at_midnight?: boolean;
 start: string;
 end: string;
 end_time_final?: string;
 notes: string;
 category: string;
 color: string;
 visibility: 'busy' | 'details';
 shared: number;
 repeat_rule: string;
 repeat_until: string;
 rrule_raw?: string[];
 recurrence_readonly?: boolean;
 recurrence_unsupported?: boolean;
 excluded_occurrence_dates?: string[];
 is_recurrence_exception?: boolean;
 recurring_event_id?: string;
 reminder_minutes: number;
 invitation_status: string;
 transparency: 'opaque' | 'transparent';
 external_source?: 'google';
 calendar_name?: string;
 read_only_remote?: boolean;
 source_timezone?: string;
 google_start_iso?: string;
 google_end_iso?: string;
 google_sync?: boolean;
 has_conflict?: boolean;
};

const tehranPartsFormatter = new Intl.DateTimeFormat('en-CA', {
 timeZone: 'Asia/Tehran',
 year: 'numeric',
 month: '2-digit',
 day: '2-digit',
 hour: '2-digit',
 minute: '2-digit',
 second: '2-digit',
 hourCycle: 'h23',
});

export function addIsoDays(dateStr: string, days: number): string {
 const [y, m, d] = dateStr.split('-').map(Number);
 const dt = new Date(Date.UTC(y, m - 1, d + days, 12, 0, 0));
 return dt.toISOString().slice(0, 10);
}

export function isValidIsoDate(value: unknown): value is string {
 if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
 const t = Date.parse(value + 'T00:00:00Z');
 return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === value;
}

function zonedLocalToEpochMs(localDateTime: string, timeZone: string): number {
 const m = localDateTime.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/);
 if (!m) return Number.NaN;
 const [, ys, ms, ds, hs, mins, secs] = m;
 const targetUtc = Date.UTC(Number(ys), Number(ms) - 1, Number(ds), Number(hs), Number(mins), Number(secs || '0'));
 let tz = 'Asia/Tehran';
 try {
  new Intl.DateTimeFormat('en-CA', { timeZone });
  tz = timeZone;
 } catch {
  tz = 'Asia/Tehran';
 }
 const fmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: tz,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
 });
 // Two-pass refinement handles DST fold/gap boundaries cleanly.
 let guess = targetUtc;
 for (let pass = 0; pass < 2; pass++) {
  const parts = Object.fromEntries(fmt.formatToParts(new Date(guess)).map(p => [p.type, p.value]));
  const observed = Date.UTC(
   Number(parts.year),
   Number(parts.month) - 1,
   Number(parts.day),
   Number(parts.hour === '24' ? '00' : parts.hour),
   Number(parts.minute),
   Number(parts.second)
  );
  guess += targetUtc - observed;
 }
 return guess;
}

export function parseGoogleInstantMs(dt: GoogleDateTime | undefined, fallbackTimeZone = 'Asia/Tehran'): number | null {
 if (!dt?.dateTime) return null;
 const raw = dt.dateTime.trim();
 if (/(?:Z|[+-]\d{2}:\d{2}|[+-]\d{4})$/i.test(raw)) {
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : null;
 }
 const ms = zonedLocalToEpochMs(raw, dt.timeZone || fallbackTimeZone);
 return Number.isFinite(ms) ? ms : null;
}

export function instantToTehran(ms: number): { date: string; time: string } {
 const parts = Object.fromEntries(tehranPartsFormatter.formatToParts(new Date(ms)).map(p => [p.type, p.value]));
 const hour = parts.hour === '24' ? '00' : parts.hour;
 return {
  date: `${parts.year}-${parts.month}-${parts.day}`,
  time: `${hour}:${parts.minute}`,
 };
}

export function tehranDateTimeToIso(date: string, time: string): string {
 const ms = zonedLocalToEpochMs(`${date}T${time}:00`, 'Asia/Tehran');
 if (!Number.isFinite(ms)) return `${date}T${time}:00+03:30`;
 const offsetMin = Math.round((zonedWallUtcMs(ms, 'Asia/Tehran') - ms) / 60000);
 const sign = offsetMin >= 0 ? '+' : '-';
 const abs = Math.abs(offsetMin);
 const oh = String(Math.floor(abs / 60)).padStart(2, '0');
 const om = String(abs % 60).padStart(2, '0');
 return `${date}T${time}:00${sign}${oh}:${om}`;
}

function zonedWallUtcMs(ms: number, timeZone: string): number {
 const fmt = new Intl.DateTimeFormat('en-CA', {
  timeZone,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
 });
 const parts = Object.fromEntries(fmt.formatToParts(new Date(ms)).map(p => [p.type, p.value]));
 return Date.UTC(
  Number(parts.year),
  Number(parts.month) - 1,
  Number(parts.day),
  Number(parts.hour === '24' ? '00' : parts.hour),
  Number(parts.minute),
  Number(parts.second)
 );
}

const DAY_CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'] as const;

function parseUntilDate(untilRaw: string): string {
 const clean = untilRaw.trim();
 const m = clean.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/);
 if (!m) return '';
 const [, y, mo, d, h, mi, s, z] = m;
 if (!h) return `${y}-${mo}-${d}`;
 const iso = `${y}-${mo}-${d}T${h}:${mi}:${s}${z ? 'Z' : ''}`;
 const ms = z ? Date.parse(iso) : zonedLocalToEpochMs(iso, 'Asia/Tehran');
 return Number.isFinite(ms) ? instantToTehran(ms).date : `${y}-${mo}-${d}`;
}

export function parseGoogleRecurrence(
 recurrence: string[] | undefined,
 startDate: string
): {
 repeat_rule: string;
 repeat_until: string;
 rrule_raw?: string[];
 recurrence_readonly: boolean;
 recurrence_unsupported: boolean;
 exdates: string[];
} {
 if (!Array.isArray(recurrence) || recurrence.length === 0) {
  return { repeat_rule: 'none', repeat_until: '', recurrence_readonly: false, recurrence_unsupported: false, exdates: [] };
 }
 const rruleLine = recurrence.find(line => /^RRULE:/i.test(line));
 const exdates: string[] = [];
 for (const line of recurrence) {
  if (/^EXDATE/i.test(line)) {
   const idx = line.indexOf(':');
   if (idx > -1) {
    for (const token of line.slice(idx + 1).split(',')) {
     const d = parseUntilDate(token);
     if (d) exdates.push(d);
    }
   }
  }
 }
 if (!rruleLine) {
  return {
   repeat_rule: 'none',
   repeat_until: '',
   rrule_raw: recurrence,
   recurrence_readonly: true,
   recurrence_unsupported: true,
   exdates,
  };
 }
 const kv = Object.fromEntries(
  rruleLine
   .replace(/^RRULE:/i, '')
   .split(';')
   .map(part => {
    const eq = part.indexOf('=');
    return eq > -1 ? [part.slice(0, eq).toUpperCase(), part.slice(eq + 1).toUpperCase()] : [part.toUpperCase(), ''];
   })
 );
 const unsupportedKeys = ['BYSETPOS', 'BYYEARDAY', 'BYWEEKNO', 'BYHOUR', 'BYMINUTE', 'BYSECOND'];
 const hasUnsupported = unsupportedKeys.some(k => k in kv) || !['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(kv.FREQ || '');
 if (hasUnsupported) {
  return {
   repeat_rule: 'none',
   repeat_until: '',
   rrule_raw: recurrence,
   recurrence_readonly: true,
   recurrence_unsupported: true,
   exdates,
  };
 }
 const interval = Number(kv.INTERVAL || '1');
 const until = kv.UNTIL ? parseUntilDate(kv.UNTIL) : '';
 const hasCount = Boolean(kv.COUNT);
 const hasExtraLines = recurrence.some(line => !/^RRULE:/i.test(line));
 const startDow = new Date(startDate + 'T12:00:00Z').getUTCDay();
 const startDom = Number(startDate.slice(8, 10));

 if (interval === 1 && !hasCount && !hasExtraLines) {
  if (kv.FREQ === 'DAILY' && !kv.BYDAY && !kv.BYMONTH && !kv.BYMONTHDAY) {
   return { repeat_rule: 'daily', repeat_until: until, rrule_raw: recurrence, recurrence_readonly: false, recurrence_unsupported: false, exdates };
  }
  if (kv.FREQ === 'WEEKLY') {
   const byDays = kv.BYDAY ? kv.BYDAY.split(',').filter(Boolean).sort((a, b) => a.localeCompare(b, 'en')) : [];
   if (byDays.join(',') === 'MO,SA,SU,TH,TU,WE') {
    return {
     repeat_rule: 'daily_except_friday',
     repeat_until: until,
     rrule_raw: recurrence,
     recurrence_readonly: false,
     recurrence_unsupported: false,
     exdates,
    };
   }
   if (byDays.length === 0 || (byDays.length === 1 && byDays[0] === DAY_CODES[startDow])) {
    return { repeat_rule: 'weekly', repeat_until: until, rrule_raw: recurrence, recurrence_readonly: false, recurrence_unsupported: false, exdates };
   }
  }
  if (kv.FREQ === 'MONTHLY' && !kv.BYDAY && (!kv.BYMONTHDAY || Number(kv.BYMONTHDAY) === startDom)) {
   return { repeat_rule: 'monthly', repeat_until: until, rrule_raw: recurrence, recurrence_readonly: false, recurrence_unsupported: false, exdates };
  }
 }

 return {
  repeat_rule: 'custom_rrule',
  repeat_until: until,
  rrule_raw: recurrence,
  recurrence_readonly: true,
  recurrence_unsupported: false,
  exdates,
 };
}

export function buildGoogleRecurrence(event: {
 repeat_rule?: string;
 repeat_until?: string;
 rrule_raw?: string[];
 recurrence_readonly?: boolean;
}): string[] | undefined {
 if (event.recurrence_readonly && Array.isArray(event.rrule_raw) && event.rrule_raw.length > 0) {
  return event.rrule_raw;
 }
 const rule = event.repeat_rule || 'none';
 if (rule === 'none') return undefined;
 const untilSuffix =
  event.repeat_until && isValidIsoDate(event.repeat_until)
   ? `;UNTIL=${event.repeat_until.replaceAll('-', '')}T235959Z`
   : '';
 if (rule === 'daily') return [`RRULE:FREQ=DAILY${untilSuffix}`];
 if (rule === 'daily_except_friday') return [`RRULE:FREQ=WEEKLY;BYDAY=SA,SU,MO,TU,WE,TH${untilSuffix}`];
 if (rule === 'weekly') return [`RRULE:FREQ=WEEKLY${untilSuffix}`];
 if (rule === 'monthly') return [`RRULE:FREQ=MONTHLY${untilSuffix}`];
 if (Array.isArray(event.rrule_raw) && event.rrule_raw.length > 0) return event.rrule_raw;
 return undefined;
}

export function expandCustomRruleDates(
 startDate: string,
 rruleLines: string[] | undefined,
 from: string,
 to: string,
 excludedDates: Set<string>
): string[] {
 if (!Array.isArray(rruleLines) || !rruleLines.length) {
  return startDate >= from && startDate <= to && !excludedDates.has(startDate) ? [startDate] : [];
 }
 const rruleLine = rruleLines.find(l => /^RRULE:/i.test(l));
 if (!rruleLine) {
  return startDate >= from && startDate <= to && !excludedDates.has(startDate) ? [startDate] : [];
 }
 const kv = Object.fromEntries(
  rruleLine
   .replace(/^RRULE:/i, '')
   .split(';')
   .map(part => {
    const eq = part.indexOf('=');
    return eq > -1 ? [part.slice(0, eq).toUpperCase(), part.slice(eq + 1).toUpperCase()] : [part.toUpperCase(), ''];
   })
 );
 const freq = kv.FREQ || '';
 const interval = Math.max(1, Number(kv.INTERVAL || '1'));
 const maxCount = kv.COUNT ? Math.max(1, Number(kv.COUNT)) : Infinity;
 const until = kv.UNTIL ? parseUntilDate(kv.UNTIL) : '';
 const effectiveTo = until && until < to ? until : to;
 if (effectiveTo < startDate || effectiveTo < from) return [];

 const byDayTokens = kv.BYDAY ? kv.BYDAY.split(',').filter(Boolean) : [];
 const byDayNums = byDayTokens
  .map(tok => {
   const m = tok.match(/^([+-]?\d+)?(SU|MO|TU|WE|TH|FR|SA)$/);
   return m ? { ord: m[1] ? Number(m[1]) : 0, dow: DAY_CODES.indexOf(m[2] as (typeof DAY_CODES)[number]) } : null;
  })
  .filter(Boolean) as { ord: number; dow: number }[];
 const byMonthDays = kv.BYMONTHDAY ? kv.BYMONTHDAY.split(',').map(Number).filter(Number.isFinite) : [];
 const byMonths = kv.BYMONTH ? kv.BYMONTH.split(',').map(Number).filter(Number.isFinite) : [];

 const [sy, sm, sd] = startDate.split('-').map(Number);
 const startEpoch = Date.UTC(sy, sm - 1, sd, 12, 0, 0);
 const [ey, em, ed] = effectiveTo.split('-').map(Number);
 const endEpoch = Date.UTC(ey, em - 1, ed, 12, 0, 0);
 const maxDays = Math.min(1462, Math.round((endEpoch - startEpoch) / 86400000));
 if (maxDays < 0) return [];

 const out: string[] = [];
 let count = 0;
 const startWeekFloor = startEpoch - new Date(startEpoch).getUTCDay() * 86400000;

 for (let i = 0; i <= maxDays && count < maxCount; i++) {
  const curMs = startEpoch + i * 86400000;
  const cur = new Date(curMs);
  const dateStr = cur.toISOString().slice(0, 10);
  const curMonth = cur.getUTCMonth() + 1;
  const curDom = cur.getUTCDate();
  const curDow = cur.getUTCDay();

  if (byMonths.length > 0 && !byMonths.includes(curMonth)) continue;

  let matches = false;
  if (freq === 'DAILY') {
   matches = i % interval === 0 && (byDayNums.length === 0 || byDayNums.some(b => b.dow === curDow));
  } else if (freq === 'WEEKLY') {
   const curWeekFloor = curMs - curDow * 86400000;
   const weekDiff = Math.round((curWeekFloor - startWeekFloor) / (7 * 86400000));
   if (weekDiff >= 0 && weekDiff % interval === 0) {
    matches = byDayNums.length > 0 ? byDayNums.some(b => b.dow === curDow) : curDow === new Date(startEpoch).getUTCDay();
   }
  } else if (freq === 'MONTHLY') {
   const monthDiff = (cur.getUTCFullYear() - sy) * 12 + (curMonth - sm);
   if (monthDiff >= 0 && monthDiff % interval === 0) {
    if (byMonthDays.length > 0) {
     matches = byMonthDays.includes(curDom);
    } else if (byDayNums.length > 0) {
     matches = byDayNums.some(b => {
      if (b.dow !== curDow) return false;
      if (b.ord === 0) return true;
      if (b.ord > 0) return Math.ceil(curDom / 7) === b.ord;
      const daysInMonth = new Date(Date.UTC(cur.getUTCFullYear(), curMonth, 0)).getUTCDate();
      return Math.ceil((daysInMonth - curDom + 1) / 7) === Math.abs(b.ord);
     });
    } else {
     matches = curDom === sd;
    }
   }
  } else if (freq === 'YEARLY') {
   const yearDiff = cur.getUTCFullYear() - sy;
   if (yearDiff >= 0 && yearDiff % interval === 0) {
    const monthOk = byMonths.length > 0 ? byMonths.includes(curMonth) : curMonth === sm;
    const dayOk = byMonthDays.length > 0 ? byMonthDays.includes(curDom) : curDom === sd;
    matches = monthOk && dayOk;
   }
  }

  if (!matches) continue;
  count++;
  if (dateStr >= from && dateStr <= effectiveTo && !excludedDates.has(dateStr)) {
   out.push(dateStr);
  }
 }
 return out;
}

export function extractOriginalStartDate(orig: GoogleDateTime | undefined, fallbackTimeZone = 'Asia/Tehran'): string {
 if (!orig) return '';
 if (orig.date && isValidIsoDate(orig.date)) return orig.date;
 const ms = parseGoogleInstantMs(orig, fallbackTimeZone);
 return ms !== null ? instantToTehran(ms).date : '';
}

export function normalizeGoogleEventToRooz(
 gEvent: GoogleApiEvent,
 options: {
  calendarTimeZone?: string;
  calendarName?: string;
  calendarColor?: string;
  isWritable?: boolean;
  existingVisibility?: 'busy' | 'details';
  existingCategory?: string;
  existingColor?: string;
  existingExcludedDates?: string[];
 } = {}
): NormalizedCalendarEvent | null {
 const calTz = options.calendarTimeZone || 'Asia/Tehran';
 const title = String(gEvent.summary || '').trim().slice(0, 100) || 'رویداد بدون عنوان';
 const rawDesc = typeof gEvent.description === 'string' ? gEvent.description : '';
 const rawLoc = typeof gEvent.location === 'string' && gEvent.location.trim() ? `مکان: ${gEvent.location.trim()}` : '';
 const combinedNotes = [rawDesc.trim(), rawLoc].filter(Boolean).join('\n').slice(0, 3000);
 const transparency: 'opaque' | 'transparent' = gEvent.transparency === 'transparent' ? 'transparent' : 'opaque';
 const selfAttendee = Array.isArray(gEvent.attendees) ? gEvent.attendees.find(a => a?.self) : undefined;
 const declinedSelf = selfAttendee?.responseStatus === 'declined';

 let date = '';
 let endDate = '';
 let allDay = false;
 let endsAtMidnight = false;
 let start = '09:00';
 let end = '10:00';
 let endTimeFinal: string | undefined;
 let googleStartIso: string | undefined;
 let googleEndIso: string | undefined;

 if (gEvent.start?.date && isValidIsoDate(gEvent.start.date)) {
  allDay = true;
  date = gEvent.start.date;
  const exclusiveEnd = gEvent.end?.date && isValidIsoDate(gEvent.end.date) ? gEvent.end.date : addIsoDays(date, 1);
  const inclusiveEnd = addIsoDays(exclusiveEnd, -1);
  endDate = inclusiveEnd >= date ? inclusiveEnd : date;
  start = '00:00';
  end = '23:59';
 } else {
  const startMs = parseGoogleInstantMs(gEvent.start, calTz);
  if (startMs === null) return null;
  const rawEndMs = parseGoogleInstantMs(gEvent.end, calTz);
  const endMs = rawEndMs !== null && rawEndMs >= startMs ? rawEndMs : startMs + 3600_000;
  googleStartIso = new Date(startMs).toISOString();
  googleEndIso = new Date(endMs).toISOString();
  const sTehran = instantToTehran(startMs);
  const eTehran = instantToTehran(endMs);
  date = sTehran.date;
  start = sTehran.time;
  if (eTehran.date === sTehran.date) {
   endDate = date;
   if (eTehran.time > start) {
    end = eTehran.time;
   } else {
    const startMin = Number(start.slice(0, 2)) * 60 + Number(start.slice(3));
    const bumped = Math.min(23 * 60 + 59, Math.max(startMin + 1, startMin + 15));
    end = bumped > startMin ? `${String(Math.floor(bumped / 60)).padStart(2, '0')}:${String(bumped % 60).padStart(2, '0')}` : '23:59';
    if (start === '23:59') start = '23:45';
   }
  } else if (eTehran.time === '00:00' && eTehran.date === addIsoDays(sTehran.date, 1)) {
   // Exact midnight boundary at the end of startDate.
   endDate = date;
   endsAtMidnight = true;
   end = '23:59';
   if (start === '23:59') start = '23:45';
  } else {
   // Multi-day timed event spanning midnight.
   endDate = eTehran.time === '00:00' ? addIsoDays(eTehran.date, -1) : eTehran.date;
   end = '23:59';
   if (start === '23:59') start = '23:45';
   endTimeFinal = eTehran.time === '00:00' ? '23:59' : eTehran.time;
  }
 }

 const rec = parseGoogleRecurrence(gEvent.recurrence, date);
 const mergedExcluded = Array.from(new Set([...(options.existingExcludedDates || []), ...rec.exdates])).sort((a, b) => a.localeCompare(b, 'en'));

 return {
  title,
  date,
  end_date: endDate,
  all_day: allDay,
  ...(endsAtMidnight ? { ends_at_midnight: true } : {}),
  start,
  end,
  ...(endTimeFinal ? { end_time_final: endTimeFinal } : {}),
  notes: combinedNotes,
  category: options.existingCategory || 'personal',
  color: options.existingColor || (options.calendarColor && /^#[0-9a-fA-F]{6}$/.test(options.calendarColor) ? options.calendarColor : '#AFCBE6'),
  // Default strictly to privacy-preserving 'busy' for partners unless user explicitly changed it.
  visibility: options.existingVisibility || 'busy',
  shared: 0,
  repeat_rule: rec.repeat_rule,
  repeat_until: rec.repeat_until,
  ...(rec.rrule_raw ? { rrule_raw: rec.rrule_raw } : {}),
  ...(rec.recurrence_readonly ? { recurrence_readonly: true } : {}),
  ...(rec.recurrence_unsupported ? { recurrence_unsupported: true } : {}),
  ...(mergedExcluded.length ? { excluded_occurrence_dates: mergedExcluded } : {}),
  ...(gEvent.recurringEventId ? { is_recurrence_exception: true, recurring_event_id: gEvent.recurringEventId } : {}),
  reminder_minutes: 0,
  invitation_status: declinedSelf ? 'declined' : 'none',
  transparency,
  external_source: 'google',
  calendar_name: options.calendarName || '',
  read_only_remote: options.isWritable === false,
  source_timezone: gEvent.start?.timeZone || calTz,
  ...(googleStartIso ? { google_start_iso: googleStartIso } : {}),
  ...(googleEndIso ? { google_end_iso: googleEndIso } : {}),
 };
}

export function roozEventToGooglePayload(
 event: Partial<NormalizedCalendarEvent> & { title: string; date: string; start: string; end: string },
 roozEventId: string,
 roozRecordKind: 'events' | 'goal_session' = 'events'
): Record<string, unknown> {
 const title = String(event.title || '').trim().slice(0, 100) || 'برنامه';
 // Never export partner metadata, comments, cycle data, or internal notes on goal sessions.
 const description = roozRecordKind === 'goal_session' ? '' : String(event.notes || '').slice(0, 3000);
 const transparency = event.transparency === 'transparent' ? 'transparent' : 'opaque';

 let startField: Record<string, string>;
 let endField: Record<string, string>;

 if (event.all_day) {
  const inclusiveEnd = event.end_date && event.end_date >= event.date ? event.end_date : event.date;
  startField = { date: event.date };
  endField = { date: addIsoDays(inclusiveEnd, 1) };
 } else if (event.ends_at_midnight && (!event.end_date || event.end_date === event.date)) {
  startField = { dateTime: tehranDateTimeToIso(event.date, event.start), timeZone: 'Asia/Tehran' };
  endField = { dateTime: tehranDateTimeToIso(addIsoDays(event.date, 1), '00:00'), timeZone: 'Asia/Tehran' };
 } else if (event.end_date && event.end_date > event.date) {
  const finalTime = event.end_time_final || event.end;
  startField = { dateTime: tehranDateTimeToIso(event.date, event.start), timeZone: 'Asia/Tehran' };
  endField = { dateTime: tehranDateTimeToIso(event.end_date, finalTime), timeZone: 'Asia/Tehran' };
 } else {
  startField = { dateTime: tehranDateTimeToIso(event.date, event.start), timeZone: 'Asia/Tehran' };
  endField = { dateTime: tehranDateTimeToIso(event.date, event.end), timeZone: 'Asia/Tehran' };
 }

 const recurrence = roozRecordKind === 'events' ? buildGoogleRecurrence(event) : undefined;

 return {
  summary: title,
  description,
  transparency,
  start: startField,
  end: endField,
  ...(recurrence ? { recurrence } : {}),
  extendedProperties: {
   private: {
    roozEventId,
    roozKind: roozRecordKind,
   },
  },
 };
}

export async function computeEventSyncHash(event: {
 title?: string;
 date?: string;
 end_date?: string;
 all_day?: boolean;
 start?: string;
 end?: string;
 end_time_final?: string;
 notes?: string;
 repeat_rule?: string;
 repeat_until?: string;
 rrule_raw?: string[];
 transparency?: string;
}): Promise<string> {
 const canonical = JSON.stringify({
  title: String(event.title || '').trim(),
  date: String(event.date || ''),
  end_date: String(event.end_date || event.date || ''),
  all_day: Boolean(event.all_day),
  start: String(event.start || ''),
  end: String(event.end || ''),
  end_time_final: String(event.end_time_final || ''),
  notes: String(event.notes || '').trim(),
  repeat_rule: String(event.repeat_rule || 'none'),
  repeat_until: String(event.repeat_until || ''),
  rrule_raw: Array.isArray(event.rrule_raw) ? event.rrule_raw : [],
  transparency: event.transparency === 'transparent' ? 'transparent' : 'opaque',
 });
 return digest(canonical);
}
