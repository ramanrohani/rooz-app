import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {importTestBundle} from './helpers/coverage.mjs';

const {publicCalendar,entriesFor,publicWorldTitles,holidays,officialObservances,worldDays,officialHolidayComponents,holidayTraditions,observanceTraditions,observanceAliases,observanceSections} = await importTestBundle(`
  export * from './lib/public-calendar';
  export * from './lib/public-calendar-year';
  export * from './lib/public-calendar-observances';
  export * from './lib/public-calendar-holidays';
  export * from './lib/public-calendar-world';
  export * from './lib/public-calendar-hub';
`);
const env = {APP_ENV:'staging',APP_ORIGIN:'https://calendar.example'};
const when = '2026-12-17T08:00Z';
const get = (path,options={},time=when) =>
  publicCalendar(new Request(env.APP_ORIGIN+path,options),env,new Date(time));
const html = path=>get(path).text();

test('normalized catalogs preserve the approved 1405–1406 calendar and every citation and alias',()=>{
  // Snapshot the exported records from the reviewed edition, not implementation IDs.
  // New editions should update this fingerprint only after their sources are reviewed.
  const fingerprint=data=>{
    const sorted=Object.fromEntries(Object.keys(data).sort().map(key=>[key,data[key]]));
    return createHash('sha256').update(JSON.stringify(sorted)).digest('hex');
  };
  assert.equal(Object.keys(worldDays).length,371);
  assert.equal(Object.values(worldDays).flat().length,480);
  assert.equal(new Set(Object.values(worldDays).flat()).size,241);
  assert.equal(fingerprint(worldDays),'ca2a2ae91f996fb30cd564d3c35d184780eb0c9aadf2d54b06010d4f1c697e88');
  assert.equal(fingerprint(officialObservances),'e0c43a35bf0748feb05941ff24b32b85cf6adb0f11d0060cd2c7d54ec063acab');
  assert.equal(fingerprint(officialHolidayComponents),'8783b77cb080811a1ab92e82498fc2d4cef1daf8fd798c4880d1f60a1e4372ca');
  assert.equal(fingerprint(observanceAliases),'353fe073523f131edaa36802aa031e49543f644d81e9aeb8ae31d712c72a0322');
  assert.equal(fingerprint(observanceSections),'2578954a0b92dcd8c41dc2f4f2099bc0888b11b944ad3d90609dbb08b8ccdd04');
  assert.equal(fingerprint(observanceTraditions),'be87ac1381e97dc05d99f715b653e1ef46f42110391df592f066873b83d78595');
  assert.equal(fingerprint(holidayTraditions),'5a7162b6ac00140cf4e118c2b7412e214fbd3a7d4065df62566c3a467545dce7');
});

test('Worker calendar routes are public only after the existing environment and maintenance guards',()=>{
  const worker = readFileSync('worker/index.ts','utf8');
  const at = worker.indexOf('return publicCalendar(request,multi)');
  assert.ok(worker.indexOf("if(multi.APP_ENV!=='staging')")>=0);
  assert.ok(worker.indexOf('if(maintenance)return reply')>worker.indexOf("if(multi.APP_ENV!=='staging')"));
  assert.ok(at>worker.indexOf('if(maintenance)return reply') && at<worker.indexOf('if(!user)return publicPage'));
  assert.equal(get('/api/calendar').status,404);
});

test('HTML is server-rendered, independent of sessions and never indexed on staging',async()=>{
  for (const path of ['/calendar','/calendar?date=2027-01-12','/calendar/1405','/calendar/1406?q=مهندس']){
    const response = get(path);
    assert.equal(response.status,200);
    const page = await response.text();
    assert.equal(await get(path,{headers:{Cookie:'test=do-not-use'}}).text(),page);
    assert.match(page,/<html lang="fa" dir="rtl">/);
    assert.match(page,/<meta name="robots" content="noindex,nofollow">/);
    assert.equal(page.includes('<script'),false);
    assert.doesNotMatch(page,/rel="canonical"|do-not-use/);
    assert.equal(response.headers.get('x-robots-tag'),'noindex, nofollow');
    assert.equal(response.headers.get('access-control-allow-origin'),null);
    assert.equal(response.headers.get('set-cookie'),null);
    assert.equal(get(path,{method:'HEAD'}).body,null);
    assert.equal(get(path,{method:'POST'}).status,405);
  }
  assert.equal(get('/sitemap.xml').status,404);
  const unknown = publicCalendar(new Request('https://unknown.example/calendar'),{APP_ENV:'production',APP_ORIGIN:'https://unknown.example'});
  assert.doesNotMatch(await unknown.text(),/unknown.example|rel="canonical"/);
});

test('Tehran rollover, leap Esfand, Nowruz and weekday alignment',async()=>{
  const before = await get('/calendar',{},'2027-03-20T20:29:59.999Z').text();
  const after = await get('/calendar',{},'2027-03-20T20:30:00Z').text();
  assert.match(before,/شنبه، ۲۹ اسفند ۱۴۰۵/);
  assert.match(after,/یکشنبه، ۱ فروردین ۱۴۰۶/);
  assert.match(after,/21 March 2027/);
  assert.match(after,/<tbody><tr><td><\/td><td><a[^>]*date=2027-03-21/);
  assert.equal((before.match(/<td><a /g)||[]).length,29);
  assert.equal((after.match(/<td><a /g)||[]).length,31);
  assert.equal((await html('/calendar?date=2025-03-20')).match(/<td><a /g).length,30);
  assert.match(await html('/calendar?date=2025-03-21'),/۱ فروردین ۱۴۰۴/);
  assert.match(await html('/calendar?date=2028-04-04'),/فقط برای سال‌های/);
});

test('Bad dates, duplicate keys and untrusted filters stay out of the HTML',async()=>{
  for (const path of ['/calendar?date=2027-02-29','/calendar?date=2025-03-08&date=2025-03-09',
    '/calendar?date=1000-05-01','/calendar?date=','/calendar?date=%22%3E','/calendar/1405?kind=constructor']){
    assert.equal(get(path).status,400);
    assert.equal(get(path,{method:'HEAD'}).body,null);
  }
  const search = 'یادداشت < کوچک > & "نمونه"';
  const page = await html('/calendar/1405?'+new URLSearchParams({q:search}));
  assert.ok(page.includes('value="یادداشت &lt; کوچک &gt; &amp; &quot;نمونه&quot;"'));
  assert.equal(page.includes(search),false);
  assert.equal(page.includes('<script'),false);
});

test('Holiday and nonholiday records are distinct, with searchable Persian aliases',async()=>{
  assert.equal(Object.keys(holidays).filter(key=>key.startsWith('1405-')).length,26);
  assert.equal(Object.keys(holidays).filter(key=>key.startsWith('1406-')).length,27);
  assert.ok(entriesFor('1405-09-30','2026-12-21').some(e=>e.kind==='iran'&&e.name.includes('یلدا')));
  assert.ok(!holidays['1405-09-30']);
  for (const [key,list] of Object.entries(officialObservances)) {
    assert.match(key,/^140[56]-\d{2}-\d{2}$/);
    assert.ok(list.length && list.every(s=>typeof s==='string'&&!/[<>"&]/.test(s)));
  }
  for (const [key,list] of Object.entries(worldDays)) {
    assert.ok(list.length && list.every(e=>e.source.startsWith('https://')&&!/[<>"&]/.test(e.title)));
    assert.equal(entriesFor('1111-01-01',key).every(e=>e.kind==='world'),true);
  }
  assert.match(await html('/calendar/1405?q=روز%20مادر'),/۹ آذر ۱۴۰۵/);
  assert.match(await html('/calendar/1405?q=رُوز‌مهندس'),/۵ اسفند ۱۴۰۵/);
  assert.match(await html('/calendar/1406?q=روز%20دختر'),/۱۹ فروردین ۱۴۰۶/);
  assert.match(await html('/calendar/1405?q=روز%20كودك'),/۱۶ مهر ۱۴۰۵/);
  assert.match(await html('/calendar/1405?kind=holiday&q=یلدا'),/مناسبتی پیدا نشد/);
  assert.match(await html('/calendar/1405?kind=world&q=شعر'),/مناسبتی پیدا نشد/);
});

test('No religious label is inferred from a word, and Friday is not automatically an official holiday',async()=>{
  const nowruz = entriesFor('1405-01-01','2026-03-21');
  assert.ok(nowruz.some(e=>e.holiday && e.name==='نوروز' && e.kind==='iran'));
  assert.ok(nowruz.some(e=>e.holiday && e.name==='عید فطر' && e.kind==='islamic'));
  assert.ok(nowruz.some(e=>!e.holiday && e.name==='روز جهانی شعر' && e.kind==='world'));
  assert.equal(entriesFor('1405-01-02','2026-03-22').filter(e=>e.name==='روز جهانی آب').length,1);
  assert.ok(entriesFor('1405-11-22','2027-02-11').some(e=>e.holiday && e.kind==='iran'));
  assert.equal(holidays['1405-09-27'],undefined);
  assert.match(await html('/calendar/1405?kind=islamic&q=عید%20فطر'),/۱ فروردین ۱۴۰۵/);
  assert.match(await html('/calendar/1405?kind=iran&q=انقلاب%20اسلامی'),/۲۲ بهمن ۱۴۰۵/);
  assert.match(await html('/calendar/1405?kind=islamic&q=پیروزی%20انقلاب%20اسلامی'),/مناسبتی پیدا نشد/);
  for (const record of Object.values(officialHolidayComponents).flat()) assert.ok(holidayTraditions[record]);
  for (const record of Object.values(officialObservances).flat()) assert.ok(observanceTraditions[record]);
});

test('Calendar index preserves the reviewed primary names, categories and cross-source matches',()=>{
  const counts={iran:0,islamic:0,world:0};
  const names=new Set();
  const dt=new Intl.DateTimeFormat('en-US-u-ca-persian',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'UTC'});
  let merged=0;
  for(let n=0;n<730;n++){
    const date=new Date(Date.UTC(2026,2,21+n));
    const {year,month,day}=Object.fromEntries(dt.formatToParts(date).map(p=>[p.type,p.value]));
    const rows=entriesFor([year,month,day].join('-'),date.toISOString().slice(0,10));
    for(const entry of rows){
      counts[entry.kind]++;
      names.add(entry.name);
      if(entry.inIranCalendar && entry.source) merged++;
    }
  }
  assert.deepEqual(counts,{iran:644,islamic:158,world:512});
  assert.equal(names.size,663);
  assert.equal(merged,29);
  const earth = entriesFor('1405-02-02','2026-04-22');
  assert.ok(earth.some(e=>e.kind==='iran' && e.name==='روز زمین پاک'));
  assert.ok(earth.some(e=>e.kind==='world' && e.name==='روز جهانی زمین'));
  const aviation = entriesFor('1405-09-16','2026-12-07');
  assert.ok(aviation.some(e=>e.kind==='world' && e.aliases.includes('روز جهانی هواپیمایی') && e.source));
});

test('Hub handles conversational date queries, year-specific aliases and cultural / statutory distinctions',async()=>{
  const queryPage = async (q,kind='') => {
    const params = new URLSearchParams({q,kind});
    const res = get('/calendar?'+params.toString());
    assert.equal(res.status,200);
    assert.equal(res.headers.get('x-robots-tag'),'noindex, nofollow');
    const page = await res.text();
    assert.equal(page.match(/id="calendar-search"/g)?.length,1);
    return page.split('id="calendar-search"')[1];
  };
  for(const query of ['امروز چندمه','امروز چه روزیه','امروز چه روزی است و چه مناسبتی دارد',
    'امروز چه مناسبتیه مذهبی','مناسبت امروز در تقویم','امروز تعطیله یا نه']){
    assert.match(await queryPage(query),/پنجشنبه، ۲۶ آذر ۱۴۰۵/);
    assert.match(await queryPage(query),/طبق تقویم ایران، تعطیل رسمی نیست/);
  }
  assert.match(await queryPage('فردا تعطیله یا نه'),/جمعه و تعطیلی هفتگی است/);
  for(const [query,date,title] of [
    ['روز دکتر ۱۴۰۵ چه روزی است','۱ شهریور ۱۴۰۵','روز پزشک'],
    ['روز پزشک کیه ۱۴۰۵','۱ شهریور ۱۴۰۵','روز پزشک'],
    ['روز دكتر کی هست','۱ شهریور ۱۴۰۶','روز پزشک'],
    ['روز مهندس ١٤٠٥ چه روزی است','۵ اسفند ۱۴۰۵','روز مهندسی'],
    ['روز جهانی مهندس','۱۳ اسفند ۱۴۰۵','روز جهانی مهندسی برای توسعه پایدار'],
    ['روز حسابداری 1406 چندمه','۱۵ آذر ۱۴۰۶','روز حسابدار'],
    ['روز روانشناس 1405 کیه','۹ اردیبهشت ۱۴۰۵','روز روان‌شناس و مشاور'],
    ['روز خبرنگار 1405 چه روزی است','۱۷ مرداد ۱۴۰۵','روز خبرنگار'],
    ['روز داروساز ۱۴۰۶ چه روزی است','۵ شهریور ۱۴۰۶','روز داروسازی'],
    ['روز ماما ۱۴۰۶ چه روزی است','۱۵ اردیبهشت ۱۴۰۶','روز جهانی ماما'],
    ['روز کارگر ۱۴۰۶ چه روزی است','۱۱ اردیبهشت ۱۴۰۶','روز جهانی کار و کارگر'],
    ['روز دختر کیه ۱۴۰۶','۱۹ فروردین ۱۴۰۶','روز دختران'],
    ['روز مادر ۱۴۰۵ تعطیل است یا نه','۹ آذر ۱۴۰۵','روز زن'],
    ['روز مرد ۱۴۰۵','۲ دی ۱۴۰۵','روز پدر'],
    ['سیزده بدر ۱۴۰۶ چند شنبه است','۱۳ فروردین ۱۴۰۶','روز طبیعت'],
    ['تاسوعا عاشورا ۱۴۰۶ کیه','۲۴ خرداد ۱۴۰۶','عاشورا'],
    ['اول محرم سال ۱۴۰۶ چه روزی است','۱۶ خرداد ۱۴۰۶','آغاز سال هجری قمری'],
    ['سال نو میلادی','۱۱ دی ۱۴۰۵','آغاز سال نو میلادی'],
    ['ولنتاین','۲۵ بهمن ۱۴۰۵','ولنتاین'],
    ['کریسمس','۴ دی ۱۴۰۵','کریسمس در سنت مسیحیان غربی'],
    ['هالووین','۹ آبان ۱۴۰۵','هالووین'],
    ['روز جهانی زن','۱۷ اسفند ۱۴۰۵','روز جهانی زن'],
  ]) {
    const result = await queryPage(query);
    assert.ok(result.includes(date),query+' did not include '+date);
    assert.ok(result.includes(title),query+' did not include '+title);
  }
  assert.doesNotMatch(await queryPage('روز مهندس ۱۴۰۵'),/مهندسی برای توسعه پایدار/);
  assert.doesNotMatch(await queryPage('روز زن ۱۴۰۵'),/روز جهانی زن/);
  assert.doesNotMatch(await queryPage('روز دختر ۱۴۰۵'),/روز جهانی دختر/);
  assert.match(await queryPage('عید فطر ۱۴۰۵ چند روز تعطیل است'),/تعطیلی پس از عید فطر/);
  assert.match(await queryPage('تحویل سال ۱۴۰۶ چه ساعتی است'),/۲۳:۵۴:۴۳/);
  assert.match(await queryPage('روز دختر ۱۴۰۷'),/در دسترس نیست/);
  assert.equal(get('/calendar?kind=wrong').status,400);
  assert.equal(get('/calendar?q=a&q=b').status,400);
  assert.match(await queryPage('روز جهانی شعر'),/مناسبتی پیدا نشد/);
  const world = await queryPage('','world');
  assert.doesNotMatch(world,/روز جهانی شعر|روز جهانی کودکان بی‌گناه/);
  assert.ok(publicWorldTitles.has('روز جهانی دختر'));
});
test('Localized family dates, Fitr occurrence vs follow-on holiday, and two children’s days stay distinct', async()=>{
  const results=async(q,kind='',at=when)=>{
    const path='/calendar?'+new URLSearchParams({q,kind}).toString();
    const res=get(path,{},at);
    assert.equal(res.status,200);
    assert.equal(res.headers.get('x-robots-tag'),'noindex, nofollow');
    return (await res.text()).split('id="calendar-results"')[1];
  };
  const father=await results('روز پدر کیه؟');
  assert.match(father,/۲ دی ۱۴۰۵/);
  assert.match(father,/۲۱ آذر ۱۴۰۶/);
  assert.ok(father.indexOf('۲ دی ۱۴۰۵')<father.indexOf('۲۱ آذر ۱۴۰۶'));
  assert.doesNotMatch(father,/روز جهانی والدین/);
  const fatherYear=await results('روز مرد ۱۴۰۶ چه روزی است');
  assert.match(fatherYear,/۲۱ آذر ۱۴۰۶/);
  assert.doesNotMatch(fatherYear,/۲ دی ۱۴۰۵/);
  const fitr=await results('عید فطر ۱۴۰۵ چندمه؟');
  assert.equal((fitr.match(/<strong>عید فطر<\/strong>/g)||[]).length,2);
  assert.match(fitr,/۱ فروردین ۱۴۰۵/);
  assert.match(fitr,/۱۹ اسفند ۱۴۰۵[^<]*<\/time>[\s\S]*?نزدیک‌ترین تاریخ پیش رو/);
  assert.doesNotMatch(fitr,/<strong>تعطیلی پس از عید فطر<\/strong>/);
  const fitrFirst=await results('عید فطر ۱۴۰۵ چندمه؟','','2026-03-21T08:10:00Z');
  assert.match(fitrFirst,/۱ فروردین ۱۴۰۵[^<]*<\/time>[\s\S]*?class="tag mint">امروز/);
  const fitrDays=await results('عید فطر ۱۴۰۵ چند روز تعطیل است؟');
  assert.equal((fitrDays.match(/<strong>تعطیلی پس از عید فطر<\/strong>/g)||[]).length,2);
  const child=await results('روز جهانی کودک ۱۴۰۵ چندمه؟');
  assert.match(child,/روز جهانی کودک \(در تقویم ایران\)/);
  assert.match(child,/۱۶ مهر ۱۴۰۵/);
  assert.match(child,/روز جهانی کودک \(یونیسف\)/);
  assert.match(child,/۲۰ نوامبر/);
  assert.match(child,/href="\/calendar\?date=2026-11-20"/);
  assert.doesNotMatch(await results('روز کودک ۱۴۰۵'),/یونیسف/);
  assert.doesNotMatch(await results('روز جهانی کودک ۱۴۰۵','world'),/در تقویم ایران/);
  assert.doesNotMatch(await results('روز جهانی کودک یونیسف'),/در تقویم ایران/);
});

test('Rajab start and documented Raghaib evening are paired without assuming a new year date',async()=>{
  const query=async(q,at=when,kind='islamic')=>{
    const response=get('/calendar?'+new URLSearchParams({q,kind}).toString(),{},at);
    assert.equal(response.headers.get('x-robots-tag'),'noindex, nofollow');
    return (await response.text()).split('id="calendar-search"')[1];
  };
  for(const q of ['شب آرزوها ۱۴۰۵ کیه','شب آرزوها ۱۴۰۵ چه روزی است','شب آرزوها ۱۴۰۵ چند شنبه است','ليلة الرغائب ١٤٠٥ چه روزی است']) {
    const data=await query(q);
    assert.ok(data.indexOf('۲۶ آذر ۱۴۰۵')<data.indexOf('۲۰ آذر ۱۴۰۵'));
    assert.match(data,/غروب پنجشنبه ۲۶ آذر تا بامداد جمعه ۲۷ آذر ۱۴۰۵/);
    assert.match(data,/مناسبت مذهبی است و تعطیل رسمی نیست/);
    assert.match(data,/https:\/\/mehrnews.com\/x3dTgb/);
    assert.match(data,/href="\/calendar\?date=2026-12-17"/);
  }
  for(const q of ['ماه رجب','شروع ماه رجب','دعای ماه رجب']){
    const data=await query(q);
    assert.ok(data.indexOf('۲۰ آذر ۱۴۰۵')<data.indexOf('۲۶ آذر ۱۴۰۵'));
    assert.doesNotMatch(data,/۱۰۰ هزار|ترند/);
  }
  assert.match(await query('شروع ماه رجب ۱۴۰۶'),/سه‌شنبه، ۹ آذر ۱۴۰۶/);
  const unknown=await query('شب آرزوها ۱۴۰۶ چه روزی است');
  assert.match(unknown,/تاریخ تأییدشده‌ای/);
  assert.doesNotMatch(unknown,/<strong>شب آرزوها/);
  const before=await query('شب آرزوها ۱۴۰۵','2026-12-17T20:29:59.999Z');
  const midnight=await query('شب آرزوها ۱۴۰۵','2026-12-17T20:30:00Z');
  assert.match(before,/<span class="tag mint">امروز/);
  assert.match(midnight,/<span class="tag mint">شب پنجشنبه به جمعه/);
  const after=await query('شب آرزوها ۱۴۰۵','2026-12-18T20:30:00Z');
  assert.doesNotMatch(after,/نزدیک‌ترین تاریخ پیش رو|class="tag mint">امروز/);
  assert.match(after,/<span class="tag mint">گذشته/);
  const official=await query('شب آرزوها ۱۴۰۵',when,'holiday');
  assert.match(official,/مناسبتی پیدا نشد/);
  const annual=await html('/calendar/1405?'+new URLSearchParams({q:'لیله الرغائب',kind:'islamic'}).toString());
  assert.match(annual,/۲۶ آذر ۱۴۰۵/);
  assert.equal(holidays['1405-09-26'],undefined);
});
