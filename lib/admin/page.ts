import { headers, type Actor } from './auth';

export function adminPage(url:URL,actor:Actor|null) {
 const en=url.searchParams.get('lang')==='en';
 const t=(fa:string,eng:string)=>en?eng:fa;
 const title=t('مدیریت روزاما','Roozama Administration');
 const language=t('English','فارسی');
 const brand=`<div class="brand"><span class="brand-mark" aria-hidden="true">✦</span><div><strong>${t('روزاما','Roozama')}</strong><small>${t('پنل مدیریت','Operations console')}</small></div></div>`;
 const utility=`<div class="utility"><a class="toolbar-button" id="language" href="/admin?lang=${en?'fa':'en'}" lang="${en?'fa':'en'}">${language}</a><button type="button" class="toolbar-button" id="theme">${t('ظاهر','Theme')}</button></div>`;
 return new Response(`<!doctype html>
<html lang="${en?'en':'fa'}" dir="${en?'ltr':'rtl'}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${title}</title><link rel="icon" href="/favicon.svg"><link rel="stylesheet" href="/rooz-ops.css"><link rel="stylesheet" href="/rooz-pickers.css">
<script type="module" src="/rooz-ops.js"></script></head>
<body>${actor?`
<a class="skip" href="#content">${t('رفتن به محتوا','Skip to content')}</a>
<div class="layout"><aside class="sidebar">${brand}<nav id="navigation" aria-label="${t('منوی مدیریت','Administration navigation')}"></nav>
<label class="mobile-picker"><span>${t('بخش مدیریت','Section')}</span><select id="mobile-navigation"></select></label>
<div class="side-bottom"><span class="stage"><i></i> Staging</span><button type="button" class="toolbar-button" id="sign-out">${t('خروج از حساب مدیریت','Sign out')}</button></div></aside>
<div class="workspace"><header class="top"><div id="identity" class="identity"></div>${utility}</header>
<main id="content" tabindex="-1"><h1>${title}</h1><div class="skeleton" aria-hidden="true"></div></main></div></div>
<div id="live" class="live" role="status" aria-live="polite"></div><dialog id="confirmation"></dialog>
`:`
<main class="sign-in"><div class="login-top">${brand}${utility}</div><section class="login-card">
<h1>${t('ورود مدیران','Administrator sign-in')}</h1>
<p>${t('با حساب مدیریت و کد یک‌بارمصرف برنامهٔ احراز هویت وارد شوید.','Use your administrator account and a code from your authenticator app.')}</p>
<form id="sign-in">
<label>${t('شناسهٔ مدیر','Administrator handle')}<input name="handle" autocomplete="username" maxlength="64" dir="ltr" required autofocus></label>
<label>${t('رمز عبور','Password')}<input name="password" type="password" autocomplete="current-password" maxlength="128" dir="ltr" required></label>
<label>${t('کد شش‌رقمی','Six-digit code')}<input name="otp" inputmode="numeric" autocomplete="one-time-code" maxlength="6" dir="ltr" required></label>
<p id="login-error" role="alert" hidden></p><button class="primary" type="submit">${t('ورود امن','Sign in')}</button>
</form></section></main>`}</body></html>`,{status:actor?200:401,headers:headers('text/html; charset=utf-8')});
}
