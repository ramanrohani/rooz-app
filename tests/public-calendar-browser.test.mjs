import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import test from 'node:test';
import {importTestBundle} from './helpers/coverage.mjs';
import {publicPage} from '../lib/public-pages.ts';
import {chromium,webkit} from 'playwright';

const {publicCalendar} = await importTestBundle("export {publicCalendar} from './lib/public-calendar'");
const useWebkit = process.env.BROWSER==='webkit';
const executable = useWebkit?process.env.WEBKIT_EXECUTABLE_PATH:process.env.CHROMIUM_PATH;
const font = process.env.CALENDAR_TEST_FONT || 'public/fonts/vazirmatn-v33.003.woff2';
const env = {APP_ENV:'staging',APP_ORIGIN:'https://calendar.example'};
const now = new Date('2026-12-17T08:00:00Z');
const files = process.env.CALENDAR_SCREENSHOTS;

test('Guest footer to Persian calendar, no JS, RTL controls, keyboard selection and annual search',async()=>{
  const browser = await (useWebkit?webkit:chromium).launch({headless:true,...(executable?{executablePath:executable}:{})});
  try {
    for (const width of [375,390,1280]) {
      const page = await browser.newPage({viewport:{width,height:width<500?844:960},javaScriptEnabled:false});
      const unexpected=[];
      await page.route('**/*',async route=>{
        const url = new URL(route.request().url());
        if (url.origin!==env.APP_ORIGIN) {
          unexpected.push(url.href);
          return route.abort();
        }
        if (url.pathname==='/fonts/vazirmatn-v33.003.woff2') {
          return existsSync(font)?route.fulfill({contentType:'font/woff2',body:readFileSync(font)}):route.abort();
        }
        const request = new Request(url.href);
        const response = url.pathname==='/'?publicPage(request,env,'/'):publicCalendar(request,env,now);
        return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:await response.text()});
      });
      const fits = async()=>{
        const size = await page.evaluate(async()=>{await document.fonts.ready;return document.documentElement.scrollWidth});
        assert.ok(size<=width,`Content overflow: ${size} at ${width}px`);
      };
      const capture = async tag=>{
        await page.mouse.move(0,0);
        if (files) await page.screenshot({path:`${files}/${tag}-${width}.png`,fullPage:true});
      };
      await page.goto(env.APP_ORIGIN+'/');
      await page.getByRole('link',{name:'تقویم فارسی',exact:true}).click();
      await page.waitForURL('**/calendar');
      await fits();
      assert.equal(await page.locator('html').getAttribute('dir'),'rtl');
      assert.equal(await page.locator('td a').count(),30);
      assert.equal(await page.locator('[aria-current="date"] time').textContent(),'۲۶');
      const previous = page.getByRole('link',{name:'ماه قبل'});
      const next = page.getByRole('link',{name:'ماه بعد'});
      assert.ok((await previous.boundingBox()).x>(await next.boundingBox()).x);
      assert.ok((await next.boundingBox()).width>=44);
      await capture('calendar');
      await page.getByRole('link',{name:'جست‌وجوی تاریخ و مناسبت‌ها',exact:true}).click();
      const hub=page.locator('#calendar-search');
      assert.equal(await hub.count(),1);
      await hub.scrollIntoViewIfNeeded();
      if(files) await hub.screenshot({path:files+'/hub-'+width+'.png'});
      const prompt=hub.getByRole('link',{name:'روز مهندس',exact:true});
      await prompt.focus();
      await page.keyboard.press('Enter');
      await page.waitForURL('**/calendar?*#calendar-search');
      await fits();
      const localResult=hub.locator('#calendar-results');
      assert.match(await localResult.innerText(),/۵ اسفند ۱۴۰۵/);
      assert.doesNotMatch(await localResult.innerText(),/مهندسی برای توسعه پایدار/);
      page.setDefaultTimeout(7500);
      const query=hub.getByRole('searchbox');
      await query.fill('روز دكتر ۱۴۰۵ چه روزی است');
      await query.press('Enter');
      await page.waitForLoadState('load');
      await page.locator('#calendar-results').getByText('روز پزشک',{exact:true}).waitFor();
      assert.match(await localResult.innerText(),/۱ شهریور ۱۴۰۵/);
      if(files) await hub.screenshot({path:files+'/hub-doctor-'+width+'.png'});
      await query.fill('امروز چه روزی است و چه مناسبتی دارد');
      await query.press('Enter');
      await hub.getByText('طبق تقویم ایران، تعطیل رسمی نیست.',{exact:false}).waitFor();
      await query.fill('روز پدر کیه؟');
      await query.press('Enter');
      await localResult.getByText('۲ دی ۱۴۰۵',{exact:false}).waitFor();
      assert.match(await localResult.innerText(),/۲۱ آذر ۱۴۰۶/);
      assert.doesNotMatch(await localResult.innerText(),/روز جهانی والدین/);
      await hub.getByRole('combobox',{name:'دسته‌بندی'}).selectOption('');
      await query.fill('عید فطر ۱۴۰۵ چندمه؟');
      await query.press('Enter');
      await localResult.getByText('۱۹ اسفند ۱۴۰۵',{exact:false}).waitFor();
      assert.equal(await localResult.getByText('عید فطر',{exact:true}).count(),2);
      assert.match(await localResult.innerText(),/نزدیک‌ترین تاریخ پیش رو/);
      assert.doesNotMatch(await localResult.innerText(),/۲۰ اسفند ۱۴۰۵/);
      await fits();
      await query.fill('روز جهانی کودک ۱۴۰۵');
      await query.press('Enter');
      await localResult.getByText('روز جهانی کودک (یونیسف)',{exact:true}).waitFor();
      assert.match(await localResult.innerText(),/۱۶ مهر ۱۴۰۵/);
      assert.match(await localResult.innerText(),/۲۰ نوامبر/);
      await fits();
      const unDate=localResult.locator('a[href="/calendar?date=2026-11-20"]');
      await unDate.focus();
      await page.keyboard.press('Enter');
      await page.waitForURL('**/calendar?date=2026-11-20');
      assert.match(await page.locator('#day-title').innerText(),/۲۹ آبان ۱۴۰۵/);
      await page.getByRole('link',{name:'جست‌وجوی تاریخ و مناسبت‌ها',exact:true}).click();
      const wishes=hub.getByRole('link',{name:'شب آرزوها',exact:true});
      await wishes.focus();
      await page.keyboard.press('Enter');
      await localResult.locator('a[href="/calendar?date=2026-12-17"]').waitFor();
      assert.match(await localResult.innerText(),/بامداد جمعه ۲۷ آذر ۱۴۰۵/);
      assert.match(await localResult.innerText(),/۲۰ آذر ۱۴۰۵/);
      await fits();
      await page.goto(env.APP_ORIGIN+'/calendar');
      await previous.focus();
      await page.keyboard.press('Tab');
      assert.ok(await next.evaluate(el=>document.activeElement===el));
      await page.keyboard.press('Enter');
      await page.waitForURL('**/calendar?date=2026-12-22');
      assert.equal(await page.locator('#month').textContent(),'دی ۱۴۰۵');
      await previous.click();
      await page.waitForURL('**/calendar?date=2026-11-22');
      await page.locator('td a[href*="2026-12-21"]').click();
      await page.waitForURL('**/calendar?date=2026-12-21');
      assert.match(await page.locator('.banner').innerText(),/یلدا/);
      await page.getByRole('link',{name:'امروز',exact:true}).click();
      await page.waitForURL('**/calendar');
      await page.locator('.years a').first().click();
      await page.waitForURL('**/calendar/1405');
      await fits();
      await page.getByRole('searchbox').fill('روز مهندس');
      await page.getByRole('button',{name:'جست‌وجو'}).click();
      await page.waitForURL('**/calendar/1405?**');
      await fits();
      assert.match(await page.locator('main').innerText(),/۵ اسفند ۱۴۰۵/);
      await capture('year-search');
      const plainSearch = 'یادداشت < کوچک > & "نمونه"';
      await page.getByRole('searchbox').fill(plainSearch);
      await page.getByRole('searchbox').press('Enter');
      await page.waitForURL(url=>url.searchParams.get('q')===plainSearch);
      assert.equal(await page.getByRole('searchbox').inputValue(),plainSearch);
      assert.equal(await page.locator('script').count(),0);

      await page.goto(env.APP_ORIGIN+'/calendar?date=2026-03-21');
      await fits();
      assert.equal(await page.locator('.cta a').getAttribute('href'),'/account?mode=register');
      assert.deepEqual(unexpected,[]);
      await page.close();
    }
  } finally {await browser.close()}
});
