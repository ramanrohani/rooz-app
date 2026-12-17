import {sources} from './public-calendar-holidays';
import {
  officialObservances, observanceAliases, observanceTraditions,
  officialHolidayComponents, holidayTraditions, type CalendarTradition,
} from './public-calendar-observances';
import {worldDays} from './public-calendar-world';
import {culturalWorldDays} from './public-calendar-world-cultural';
import {calendarStyle} from './public-calendar-art';

export const yearPaths = ['/calendar/1405','/calendar/1406'];
export const types = {iran:'مناسبت ایرانی',islamic:'مناسبت اسلامی',world:'مناسبت جهانی',holiday:'تعطیل رسمی ایران'};
const traditions:Record<CalendarTradition,'iran'|'islamic'|'world'> = {iranian:'iran',islamic:'islamic',international:'world'};
export type EventEntry = {
  name:string;
  kind:'iran'|'islamic'|'world';
  holiday:boolean;
  aliases:readonly string[];
  source?:string;
  note?:string;
  inIranCalendar:boolean;
};
export type YearDate = {key:string; date:string; long:string; entries:EventEntry[]; friday:boolean; holiday:string};
type YearMonth = {name:string; days:YearDate[]};
export type Filter = {query:string; kind:string};
export const escape = (s:string) => s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
export const digits = (s:string|number) => String(s).replace(/\d/g, n=>'۰۱۲۳۴۵۶۷۸۹'[Number(n)]);

export function loose(text:string) {
  return text.normalize('NFKC').toLowerCase().replace(/[يى]/g,'ی').replace(/ك/g,'ک')
    .replace(/[آأإ]/g,'ا').replace(/[ۀة]/g,'ه').replace(/[۰-۹]/g,n=>String(n.charCodeAt(0)-1776))
    .replace(/[٠-٩]/g,n=>String(n.charCodeAt(0)-1632))
    .replace(/[\p{M}ـ]/gu,'').replace(/[\p{P}\p{Cf}\s]+/gu,' ').trim();
}

export const normal = (text:string) => loose(text).replace(/\s/g,'');
export function matchQuality(entry:EventEntry, needle:string) {
  if (!needle) return 0;
  const title = normal(entry.name);
  const aliases = entry.aliases.map(normal);
  if (title===needle || aliases.includes(needle)) return 0;
  if (title.startsWith(needle) || aliases.some(a=>a.startsWith(needle))) return 1;
  return [title,...aliases].some(a=>a.includes(needle)) ? 2 : -1;
}

// Explicit equivalence from the review catalog. General search aliases are not
// valid de-duplication keys: روز زمین پاک and روز جهانی زمین have different scopes.
const internationalVariants:Record<string,string> = {
  'روز جهانی هواپیمایی':'روز جهانی هوانوردی غیرنظامی',
  'روز جهانی مبارزه با ایدز':'روز جهانی ایدز',
  'روز جهانی بیابان‌زدایی':'روز جهانی مقابله با بیابان‌زایی و خشکسالی',
  'روز جهانی مبارزه با مواد مخدر':'روز جهانی مبارزه با سوءمصرف و قاچاق مواد مخدر',
};

// Rajab starts are transcribed from the Hijri column of the final official
// Tehran University calendars, not calculated from a lunar-date conversion.
// The 1405 Raghaib evening is separately dated by the published shrine programme;
// it is an observance, not a statutory holiday or a prediction for other years.
const rajabStarts: Record<string,string> = {
  '1405-09-20':'https://www.avazehgostar.com/file/pdf/calendar_1405#page=11',
  '1406-09-09':sources[1406],
};
const rajabAliases = ['ماه رجب','رجب','شروع ماه رجب','اول ماه رجب','اول رجب','شروع رجب','حلول ماه رجب','دعای ماه رجب'];
const wishesAliases = ['لیله الرغائب','لیلة الرغائب','لیلهٔ رغائب','شب لیله الرغائب'];

export function entriesFor(jalali:string, key:string, publicWorldTitles?:ReadonlySet<string>) {
  const entries:EventEntry[] = [];
  function addNationalRecord(name:string, kind:CalendarTradition, holiday:boolean) {
    entries.push({name,kind:traditions[kind],holiday,aliases:observanceAliases[name] ?? [],inIranCalendar:true});
  }
  for (const name of officialHolidayComponents[jalali] ?? []) addNationalRecord(name,holidayTraditions[name],true);
  for (const name of officialObservances[jalali] ?? []) {
    if (!entries.some(e=>e.name===name)) addNationalRecord(name,observanceTraditions[name],false);
  }
  // Match the same occasion within this date only. The local and international
  // versions of e.g. Girls' Day on different dates must remain discoverable.
  const world = [...(worldDays[key] ?? []),...(publicWorldTitles?culturalWorldDays[key] ?? []:[])];
  if (publicWorldTitles) {
    if (Object.hasOwn(rajabStarts,jalali)) entries.push({
      name:'آغاز ماه رجب', kind:'islamic', holiday:false, inIranCalendar:true,
      aliases:rajabAliases, source:rajabStarts[jalali],
    });
    if (jalali==='1405-09-26') entries.push({
      name:'شب آرزوها (لیلة‌الرغائب)', kind:'islamic', holiday:false, inIranCalendar:false,
      aliases:wishesAliases, source:'https://mehrnews.com/x3dTgb',
      note:'غروب پنجشنبه ۲۶ آذر تا بامداد جمعه ۲۷ آذر ۱۴۰۵؛ مناسبت مذهبی است و تعطیل رسمی نیست.',
    });
  }
  for (const {title,aliases=[],source} of world) {
    const same = entries.find(e => e.kind==='world' && (e.name===title||internationalVariants[e.name]===title ||
      publicWorldTitles && (e.name==='آغاز سال میلادی'&&title==='آغاز سال نو میلادی' ||
        e.name==='میلاد عیسی مسیح'&&title==='کریسمس در سنت مسیحیان غربی')));
    if (same) {
      same.aliases = [...new Set([same.name,...same.aliases,...aliases])].filter(n=>n!==title);
      same.name = title;
      same.source = source;
    } else {
      entries.push({name:title,kind:'world',aliases,source,holiday:false,inIranCalendar:false});
    }
  }
  if (!publicWorldTitles) return entries;
  for (const entry of entries) {
    if (entry.name==='روز جهانی کودک' && entry.inIranCalendar && !entry.source) {
      entry.name='روز جهانی کودک (در تقویم ایران)';
      entry.aliases=[...entry.aliases,'روز جهانی کودک'];
      entry.kind='iran';
    }
  }
  return entries.filter(e=>e.kind!=='world'||publicWorldTitles.has(e.name));
}

export const yearLinks = (current='') => `<div class="years">
  ${yearPaths.map(path => `<a href="${path}"${path===current?' aria-current="page"':''}>مناسبت‌های ${digits(path.slice(-4))}</a>`).join('')}
</div>`;

export function filterFrom(params:URLSearchParams) {
  const query = (params.get('q')||'').trim();
  const kind = params.get('kind')||'';
  if (query.length>80 || params.getAll('q').length>1 || params.getAll('kind').length>1 || (kind && !Object.hasOwn(types,kind))) return null;
  return {query,kind};
}

function searchForm(path:string, {query,kind}:Filter) {
  const options = Object.entries(types).map(([id,label]) =>
    `<option value="${id}"${kind===id?' selected':''}>${label}</option>`).join('');
  return `<form role="search" action="${path}" method="get">
    <label>نام مناسبت<input type="search" maxlength="80" name="q" placeholder="مثلاً روز دختر یا روز مهندس" value="${escape(query)}"></label>
    <label>نوع مناسبت<select name="kind"><option value="">همه</option>${options}</select></label>
    <button type="submit">جست‌وجو</button>${query||kind?`<a class="back" href="${path}">پاک کردن</a>`:''}
  </form>`;
}

function eventRow(day:YearDate,entry:EventEntry) {
  const {name,kind,aliases,source} = entry;
  const unChild = kind==='world'&&name==='روز جهانی کودک';
  const badge = {iran:'mint',islamic:'lilac',world:'blue'}[kind];
  const more = aliases[0] ? ` <span class="alias">(${escape(aliases[0])})</span>`:'';
  const from = source ? `<a href="${escape(source)}" aria-label="منبع ${escape(name)}">منبع</a>`:'';
  const status = entry.holiday?'<span class="tag rose">تعطیل رسمی ایران</span>':
    day.holiday?'هم‌زمان با تعطیلی رسمی':day.friday?'جمعه':'غیرتعطیل';
  const also = kind==='world'&&entry.inIranCalendar?'در تقویم ایران':'';
  return `<li class="event">
    <div><h3>${escape(name)}${unChild?' (یونیسف)':''}${more}</h3>
      <a href="/calendar?date=${day.key}" rel="nofollow"><time datetime="${day.key}">${day.long}</time></a>
      ${unChild?'<span> · ۲۰ نوامبر</span>':''} <bdi dir="ltr">${day.key}</bdi>${entry.note?`<p class="hint">${escape(entry.note)}</p>`:''}</div>
    <div><span class="tag ${badge}">${types[kind]}</span>${also} ${status} ${from}</div>
  </li>`;
}

export function yearView(url:URL,filter:Filter,months:YearMonth[],meta:string) {
  const path = url.pathname;
  const year = Number(path.slice(-4));
  const needle = normal(filter.query);
  const scoped = (entry:EventEntry) => !filter.kind||entry.kind===filter.kind||(filter.kind==='holiday'&&entry.holiday);
  const hasExact = Boolean(needle) && months.some(m=>m.days.some(d=>d.entries.some(e=>scoped(e)&&matchQuality(e,needle)===0)));
  const sections = months.map((month,i) => {
    const rows = month.days.flatMap(day => day.entries
      .filter(entry => scoped(entry) && (hasExact ? matchQuality(entry,needle)===0 : matchQuality(entry,needle)>=0))
      .map(entry => eventRow(day,entry)));
    return {id:'month-'+(i+1),name:month.name,rows};
  }).filter(m=>m.rows.length);
  const jump = sections.map(m=>`<a href="#${m.id}">${m.name}</a>`).join('');
  const list = sections.map(m=>`<section id="${m.id}" class="panel">
    <h2>${m.name} ${digits(year)}</h2><ul>${m.rows.join('')}</ul><a class="back" href="#search">بازگشت به جست‌وجو</a></section>`).join('');
  const title = `تقویم ${digits(year)}؛ تعطیلات رسمی و مناسبت‌های ایرانی، اسلامی و جهانی`;
  return `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${title} | روزاما</title>
    <meta name="description" content="تاریخ روز دختر، روز مهندس، روز مادر، شب یلدا و دیگر مناسبت‌های سال ${digits(year)} را به شمسی و میلادی ببینید.">
    ${meta}<style>${calendarStyle}</style>
  </head><body>
    <header><a class="brand" href="/"><span aria-hidden="true">✦</span>روزاما</a>
      <a class="login" href="/calendar">تقویم امروز</a></header>
    <main class="annual">
      <section class="panel" id="search"><h1>${title}</h1>
        <p class="hint">فقط مناسبت‌های جهانی برگزیده نمایش داده می‌شوند. این مناسبت‌ها به‌خودی‌خود تعطیل رسمی ایران نیستند. تاریخ‌های قمری ممکن است با اعلام رسمی تغییر کنند.</p>
        ${yearLinks(path)}${searchForm(path,filter)}
        <a class="back" href="${sources[year]}">تقویم رسمی ${digits(year)} مرکز تقویم دانشگاه تهران (PDF)</a>
      </section>
      ${jump?`<nav aria-label="ماه‌های دارای نتیجه" class="months">${jump}</nav>`:'<p>مناسبتی پیدا نشد. املای دیگری را امتحان کنید.</p>'}
      ${list}
    </main>
    <footer><a href="/calendar">تقویم فارسی</a><a href="/privacy">حریم خصوصی</a><a href="/support">پشتیبانی</a></footer>
  </body></html>`;
}
