import {tehranDateKey} from './calendar';
import {holidays, sources} from './public-calendar-holidays';
import {types, escape, digits, entriesFor, filterFrom, yearLinks, yearPaths, yearView} from './public-calendar-year';
import {calendarStyle, landscape} from './public-calendar-art';
import {publicWorldTitles, searchHub} from './public-calendar-hub';

// Stay outside the signed-in calendar: no user, session, event, or partner data.
// A launch review must explicitly approve an origin and enable the worker for
// that environment. Never derive a canonical URL from an incoming Host header.
const approvedOrigins: readonly string[] = [];
type CalendarEnvironment = {APP_ENV?: string; APP_ORIGIN?: string};
const persianDate = new Intl.DateTimeFormat('en-US-u-ca-persian', {
  timeZone:'UTC', year:'numeric', month:'numeric', day:'numeric',
});
const gregorianDate = new Intl.DateTimeFormat('en-GB', {
  timeZone:'UTC', year:'numeric', month:'long', day:'numeric',
});
const months = ['فروردین','اردیبهشت','خرداد','تیر','مرداد','شهریور','مهر','آبان','آذر','دی','بهمن','اسفند'];
const weekdays = ['شنبه','یکشنبه','دوشنبه','سه‌شنبه','چهارشنبه','پنجشنبه','جمعه'];
const dayMs = 86_400_000;
const pad = (value:number) => String(value).padStart(2, '0');
const iso = (date:Date) => date.toISOString().slice(0,10);
const midday = (key:string) => new Date(key + 'T12:00:00Z');
const plusDays = (date:Date, n:number) => new Date(date.getTime() + n * dayMs);
const weekday = (date:Date) => (date.getUTCDay()+1)%7;

function jalali(date:Date) {
  const {day,month,year} = Object.fromEntries(persianDate.formatToParts(date).map(p => [p.type, Number(p.value)]));
  return {day, month, year};
}

function validDate(input:string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input)) return false;
  const date = midday(input);
  if (!Number.isFinite(date.getTime()) || iso(date) !== input) return false;
  const {year} = jalali(date);
  return year >= 1300 && year <= 1499;
}

function firstOfMonth(date:Date) {
  return plusDays(date, 1-jalali(date).day);
}

function calendarMonth(selected:Date, today:string) {
  const first = firstOfMonth(selected);
  const previous = firstOfMonth(plusDays(first, -1));
  const next = firstOfMonth(plusDays(first, 32));
  const {year,month} = jalali(first);
  const name = months[month-1];
  const title = name + ' ' + digits(year);
  const count = (next.getTime() - first.getTime()) / dayMs;
  const days = Array.from({length:count}, (_,i) => {
    const d = plusDays(first, i);
    const key = iso(d);
    const date = `${year}-${pad(month)}-${pad(i+1)}`;
    const holiday = holidays[date];
    const entries = entriesFor(date,key,publicWorldTitles);
    const occasion = entries.map(e=>escape(e.name)).join('، ');
    const friday = weekday(d) === 6;
    const long = `${weekdays[weekday(d)]}، ${digits(i+1)} ${title}`;
    return {key, date, entries, num:digits(i+1), long, holiday, occasion, friday, isToday:key===today};
  });
  return {first, previous, next, year, name, title, days, selected:days[jalali(selected).day-1]};
}
type Month = ReturnType<typeof calendarMonth>;
type Day = Month['days'][number];

function dateLink(day:Day, selected:boolean) {
  const names = [day.isToday?'امروز':'', day.long, day.occasion, day.holiday?'تعطیل رسمی':'', selected?'انتخاب‌شده':''];
  const classes = ['day', day.friday||day.holiday?'red':'', day.isToday?'current':'', selected?'selected':''].filter(Boolean);
  return `<td><a class="${classes.join(' ')}" href="/calendar?date=${day.key}" rel="nofollow"
    aria-label="${names.filter(Boolean).join('، ')}"${day.isToday?' aria-current="date"':''}>
    <time datetime="${day.key}">${day.num}</time>${day.holiday?'<i aria-hidden="true"></i>':''}
  </a></td>`;
}

function grid(month:Month) {
  const headings = weekdays.map((name,i) => `<th scope="col" aria-label="${name}"><span>${name}</span><b aria-hidden="true">${'شیدسچپج'[i]}</b></th>`).join('');
  const cells = month.days.map(d => dateLink(d,d.key===month.selected.key));
  const blank = '<td></td>';
  cells.unshift(...Array(weekday(month.first)).fill(blank));
  while (cells.length%7) cells.push(blank);
  const rows = [];
  for (let i=0; i<cells.length; i+=7) rows.push(`<tr>${cells.slice(i,i+7).join('')}</tr>`);
  return `<table aria-labelledby="month"><thead><tr>${headings}</tr></thead>
    <tbody>${rows.join('')}</tbody></table>`;
}

function monthArrow(date:Date, next:boolean) {
  const title = next?'ماه بعد':'ماه قبل';
  const icon = `<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${next?'M15 5L8 12L15 19':'M9 5L16 12L9 19'}"/></svg>`;
  if (!validDate(iso(date))) return `<span class="arrow disabled" aria-hidden="true">${icon}</span>`;
  return `<a class="arrow" href="/calendar?date=${iso(date)}" rel="nofollow" aria-label="${title}" title="${title}">${icon}</a>`;
}

function events(month:Month) {
  const source = sources[month.year];
  if (!source) return '<p>تعطیلات و مناسبت‌ها فقط برای سال‌های ۱۴۰۵ و ۱۴۰۶ در دسترس‌اند. در این ماه فقط جمعه‌ها با رنگ قرمز مشخص شده‌اند.</p>';
  const rows = month.days.filter(d => d.occasion).map(d => `<li id="event-${d.key}">
    <a href="/calendar?date=${d.key}" rel="nofollow">
      <time datetime="${d.key}" class="${d.holiday?'rose':'mint'}">${d.num}</time>
      <span>${d.entries.map(e => `<span class="entry">${escape(e.name)}<small class="${e.kind}">${types[e.kind]}${e.holiday?' · تعطیل رسمی ایران':''}</small></span>`).join('')}</span>
    </a></li>`);
  const list = rows.length?`<ul tabindex="0" aria-label="مناسبت‌های ماه">${rows.join('')}</ul>`:'<p>در این ماه تعطیل رسمی یا مناسبت منتخبی ثبت نشده است.</p>';
  return `${list}
    <details><summary>منبع تقویم ${digits(month.year)}</summary>
    <a href="${source}">تقویم رسمی مرکز تقویم دانشگاه تهران (PDF)</a>
    <p>مناسبت‌های قمری بر اساس تقویم منتشرشده‌اند و ممکن است با اعلام رسمی تغییر کنند.</p></details>`;
}

function renderPage(month:Month, meta:string, hub:string) {
  const {selected,title} = month;
  const heading = `تقویم فارسی ${title} | ${selected.isToday?'امروز چندمه؟ تاریخ شمسی':'تاریخ شمسی'} و میلادی | روزاما`;
  const description = `${selected.isToday?'امروز به وقت تهران: ':''}${selected.long}. تقویم شمسی ${title}، تاریخ میلادی هر روز و تعطیلات و مناسبت‌های منتخب سال‌های ۱۴۰۵ و ۱۴۰۶ را بدون ثبت‌نام ببینید.`;
  return `<!doctype html>
<html lang="fa" dir="rtl"><head>
  <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#f7f7f0"><title>${heading}</title>
  <meta name="description" content="${description}">
  ${meta}
  <style>${calendarStyle}</style>
</head><body>
<header><a class="brand" href="/"><span aria-hidden="true">✦</span>روزاما</a>
  <h1>تقویم فارسی</h1><a class="login" href="/account?mode=login">ورود</a></header>
<main>
  <section class="banner" aria-labelledby="day-title">
    ${landscape}
    <div><p>${selected.isToday?'امروز به وقت تهران':'تاریخ انتخابی'}</p>
    <h2 id="day-title">${selected.long}</h2>
    <time dir="ltr" lang="en" datetime="${selected.key}">${gregorianDate.format(midday(selected.key))}</time>
    ${selected.occasion?`<p class="occasion">${escape(selected.entries[0].name)}${selected.holiday?' · تعطیل رسمی':''}
      ${selected.entries.length>1?`<a href="#event-${selected.key}">و ${digits(selected.entries.length-1)} مناسبت دیگر</a>`:''}</p>`:''}</div>
  </section>
  <div class="hub-jump"><a class="back" href="#calendar-search">جست‌وجوی تاریخ و مناسبت‌ها</a></div>
  <div class="columns">
    <section class="calendar panel">
      <nav aria-label="انتخاب ماه">
        ${monthArrow(month.previous,false)}<h2 id="month">${title}</h2>${monthArrow(month.next,true)}
        <a href="/calendar" class="today">امروز</a>
      </nav>
      ${grid(month)}
      <div class="legend"><span>قرمز: جمعه یا تعطیل</span><span>نقطه: تعطیل رسمی</span></div>
    </section>
    <aside class="panel">
      <h2>تعطیلات و مناسبت‌های منتخب</h2>
      ${events(month)}
      ${yearLinks()}
    </aside>
  </div>
  ${hub}
  <section class="cta"><div><h2>برنامه‌های خودت را به تقویم اضافه کن</h2>
    <p>با روزاما رویدادهایت را بنویس و برایشان یادآور بگذار.</p></div>
    <a href="/account?mode=register">ساخت تقویم شخصی</a></section>
</main><footer><a href="/">روزاما</a><a href="/privacy">حریم خصوصی</a><a href="/support">پشتیبانی</a></footer>
</body></html>`;
}

export function publicCalendar(request:Request, env:CalendarEnvironment, now=new Date()) {
  const url = new URL(request.url);
  const origin = env.APP_ORIGIN;
  const approved = env.APP_ENV === 'production' && origin === url.origin && approvedOrigins.includes(origin);
  const index = approved && !url.search;
  const headers = new Headers({
    'Content-Type':'text/html; charset=utf-8',
    'Content-Language':'fa',
    'Cache-Control':'no-store',
    'X-Robots-Tag':'noindex, nofollow',
    'X-Content-Type-Options':'nosniff',
    'Referrer-Policy':'same-origin',
    'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; font-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  });
  const reply = (status:number, body:string) => new Response(request.method==='HEAD'?null:body,{status,headers});
  if (!['GET','HEAD'].includes(request.method)) {
    headers.set('Allow','GET, HEAD');
    return reply(405,'');
  }
  if (url.pathname==='/sitemap.xml') {
    if (!index) return reply(404,'');
    headers.set('Content-Type','application/xml; charset=utf-8');
    headers.delete('X-Robots-Tag');
    return reply(200,`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${['/calendar',...yearPaths].map(path=>`<url><loc>${origin}${path}</loc></url>`).join('')}</urlset>`);
  }
  if (url.pathname !== '/calendar' && !yearPaths.includes(url.pathname)) return reply(404,'');
  const today = tehranDateKey(now);
  const canonical = approved?origin+url.pathname:'';
  const meta = `<meta name="robots" content="${index?'index,follow':'noindex,nofollow'}">
    ${canonical?`<link rel="canonical" href="${canonical}">`:''}`;
  if (yearPaths.includes(url.pathname)) {
    const filter = filterFrom(url.searchParams);
    if (!filter) return reply(400,'<a href="/calendar">بازگشت به تقویم</a>');
    const year = Number(url.pathname.slice(-4));
    let first = firstOfMonth(new Date(Date.UTC(year+621,2,25,12)));
    const yearMonths = months.map(() => {
      const month = calendarMonth(first,today);
      first = month.next;
      return month;
    });
    if (index) headers.delete('X-Robots-Tag');
    return reply(200,yearView(url,filter,yearMonths,meta));
  }
  const key = url.searchParams.get('date') ?? today;
  if (!validDate(key) || url.searchParams.getAll('date').length > 1) {
    return reply(400,'<!doctype html><html lang="fa" dir="rtl"><title>تاریخ نامعتبر</title><p>تاریخ نامعتبر یا خارج از بازهٔ ۱۳۰۰ تا ۱۴۹۹ است.</p><a href="/calendar">بازگشت به امروز</a></html>');
  }
  const filter=filterFrom(url.searchParams);
  if (!filter) return reply(400,'<a href="/calendar#calendar-search">بازگشت به جست‌وجو</a>');
  const date = midday(today);
  const tomorrow = plusDays(date,1);
  const dayFor = (date:Date) => calendarMonth(date,today).selected;
  const all:Day[] = [];
  for (const year of [1405,1406]) {
    let anchor = new Date(Date.UTC(year+621,2,25,12));
    for (let month=0;month<12;month++) {
      const row = calendarMonth(anchor,today);
      all.push(...row.days);
      anchor = row.next;
    }
  }
  if (index) headers.delete('X-Robots-Tag');
  return reply(200,renderPage(calendarMonth(midday(key),today),meta,searchHub(dayFor(date),dayFor(tomorrow),filter,all)));
}
