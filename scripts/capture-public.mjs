import {mkdirSync} from 'node:fs';
import {chromium} from 'playwright';
import {publicPage} from '../lib/public-pages.ts';

const out='docs/public-website';
mkdirSync(out,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
try{
 for(const [name,lang,width,height] of [['landing-fa-desktop','fa',1440,900],['landing-fa-mobile','fa',390,844],['landing-en-desktop','en',1440,900],['landing-en-mobile','en',390,844],['landing-fa-dark','fa',1440,900],['privacy-fa-mobile','fa',390,844]]){
  const path=name.startsWith('privacy')?'/privacy':'/';
  const response=publicPage(new Request(`https://therealraman.shop${path}?lang=${lang}`),{APP_ENV:'staging',APP_ORIGIN:'https://therealraman.shop'},path);
  const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:1,colorScheme:name.includes('dark')?'dark':'light'});
  await page.setContent(await response.text(),{waitUntil:'load'});
  await page.screenshot({path:`${out}/${name}.png`,fullPage:true});
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth);
  if(overflow)throw Error(`${name} has horizontal overflow`);
  await page.close();
  console.log(`${name}: screenshot saved; no horizontal overflow`);
 }
}finally{await browser.close()}
