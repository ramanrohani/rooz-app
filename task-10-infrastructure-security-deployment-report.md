# Roozama Task 10 — گیت امنیتی، بازیابی و انتشار Staging

## جمع‌بندی

ممیزی lockfile قبلی ۱۲ High را بازتولید کرد. با ارتقای ابزار ساخت، به‌روزرسانی وابستگی‌های گذرا و حذف override قدیمی Sharp، ممیزی کامل نسخهٔ جدید به **۰ Critical، ۰ High و ۸ Moderate** رسید. گیت مستقل CodeQL نیز اضافه شد. بررسی GitHub شش هشدار High کد را روی نسخهٔ پایه پیدا کرد. اجرای رسمی CodeQL روی کد اصلاح‌شدهٔ `a400c9b` هیچ یافته‌ای گزارش نکرد.

Staging همچنان نسخهٔ Task 08 را سرو می‌کند. مرجع Git آن `82eff3a` و نسخهٔ فعال Worker آن `4bed1b54-e995-4659-8f12-0e7d2eb7e34a` است. نسخهٔ Task 09 و Task 10 منتشر نشده‌اند. خودکار بودن مسیر Cloudflare در آخرین Push با گزارش Workers Builds و نسخهٔ فعال تطبیق داده شد. [Workers Builds برای نسخهٔ فعلی](https://dash.cloudflare.com/ab5fe0581d2bc199e6550ddaaef27565/workers/services/view/rooz-staging/production/builds/d1473843-51d4-4cd3-9659-f894e5d2f804)

## هر ۱۲ یافتهٔ ممیزی بسته‌ها

همهٔ ردیف‌ها با ممیزی lockfile قبل و بعد، مسیر وابستگی و نسخه تأیید شدند. برای بررسی ایمن از advisory و تطبیق نسخه‌ها و آزمون‌های سازگاری استفاده شد. کد بهره‌برداری یا ورودی آسیب‌رسان اجرا نشد. ردیف‌های انتشار‌یافته از بسته‌های زیرمجموعه، علت مستقل دوم محسوب نمی‌شوند.

| جزء | نسخهٔ پیشین → کنونی | تشخیص و نتیجه |
| --- | --- | --- |
| `@cloudflare/vite-plugin` | 1.37.1 → 1.72.1 | High از Miniflare، Wrangler و ws. نسخهٔ سازگار با زنجیرهٔ اصلاح‌شده نصب شد. |
| `brace-expansion` | 1.1.14 / 5.0.6 → 1.1.22 / 5.1.2 | هشدارهای مصرف نامحدود منابع در هر دو شاخه؛ هر دو کپی رفع شدند. [نمونهٔ advisory](https://github.com/advisories/GHSA-3jxr-9vmj-r5cp) |
| `browserslist` | 4.28.2 → 4.29.6 | رشد مصرف حافظه و پردازش دادهٔ آمار محلی؛ نسخهٔ مستقیم این زنجیره اصلاح شد. [Advisory](https://github.com/advisories/GHSA-c83g-rgw3-j3cx) |
| `image-size` | 2.0.2 → حذف از lockfile | پردازش تصویر در زنجیرهٔ Vinext. نسخهٔ جدید Vinext این بسته را وارد نکرد. [Advisory](https://github.com/advisories/GHSA-5p2g-fcmc-qvqq) |
| `js-yaml` | 4.1.1 → 4.3.2 | مصرف منابع در پردازش YAML؛ نسخهٔ رفع‌شده نصب شد. [Advisory](https://github.com/advisories/GHSA-2883-xcg3-v3hh) |
| `miniflare` | 4.20260515.0 → 5.20261201.0-beta | ردیف بالادستی Sharp، Undici و ws. پاک‌سازی override قدیمی برای بستهٔ native لازم بود. |
| `sharp` | 0.35.4 / 0.35.6 → 0.35.5 / 0.35.6 | کپی 0.35.4 توسط override قدیمی حفظ می‌شد. override حذف شد و دو کپی رفع‌شده باقی‌اند. [Advisory](https://github.com/advisories/GHSA-wq5f-xc86-pv6w) |
| `undici` | 7.24.8 → 7.30.2 | چند advisory ورودی HTTP و منابع؛ کپی زنجیرهٔ ابزار ساخت به‌روز شد. [نمونهٔ advisory](https://github.com/advisories/GHSA-vxpw-j846-p89q) |
| `vinext` | 1.0.0-beta.5 → 1.4.7 | یافتهٔ بالادستی زنجیرهٔ پردازش تصویر؛ ارتقا و build همراه با RSC plugin 0.5.41 بررسی شد. |
| `vite` | 8.0.13 → 8.4.1 | advisoryهای ابزار توسعه و build؛ نسخهٔ تثبیت‌شده نصب شد و build و مرورگرها اجرا شدند. [نمونهٔ advisory](https://github.com/advisories/GHSA-fx2h-pf6j-xcff) |
| `wrangler` | 4.92.0 → 4.171.0 | یافتهٔ بالادستی Miniflare و esbuild. با Workers types 5.20261203.1 نصب شد. |
| `ws` | 8.18.0 → 8.23.1 | advisoryهای WebSocket، شامل مصرف منابع؛ کپی در زنجیرهٔ ابزار ساخت اصلاح شد. [نمونهٔ advisory](https://github.com/advisories/GHSA-37g9-w4hg-h9qr) |

هشت Moderate فعلی و احتمال advisoryهای تازه باقی‌اند. گیت هر انتشار از رجیستری دوباره ممیزی می‌گیرد. روی نسخهٔ قدیمی، دسترسی واقعی برنامه به همهٔ مسیرهای آسیب‌پذیر اثبات نشده بود. شدت audit پایین آورده یا سرکوب نشده است.

## CodeQL و وضعیت GitHub

- هشدارهای High شمارهٔ ۳ تا ۸ در تحلیل SHA `82eff3a` باز بودند. ۳ دربارهٔ سوگیری نمونه‌گیری کد تأیید بود و با `randomInt` اصلاح شد. ۴ تا ۶ فقط jitter زمان‌بندی Google را پوشش می‌دادند. برای jitter از تصادف غیراحرز‌هویتی استفاده شد و OAuth، توکن و رمزنگاری همچنان از منبع امن استفاده می‌کنند. ۷ و ۸ دربارهٔ تطبیق بخشی از URL در mock آزمون بودند. mock اکنون origin دقیق را بررسی می‌کند.
- دو هشدار Medium دیگر، ۱ و ۲، به پاسخ خطای خام در سرور محلی آزمون ثبت‌نام مربوط بودند. پاسخ ثابت `text/plain` جایگزین شد. [هشدارهای CodeQL](https://github.com/ramanrohani/rooz-app/security/code-scanning)
- اجرای قدیمی GitHub Deploy خطای نیاز به `CLOUDFLARE_API_TOKEN` در محیط غیرتعاملی داشت. فهرست نام secret در repository و محیط `staging` ورودی مربوط را نشان نداد. محیط `staging` فعلی هیچ reviewer یا محدودیت شاخه ندارد. اجرای جدید CodeQL روی گیت محلی از آپلود SARIF مستقل است. آخرین اجرای عادی CodeQL روی شاخه موفق به ارسال نتایج شده بود. گردش‌کار عادی به v4 و مجوز نوشتن SARIF فقط در job همان تحلیل منتقل شد. [Deploy قبلی](https://github.com/ramanrohani/rooz-app/actions/runs/47648070447) · [Verify شاخه](https://github.com/ramanrohani/rooz-app/actions/runs/47658211230)
- متن خطای SonarCloud برابر `Not authorized or organization not found` بود. fallback گردش‌کار کلید را به‌شکل `ramanrohani/rooz-app` می‌فرستاد. کلید مشاهده‌شدهٔ پروژه `ramanrohani_rooz-app` است. fallback تصحیح شد و اعتبارسنجی مجوز **Execute Analysis** با مالک می‌ماند. [اجرای SonarCloud](https://github.com/ramanrohani/rooz-app/actions/runs/47658211342)

## انتشار و حفاظت از داده

- گردش‌کار دستی شاخهٔ Staging ابتدا typecheck، lint، تست‌های واحد/یکپارچه، اسکن اسرار، audit، build، Wrangler dry-run و هر دو مرورگر را اجرا می‌کند. job جداگانه هر مشکل High/Critical گزارش CodeQL همان SHA را رد می‌کند. هر دو باید موفق شوند تا job محیط `staging` بتواند سراغ اعتبارنامه‌ها برود. خروجی build همان اجرای تأییدشده و همان SHA است. انتشار هم‌زمان با گروه `cloudflare-staging` سری می‌شود.
- پیش از Deploy، job با اعتبارنامهٔ جداگانهٔ D1 وضعیت 0010، 0011، جدول‌ها و ایندکس را فقط می‌خواند. انتشار از اجرای مستقیم اسکریپت محلی رد می‌شود. پس از Deploy، پاسخ `/health` باید همان SHA و readiness مربوط به حساب و تقویم را برگرداند.
- D1 زنده با UUID `025e94e3-8371-4dd3-8d61-b5f32070f355` تطبیق یافت. bookmark خواندنی `000000a4-00000216-00005139-459f34d2c63e39c32f1b51a9f54ab12f` ثبت شد. برنامهٔ مهاجرت فیلترشده فقط `0011_account_deletion.sql` را نشان داد. بررسی readiness روی دیتابیس فعلی طبق انتظار رد شد. مهاجرت 0009 تلگرام معوق ماند. هیچ SQL تغییر‌دهنده و هیچ Restore روی D1 فعال اجرا نشد.
- در بررسی خواندنی ۷ دسامبر ۲۰۲۶، برنامهٔ فیلترشده دوباره فقط 0011 را نشان داد. bookmark جدید `000000a5-000006bc-00005139-87ed4fb50d98a6937a93063d9b63c46c` ثبت شد. شاخهٔ دوردست همچنان `82eff3a` است و GitHub محیط `staging` را بدون reviewer، سیاست محدودیت شاخه یا secret محیط گزارش کرد.
- آزمون SQLite با 0009 معوق، اعمال 0011 و حفظ دادهٔ قدیمی را بررسی کرد. آزمون بازیابی یک snapshot فایل‌دار مستقل را با دفتر حذف بیرونی پاک‌سازی کرد و حذف کاربر/نشست و حفظ حساب مستقل را بررسی کرد. راهنمای owner مسئول نگهداری نسخهٔ رمزگذاری‌شده، کامل بودن ledger، زمان نگهداری و کنترل مسیر rollback است.
- `/health` جدید SHA معتبر، وضعیت سلامت D1 و وضعیت آماده‌بودن چرخه، حساب و Google را بدون دادهٔ شخصی نشان می‌دهد. رخدادهای ثابت خطای ورود، برنامه، Cron و provider به جای متن استثنا و شناسهٔ رخداد ثبت می‌شوند. Invocation logs و trace خاموش و redaction query فعال شده‌اند تا URL callback در گزارش‌ها حذف شود. مانیتور خارجی و هشدار عملیاتی در داشبورد هنوز فعال نشده‌اند.

## ادامهٔ لازم

پیش از Push مالک باید Git را فقط از Worker `rooz-staging` در **Settings → Builds → Disconnect** جدا و هر مسیر انتشار موازی باقی‌مانده را بررسی کند. سپس محدودیت شاخه، بازبینی محیط و دو credential جداگانه را در GitHub تنظیم کند. راهنمای مرحله‌ای، دستور خواندنی بررسی 0011، دستور اعمال پس از تأیید، شرایط rollback و آزمون زنده در [راهنمای انتشار Staging](deployment/STAGING-RELEASE.md) آمده‌اند.

Push و Deploy مجوز صریح جداگانه می‌خواهند. اعمال 0011، انتشار Task 09/10 و آزمون‌های زندهٔ حساب موقت معوق‌اند. Production، دادهٔ کاربران واقعی، رویدادهای واقعی تقویم و Telegram Webhook تغییر نکردند.

## کامیت‌های محلی

- `a400c9be42d9cceb4b9d091535a2901119f5c1a9` پیاده‌سازی Task 10.
- `15657c7` و `c0a80b8` کامیت‌های حفظ‌شدهٔ Task 09.

## نتایج واقعی آزمون

| بررسی | نتیجه |
| --- | --- |
| ممیزی کامل npm | موفق. ۰ Critical، ۰ High، ۸ Moderate |
| Typecheck و lint | موفق. Lint صفر خطای جدید، ۱۷۹ خطای خط پایه و ۳۹ هشدار داشت. |
| واحد و یکپارچه | ۴۱ از ۴۱ موفق. آزمون جدید readiness، بازیابی، محرمانگی سلامت، رد انتشار محلی و گیت SARIF را پوشش داد. |
| Chromium و WebKit ویندوز | ۸ از ۸ در هر اجرا. مجموعهٔ ثبت‌نام در اجرای WebKit از Chrome استفاده می‌کند و پس از تغییر سرور mock دوباره موفق بود. |
| بستهٔ Cloudflare | Build، smoke در `workerd` با D1 ساختگی و Wrangler dry-run موفق بودند. |
| اسرار و Git diff | اسکن index و تاریخچه ۱۱۰۵ شیء را بررسی کرد و موردی گزارش نداد. `git diff --check` موفق بود. |
| گیت CodeQL | SARIF واقعی `82eff3a` به‌علت دو نوع قانون High رد شد. fixture گزارش خالی/ناموفق و High سرکوب‌شده هم رد شد. CodeQL CLI 2.27.6 پس از کنترل SHA-256 بسته، ۸۹ پرس‌وجوی مجموعهٔ پیش‌فرض JavaScript/TypeScript را روی آرشیو فایل‌های ثبت‌شدهٔ `a400c9b` اجرا کرد. SARIF محلی ۰ یافته داشت و از گیت گذشت. هشدارهای GitHub متعلق به SHA قبلی‌اند و CI شاخه پس از Push مجاز باید گزارش نسخهٔ جدید را ثبت کند. |
| ساختار جریان‌های GitHub | `actionlint` هر سه workflow تغییرکرده را بدون خطا بررسی کرد. اجرای واقعی workflow انتشار به کنترل‌های مالک و مجوز صریح وابسته است. |
| Staging زنده | `/health` نسخهٔ پیشین HTTP ۲۰۰ و `googleCalendar:true` داشت. پاسخ سلامت جدید و سفر کاربر Task 09 هنوز زنده آزمایش نشده‌اند. |
