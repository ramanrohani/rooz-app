import {digits, escape, loose, matchQuality, normal, types, type EventEntry, type Filter, type YearDate} from './public-calendar-year';

const iranTopics = [
  ['روز پزشک','روز پزشک',['روز دکتر','روز دکترها','روز داکتر','روز ملی پزشک']],
  ['روز مهندس','روز مهندسی',['روز مهندسان','روز ملی مهندس']],
  ['روز مادر','روز زن',['روز مادر ایرانی','روز زن در ایران','روز زن و مادر']],
  ['روز پدر','روز پدر',['روز مرد','روز پدر و مرد','روز مرد و پدر']],
  ['روز دختر','روز دختران',['روز دخترها','روز دختر در ایران']],
  ['روز معلم','روز معلم',[]],
  ['روز پرستار','روز پرستار',[]],
  ['روز دانشجو','روز دانشجو',[]],
  ['نوروز','نوروز',['عید نوروز','سال نو شمسی']],
  ['سیزده‌بدر','روز طبیعت',['سیزده بدر','۱۳ بدر']],
  ['شب یلدا','شب یلدا',['شب چله','یلدا']],
] as const;

const extraIranTopics: readonly Topic[] = [
  ['روز حسابدار','روز حسابدار',['روز حسابداری']],
  ['روز روان‌شناس','روز روان‌شناس و مشاور',['روز روانشناس','روز روانشناسی','روز مشاور']],
  ['روز داروساز','روز داروسازی و بزرگداشت زکریای رازی',['روز داروسازی']],
  ['روز خبرنگار','روز خبرنگار و یادبود محمود صارمی',[]],
  ['روز کودک','روز جهانی کودک (در تقویم ایران)',['روز کودک در ایران']],
];
const rajabTitle = 'آغاز ماه رجب';
const wishesTitle = 'شب آرزوها (لیلة‌الرغائب)';
const islamicTopics = [
  ['آغاز ماه رجب',rajabTitle,['ماه رجب','شروع ماه رجب','اول ماه رجب','رجب','اول رجب','شروع رجب','حلول ماه رجب','دعای ماه رجب']],
  ['شب آرزوها',wishesTitle,['لیله الرغائب','لیلة‌الرغائب','لیلهٔ رغائب','شب لیله الرغائب','شب رغائب']],
  ['آغاز رمضان','آغاز ماه رمضان',['رمضان','ماه رمضان','اول ماه رمضان']],
  ['شب‌های قدر','شب قدر',['شب‌های احیا','لیالی قدر','لیله القدر']],
  ['عید فطر','عید فطر',['عید سعید فطر','تعطیلات عید فطر','تعطیلی عید فطر']],
  ['تاسوعا و عاشورا','عاشورا',['تاسوعا عاشورا','تاسوعا و عاشورا']],
  ['اربعین','اربعین',['اربعین حسینی']],
  ['عید قربان','عید قربان',[]],
  ['عید غدیر','عید غدیر',[]],
  ['آغاز محرم','آغاز سال هجری قمری',['اول محرم','ماه محرم','شروع محرم','اول ماه محرم']],
] as const;

const worldTopics = [
  ['ولنتاین','ولنتاین',['روز عشق','روز عشاق','ولنتاین میلادی']],
  ['کریسمس','کریسمس در سنت مسیحیان غربی',['کریسمس غربی','روز کریسمس','نوئل']],
  ['سال نو میلادی','آغاز سال نو میلادی',['روز سال نو میلادی']],
  ['هالووین','هالووین',['هالوین']],
  ['روز جهانی زن','روز جهانی زن',['روز جهانی زنان','هشت مارس','۸ مارس']],
] as const;

type Topic = readonly [label:string,title:string,aliases:readonly string[]];
const collections = [
  ['iran','ایرانی',iranTopics],
  ['islamic','اسلامی',islamicTopics],
  ['world','جهانی',worldTopics],
] as const;

const extraWorldTopics: readonly Topic[] = [
  ['روز جهانی مهندسی','روز جهانی مهندسی برای توسعه پایدار',['روز جهانی مهندس','روز مهندس جهانی']],
  ['روز جهانی دختر','روز جهانی دختر',['روز جهانی دختران','روز دختر جهانی']],
  ['روز جهانی کودک','روز جهانی کودک',['روز کودک جهانی','روز جهانی کودک یونیسف','روز کودک یونیسف','روز جهانی کودک ۲۰ نوامبر']],
  ['روز کارگر','روز جهانی کار و کارگر',['روز جهانی کارگر']],
  ['روز ماما','روز جهانی ماما',['روز مامایی']],
];
export const publicWorldTitles = new Set<string>([
  ...[...worldTopics,...extraWorldTopics].map(t=>t[1]),'روز جهانی کتاب و حق مؤلف','روز جهانی قهوه',
]);

const todayQueries = [
  'امروز','امروز چه روزیه','امروز چندمه','امروز چه روزی است',
  'تاریخ امروز','تاریخ امروز شمسی','تاریخ امروز میلادی','تاریخ امروز به میلادی',
  'امروز چه روزیه مناسبت','امروز چه روزی است و چه مناسبتی دارد','امروز چه مناسبتیه',
  'امروز چه مناسبتیه در ایران','امروز چه مناسبتیه مذهبی','مناسبت امروز در تقویم',
  'مناسبت امروز','امروز چه مناسبتی دارد','امروز چه مناسبتی است','امروز تعطیله','امروز تعطیله یا نه','امروز تعطیل است',
  'تعطیلی امروز','امروز چند شنبه است','امروز چندشنبه است','روز امروز',
].map(normal);
const tomorrowQueries = ['فردا','فردا تعطیله','فردا تعطیله یا نه','فردا تعطیل است','تعطیلی فردا','فردا چه روزیه','فردا چندمه'].map(normal);

const badge = {iran:'mint',islamic:'lilac',world:'blue'} as const;
const applies = (kind:string,entry:EventEntry) => !kind || kind===entry.kind || (kind==='holiday'&&entry.holiday);
const label = (s:string) => '<span class="tag">'+escape(s)+'</span>';
const dateLabel = (d:YearDate) => `<time datetime="${d.key}">${d.long}</time>`;
const searchHref = (q:string,kind='') => `/calendar?q=${encodeURIComponent(q)}${kind?'&amp;kind='+kind:''}#calendar-search`;

function whenAsked(plain:string) {
  return plain
    .replace(/^(?:تاریخ|مناسبت) +/u,' ')
    .replace(/(?:^|\s)(?:امسال|سال اینده|در تقویم)(?=\s|$)/g,' ')
    .replace(/(?:سال\s+)?\b1[34]\d{2}\b/g,' ')
    .replace(/(?:(?:چه (?:روزی|شبی|ماهی|تاریخی) (?:است|هست|بود)|چه روزیه|کیه|کیست|کی (?:است|هست|هس|میشود|می شود)|چندمه|چند شنبه است|چندشنبه است|تاریخ دقیق|چند روز تعطیل است|تعطیل(?: رسمی)? (?:است یا نه|است|هست)|تعطیله)\s*)+$/u,'')
    .trim();
}

function findTopic(term:string,kind:string) {
  for (const [k,,group] of collections) {
    if (kind && kind!=='holiday' && kind!==k) continue;
    for (const topic of (k==='world'?[...group,...extraWorldTopics]:k==='iran'?[...group,...extraIranTopics]:group)) {
      if ([topic[0],topic[1],...topic[2]].some(text=>normal(text)===term)) return [k,topic] as const;
    }
  }
  return null;
}

function todaySummary(d:YearDate,tomorrow=false) {
  const verified = /^140[56]-/.test(d.date);
  const status = d.holiday?'طبق تقویم ایران، تعطیل رسمی است.':
    !verified?'برای این تاریخ دادهٔ تأییدشده دربارهٔ تعطیلی رسمی نداریم.':
    d.friday?'جمعه و تعطیلی هفتگی است؛ تعطیلی رسمی اضافه‌ای در تقویم ثبت نشده.':
    'طبق تقویم ایران، تعطیل رسمی نیست.';
  return `<div class="hub-today"><h3>${tomorrow?'تاریخ فردا':'امروز چندمه؟'}</h3>
    <p class="hub-date">${dateLabel(d)} <bdi dir="ltr">${d.key}</bdi></p>
    <p>${d.entries.length?'مناسبت‌ها: '+d.entries.slice(0,3).map(e=>escape(e.name)).join('، '):
      verified?'برای این روز مناسبتی در این فهرست ثبت نشده است.':'فهرست مناسبت‌های تأییدشده برای این تاریخ در دسترس نیست.'}
      ${d.entries.length>3?` <a class="back" href="/calendar?date=${d.key}#event-${d.key}">بقیهٔ مناسبت‌ها</a>`:''}</p>
    <p>${status} <small>تعطیلی‌های محلی و موردی در این صفحه نیست.</small></p></div>`;
}

type Found = {day:YearDate; entry:EventEntry; quality:number};

function card({day,entry}:Found, timing='') {
  const unChild = entry.kind==='world'&&entry.name==='روز جهانی کودک';
  const child = unChild ? 'روز جهانی کودک (یونیسف)' : entry.name;
  const chronology = timing?'<span class="tag mint">'+timing+'</span> ':'';
  const status = entry.holiday?'تعطیل رسمی ایران':day.holiday?'هم‌زمان با تعطیلی رسمی':day.friday?'جمعه':'تعطیل رسمی نیست';
  return `<li><a href="/calendar?date=${day.key}" rel="nofollow"><strong>${escape(child)}</strong>
    ${dateLabel(day)} ${unChild?'<span> · ۲۰ نوامبر</span>':''} <bdi dir="ltr">${day.key}</bdi></a>
    ${chronology}<span class="tag ${badge[entry.kind]}">${types[entry.kind]}</span> ${label(status)}
    ${entry.note?`<p class="hint">${escape(entry.note)}</p>`:''}
    ${entry.source?` <a class="source back" href="${escape(entry.source)}">منبع <span class="sr">${escape(entry.name)}</span></a>`:''}</li>`;
}

function foundRows(term:string,kind:string,year:string,all:YearDate[],includeRelated=false,includeRajabPair=false) {
  const childBoth = !kind && ['روز جهانی کودک','روز کودک جهانی'].some(x=>normal(x)===term);
  const chosen = findTopic(term,kind);
  const target = chosen ? normal(chosen[1][1]) : term;
  const extra = target===normal('عاشورا') && term.includes(normal('تاسوعا')) ? normal('تاسوعا') :
    target===normal('عید فطر') && includeRelated ? normal('تعطیلی پس از عید فطر') :
    includeRajabPair && target===normal(rajabTitle) ? normal(wishesTitle) :
    includeRajabPair && target===normal(wishesTitle) ? normal(rajabTitle) : '';
  const rows = all.flatMap(day => (year && !day.date.startsWith(year+'-'))?[]:
    day.entries.flatMap(entry => {
      if (!applies(kind,entry)) return [];
      if (childBoth) {
        return ['روز جهانی کودک','روز جهانی کودک (در تقویم ایران)'].includes(entry.name)?
          [{day,entry,quality:0}]:[];
      }
      if (chosen && entry.kind!==chosen[0]) return [];
      const quality = matchQuality(entry,target);
      const match = extra && normal(entry.name)===extra?0:quality;
      return (chosen?match===0:match>=0)?[{day,entry,quality:match}]:[];
    }));
  return rows.some(r=>r.quality===0)?rows.filter(r=>r.quality===0):rows;
}

function ranked(rows:Found[],today:string,explicitYear:boolean) {
  const upcoming = rows.filter(r=>r.day.key>=today);
  const past = rows.filter(r=>r.day.key<today).reverse();
  return explicitYear?rows:[...upcoming,...past];
}

function nowruzMoment(year:string) {
  const details = year==='1405'?
    {day:'جمعه، ۲۹ اسفند ۱۴۰۴',time:'۱۸:۱۵:۵۹',date:'2026-03-20T18:15:59+03:30'}:
    {day:'شنبه، ۲۹ اسفند ۱۴۰۵',time:'۲۳:۵۴:۴۳',date:'2027-03-20T23:54:43+03:30'};
  return `<div class="hub-today"><h3>لحظهٔ تحویل سال ${digits(year)}</h3>
    <p><time datetime="${details.date}">${details.day}، ساعت ${details.time}</time> به وقت تهران</p>
    <p>این لحظه در روز آخر اسفند است؛ روز اول فروردین از نیمه‌شب بعد شروع می‌شود.</p>
    <a class="back" href="https://calendar.ut.ac.ir/">منبع: صفحهٔ اول تقویم رسمی مرکز تقویم دانشگاه تهران</a></div>`;
}

function getResult(filter:Filter,today:YearDate,tomorrow:YearDate,all:YearDate[]) {
  const key = normal(filter.query);
  if (todayQueries.includes(key)) return todaySummary(today);
  if (tomorrowQueries.includes(key)) return todaySummary(tomorrow,true);
  const words = loose(filter.query);
  const todayYear = today.date.slice(0,4);
  const queryYear = words.match(/\b1[34]\d{2}\b/)?.[0] ??
    (words.includes('سال اینده')?String(Number(todayYear)+1):words.includes('امسال')?todayYear:'');
  if (queryYear && !['1405','1406'].includes(queryYear)) {
    return `<p>فهرست مناسبت‌های سال ${digits(queryYear)} در دسترس نیست. سال ۱۴۰۵ یا ۱۴۰۶ را امتحان کنید.</p>`;
  }
  if (key.includes(normal('تحویل سال')) || key.includes(normal('ساعت سال تحویل'))) {
    return nowruzMoment(queryYear || '1406');
  }
  // Leave unmatched name fragments intact; don't conflate national and global aliases.
  const term = normal(whenAsked(words));
  if (filter.query && !term && !queryYear) return '<p>نام یک مناسبت را وارد کنید.</p>';
  const includeFitrHolidayDays = /چند روز تعطیل|تعطیل[یـات]+ عید فطر/u.test(words);
  const target = findTopic(term,filter.kind)?.[1][1];
  const isRajabPair = filter.kind!=='holiday' && (target===rajabTitle || target===wishesTitle);
  const effectiveYear = queryYear || (isRajabPair && ['1405','1406'].includes(todayYear)?todayYear:'');
  const missingWishes = isRajabPair && effectiveYear==='1406';
  const rows = ranked(foundRows(term,filter.kind,effectiveYear,all,includeFitrHolidayDays,isRajabPair),today.key,Boolean(effectiveYear));
  const continuation = (r:Found) => r.entry.name===wishesTitle && today.key==='2026-12-18';
  if (!rows.length) return '<p>مناسبتی پیدا نشد. املای دیگری یا دسته‌ای دیگر را امتحان کنید.</p>';
  const next = rows.find(r=>r.day.key>=today.key);
  const list = (records:Found[]) => `<ul class="hub-cards">${records.map(r=>card(r,
    continuation(r)?'شب پنجشنبه به جمعه':r.day.key===today.key?'امروز':r===next?'نزدیک‌ترین تاریخ پیش رو':r.day.key<today.key?'گذشته':'پیش رو'
  )).join('')}</ul>`;
  const recent = (isRajabPair ? [...rows.filter(r=>r.entry.name===target),...rows.filter(r=>r.entry.name!==target)] : rows).slice(0,8);
  const future = recent.filter(r=>r.day.key>=today.key);
  const past = recent.filter(r=>r.day.key<today.key);
  return `<div class="hub-results" id="calendar-results">
    <h3>نتیجهٔ جست‌وجو <span>${digits(rows.length)} مورد</span></h3>
    ${queryYear==='1405' && rows.filter(r=>r.entry.name==='عید فطر').length===2?
      '<p class="hint">در تقویم رسمی سال ۱۴۰۵، عید فطر دو بار آمده است. روز بعد از هر نوبت، تعطیلی جداگانه است.</p>':''}
    ${missingWishes?'<p class="hint">برای شب آرزوهای ۱۴۰۶ هنوز تاریخ تأییدشده‌ای در این تقویم نداریم. تاریخ آغاز رجب در کارت زیر آمده است.</p>':''}
    ${effectiveYear?list(recent):
      (future.length?'<h4>امروز و پیش رو</h4>'+list(future):'')+
      (past.length?'<h4>تاریخ گذشته</h4>'+list(past):'')}
    ${rows.length>8?'<p>۸ نتیجه نمایش داده شده؛ برای نتایج دقیق‌تر نام مناسبت، نوع یا سال را مشخص کنید.</p>':''}
  </div>`;
}

function prompts(all:YearDate[],today:YearDate) {
  return collections.map(([kind,group,topics])=>`<section class="hub-category">
    <h3>مناسبت‌های ${group}</h3>
    <div class="hub-chips">${topics.map(([name])=>`<a href="${searchHref(name,kind)}" rel="nofollow">${name}</a>`).join('')}</div>
    <ul class="hub-cards">${topics.flatMap(([name])=>
      foundRows(normal(name),kind,'',all).filter(r=>r.day.key>=today.key).slice(0,1)
    ).sort((a,b)=>a.day.key.localeCompare(b.day.key)).slice(0,2).map(r=>card(r)).join('')}</ul></section>`).join('');
}

export function searchHub(today:YearDate,tomorrow:YearDate,filter:Filter,all:YearDate[]) {
  const searching = Boolean(filter.query || filter.kind);
  return `<section class="panel search-hub" id="calendar-search" aria-labelledby="search-title">
    <h2 id="search-title">تاریخ امروز و مناسبت‌ها</h2>
    ${!searching?todaySummary(today):''}
    <form role="search" action="/calendar#calendar-search" method="get">
      <label>جست‌وجوی تاریخ و مناسبت<input type="search" id="calendar-query" name="q" maxlength="80"
        placeholder="مثلاً روز مهندس، روز دکتر یا امروز چه روزیه" value="${escape(filter.query)}"></label>
      <label>دسته‌بندی<select name="kind"><option value="">همه</option>
        ${Object.entries(types).map(([kind,text])=>`<option value="${kind}"${filter.kind===kind?' selected':''}>${text}</option>`).join('')}
      </select></label>
      <button type="submit">جست‌وجو</button>
      ${searching?'<a class="back" href="/calendar#calendar-search">پاک کردن</a>':''}
    </form>
    <p class="hint">تاریخ مناسبت‌ها برای ۱۴۰۵ و ۱۴۰۶ است. تاریخ مناسبت‌های قمری ممکن است با اعلام رسمی تغییر کند.</p>
    ${searching ? getResult(filter,today,tomorrow,all) : '<h3>پیشنهادهای جست‌وجو</h3><div class="hub-groups">'+prompts(all,today)+'</div>'}
  </section>`;
}
