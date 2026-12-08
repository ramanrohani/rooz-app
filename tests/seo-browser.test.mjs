import assert from 'node:assert/strict';
import {test} from 'node:test';
import {chromium, webkit} from 'playwright';
import {accountPage} from '../lib/multiuser-pages.ts';
import {publicPage} from '../lib/public-pages.ts';
import {publicPaths} from '../lib/seo.ts';

test('guest landing fits phone widths and links to existing public and account pages', async()=>{
 const isWebkit=process.env.BROWSER==='webkit';
 const executablePath=isWebkit?process.env.WEBKIT_EXECUTABLE_PATH:process.env.CHROMIUM_PATH;
 const browser=await (isWebkit?webkit:chromium).launch({executablePath});
 try{
  const page=await browser.newPage({javaScriptEnabled:false,reducedMotion:'reduce'});
  await page.route('https://therealraman.shop/**', async route=>{
   const url=new URL(route.request().url());
   const path=publicPaths.find(path=>path===url.pathname);
   const response=path
    ? publicPage(new Request(url),{APP_ENV:'staging'},path)
    : url.pathname==='/account' ? accountPage(url.searchParams.get('mode')) : new Response(null,{status:404});
   await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:await response.text()});
  });
  assert.equal((await page.goto('https://therealraman.shop/')).status(),200);
  for(const width of [320,375,390,393,402,430,1440]){
   await page.setViewportSize({width,height:900});
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
   assert.equal(await page.locator('h1').count(),1);
  }
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(()=>document.activeElement.getAttribute('href')),'#main-content');
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(()=>document.activeElement.id),'main-content');

  for(const target of ['features','modes']){
   await page.locator(`nav a[href="/#${target}"]`).click();
   assert.equal(new URL(page.url()).hash,'#'+target);
  }
  await page.locator('a[hreflang=en]').click();
  assert.equal(await page.locator('html').getAttribute('lang'),'en');
  assert.equal(await page.locator('html').getAttribute('dir'),'ltr');
  for(const target of publicPaths.slice(1)){
   await page.locator(`footer a[href="${target}?lang=en"]`).click();
   assert.equal(new URL(page.url()).pathname,target);
   assert.equal(await page.locator('h1').count(),1);
   await page.locator('header .brand').click();
   assert.equal(new URL(page.url()).search,'?lang=en');
  }
  await page.locator('a[hreflang=fa]').click();
  assert.equal(await page.locator('html').getAttribute('dir'),'rtl');
  for(const mode of ['register','login']){
   await page.locator(`.actions a[href="/account?mode=${mode}"]`).click();
   assert.equal(new URL(page.url()).searchParams.get('mode'),mode);
   await page.goBack();
  }
 }finally{
  await browser.close();
 }
});
