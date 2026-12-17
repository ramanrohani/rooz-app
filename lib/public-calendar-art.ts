// Inline decorative artwork keeps the public calendar independent of external resources.
export const landscape = `<svg aria-hidden="true" class="landscape" viewBox="0 0 520 194" preserveAspectRatio="xMinYMax slice" xmlns="http://www.w3.org/2000/svg">
<defs>
  <linearGradient id="fade"><stop stop-color="#17483c" stop-opacity="0"/><stop offset=".68" stop-color="#17483c" stop-opacity="0"/><stop offset="1" stop-color="#17483c"/></linearGradient>
  <path id="tree" d="M0 0C-2-19-14-24-5-57L0-100C1-76 15-25 6-14L2 0Z"/>
</defs>
<g fill="none" stroke="#dbedbd" opacity=".19">
  <circle cx="170" cy="103" r="72"/><circle cx="170" cy="103" r="88"/><circle cx="170" cy="103" r="105"/><circle cx="170" cy="103" r="124"/>
</g>
<circle cx="170" cy="103" r="54" fill="#ffd491"/>
<path d="M0 109L77 97L143 119L182 108L277 66L355 101L445 89L520 109V194H0Z" fill="#90b794"/>
<path d="M0 74Q48 84 110 111T230 128L310 100L365 117L520 101V194H0Z" fill="#5d967b"/>
<path d="M0 162Q58 126 130 144T240 133Q335 93 520 145V194H0Z" fill="#397563"/>
<g fill="#153f36"><use href="#tree" transform="translate(24 171)scale(1.32)"/><use href="#tree" transform="translate(54 163)scale(.83)"/>
  <use href="#tree" x="280" y="154"/><use href="#tree" transform="translate(300 151)scale(.65)"/><use href="#tree" transform="translate(319 157)scale(.85)"/>
  <path d="M0 146Q65 140 150 166Q191 174 220 162Q321 116 419 145L520 153V194H0Z"/>
</g>
<path d="M0 181Q74 160 173 184T370 163Q430 150 520 171V194H0Z" fill="#102e29"/>
<path d="M235 37l6 3 6-5m7 12 5 2 5-4m-35 9 4 2 4-3" stroke="#f6e6bc" fill="none" stroke-width="1.45" stroke-linecap="round"/>
<path fill="url(#fade)" d="M0 0H520V194H0Z"/>
</svg>`;

export const calendarStyle = `
@font-face{font-family:Vazirmatn;src:local("Vazirmatn"),url("/fonts/vazirmatn-v33.003.woff2") format("woff2");font-weight:100 900;font-display:swap}
*{box-sizing:border-box}
body{--ink:#152f2a;--green:#165748;--muted:#53685f;--line:#dfe6dd;--red:#aa343e;--pale:#edf5ec;margin:0;background:#f7f7f0;color:var(--ink);font:400 1rem/1.75 Vazirmatn,Tahoma,system-ui,sans-serif}
header,main,footer{width:min(1060px,92%);margin:auto}
header,nav,footer,.brand,.legend,.cta,aside li a,.years,form,.months,.event{display:flex;align-items:center}
a{color:inherit;text-decoration:none}
a:hover,summary:hover{color:var(--green);text-decoration:underline}
:focus-visible{outline:3px solid #9c5900;outline-offset:2px}
header{padding:20px 0;gap:18px}
.brand{gap:8px;font-weight:850;font-size:1.45rem}
.brand span{display:grid;place-items:center;width:40px;height:40px;border-radius:13px;background:#c9edab;font:1.62rem/1 serif}
h1,h2,h3,p,ul{margin:0}
h1{border-inline-start:1px solid #bccdbf;padding-inline-start:18px;font-size:1rem;font-weight:500}
h2,h3{font-size:1.12rem;font-weight:750}
.login,.today,.years a,.months a,button{display:inline-grid;place-items:center;min-height:44px;padding-inline:18px;background:transparent;border:1px solid #b7cbbd;border-radius:14px;color:var(--green);font-weight:650}
.login,.today{margin-inline-start:auto}
.banner{position:relative;overflow:hidden;isolation:isolate;background:#17483c;color:#fffef5;border-radius:28px}
.landscape{position:absolute;left:0;bottom:0;width:min(58%,580px);height:100%;z-index:-1}
.banner div{padding:30px 4%;min-height:194px;max-width:55%;display:flex;flex-direction:column;justify-content:center;align-items:flex-start}
.banner p{font-size:1rem;color:#ccedb0}
.banner h2{font-size:clamp(1.8rem,3.4vw,2.45rem);line-height:1.65}
.banner time{font-family:system-ui,sans-serif;font-variant-numeric:tabular-nums;letter-spacing:.025em;color:#e1eee7}
.banner .occasion{margin-top:8px;color:#ffdda2}
.columns{display:grid;grid-template-columns:1.95fr 1fr;gap:20px;margin-block:20px;align-items:start}
.panel{background:#fffffd;border:1px solid var(--line);border-radius:24px;padding:22px 26px;box-shadow:0 4px 16px #35462804}
nav{gap:8px;margin-bottom:12px}
nav h2{text-align:center;min-width:7.4em;font-size:1.25rem}
.arrow{display:grid;place-items:center;width:44px;height:44px;border-radius:14px;border:1px solid var(--line)}
.arrow:hover,.day:hover,.months a:hover,.years a:hover,.login:hover{background:var(--pale);text-decoration:none}
.disabled{opacity:.3}
.today{background:var(--pale);border-color:transparent}
table{width:100%;border-collapse:collapse;table-layout:fixed;text-align:center}
th{color:var(--muted);padding:6px 0 12px;font-size:.88rem;font-weight:550}
th b{display:none}
td{padding:3px 0;border-top:1px solid #eff2ee;height:58px}
.day{margin:auto;width:min(100%,56px);height:51px;display:grid;place-items:center;position:relative;border-radius:15px;font-size:1.15rem;font-weight:550;font-variant-numeric:tabular-nums}
.day i{position:absolute;bottom:3px;width:5px;height:5px;border-radius:50%;background:currentColor}
.red,th:last-child,.rose,li small{color:var(--red)}
.day.current{box-shadow:inset 0 0 0 2px #1a6c57}
.day.selected{background:var(--green);color:white;font-weight:750}
.day.red.selected{background:#9c343d;box-shadow:none}
.legend{flex-wrap:wrap;border-top:1px solid var(--line);padding-top:14px;margin-top:6px;gap:22px;font-size:.83rem;color:var(--muted)}
.legend span:before{content:"";display:inline-block;vertical-align:middle;width:7px;height:7px;margin-inline-end:7px;background:var(--ink);border-radius:50%}
.legend span:first-child{color:var(--red)}.legend span:first-child:before{display:none}.legend span:last-child:before{background:var(--red);height:5px;width:5px}
aside ul{list-style:none;padding:0;margin:10px 0}
aside li a,.event{gap:14px;padding:12px 0}
li+li,.event+.event{border-top:1px solid var(--line)}
aside time,.tag{flex:none;padding:6px;min-width:43px;text-align:center;border-radius:12px;font-weight:650}
.rose{background:#faedec}
.mint{color:var(--green);background:#eaf4e7}
.blue{color:#2b567d;background:#edf5fc}
li small{display:block;font-size:.79rem}
details,.cta p,footer,aside p,.hint{font-size:.9rem;color:var(--muted)}
aside p,.hint{margin-block:10px}
details{border-top:1px solid var(--line);padding-top:10px}
details a,.event a,.back{text-decoration:underline;text-underline-offset:4px;color:var(--green)}
summary{cursor:pointer;min-height:42px;padding-block:7px}
.cta{background:#e6f1de;justify-content:space-between;padding:22px 28px;gap:16px;border-radius:22px}
.cta a,button{display:inline-block;padding:12px 20px;background:var(--green);color:white;border-radius:14px;font-weight:650;text-align:center}
.cta a:hover,button:hover{background:#123e34;color:white}
footer{gap:22px;padding:26px 0}
aside ul{max-height:300px;overflow:auto;padding-inline:5px;scrollbar-width:thin}
.entry{display:block}.entry+.entry{margin-top:10px}
li .iran{color:var(--green)}li .islamic{color:#694484}.lilac{background:#f1ebfa;color:#694484}
.banner .occasion a{color:inherit;text-decoration:underline;text-underline-offset:4px;white-space:nowrap}
li:target{background:var(--pale)}li .world{color:#2b567d}
.years,.months,form{gap:10px;flex-wrap:wrap;margin-block:14px}
.years a{font-size:.82rem;flex:auto;padding-inline:6px}
.years a[aria-current]{background:var(--green);color:white}
.annual .panel{margin-bottom:16px}
.annual h1{font-size:1.42rem;font-weight:800;border:0;padding:0}
.annual h2{font-size:1.3rem;color:var(--green)}
.annual ul{list-style:none;margin:0;padding:0}
.annual .years a{flex:initial;padding:6px 16px}
.months a{font-size:.93rem;flex:auto;padding-inline:10px}
form{align-items:end}
label{display:flex;flex-direction:column;gap:4px;font-size:.9rem}
label:first-child{flex:1 1 15rem;min-width:0}
input,select,button{font:inherit;color:inherit;padding:8px 12px;min-height:48px;background:white;border:1px solid #b7cbbd;border-radius:12px}
input::placeholder{color:#63746e}
button{background:var(--green);cursor:pointer;color:white;padding-inline:18px}
.event{justify-content:space-between;flex-wrap:wrap}
.event div:last-child{display:flex;align-items:center;gap:10px;flex-wrap:wrap;font-size:.86rem;color:var(--muted)}
.alias,bdi{font-weight:400;color:var(--muted);font-size:.9rem}
bdi{margin-inline-end:14px}
@media(max-width:840px){
 .columns{grid-template-columns:100%;gap:14px;margin-block:14px}
 .banner div{max-width:66%;min-height:165px}
 .landscape{width:52%;height:auto}
 .cta{flex-wrap:wrap}
}
@media(max-width:610px){
 header,main,footer{width:calc(100% - 24px)}
 header{padding:14px 0;gap:12px}
 .brand{font-size:1.2rem;gap:6px}
 .brand span{width:34px;height:34px;border-radius:11px}
 h1{padding-inline-start:12px;font-size:.93rem}
 .login,.today{padding-inline:14px}
 .banner{border-radius:21px}
 .banner div{padding:19px;max-width:100%;min-height:148px;justify-content:flex-start}
 .banner p,.banner time{font-size:.86rem}
 .banner h2{font-size:clamp(1.18rem,5.45vw,1.56rem)}
 .banner .occasion{max-width:59%;overflow-wrap:anywhere}
 .landscape{width:59%;height:auto}
 .panel{padding:14px 16px;border-radius:20px}
 .calendar{padding-inline:7px}
 nav{gap:2px;margin:0 4px 8px}
 nav h2{font-size:1.05rem;min-width:6.8em}
 th span{display:none}
 th b{display:inline;font-weight:600}
 th{padding:5px 0}
 td{height:48px;padding:2px 0}
 .day{height:44px;font-size:1rem;border-radius:13px}
 .legend{font-size:.8rem;padding:12px 6px 0}
 .cta{padding:18px}
 .cta a{width:100%}
}
@media(max-width:360px){.landscape{width:51%}.today{padding-inline:10px}nav h2{min-width:6em}.legend{gap:12px}}

.hub-jump{padding:12px 0 0;text-align:end}
.search-hub{margin:20px 0}
.search-hub h2{font-size:1.38rem;color:var(--green)}
.hub-today{background:var(--pale);border-radius:17px;padding:14px 18px;margin-top:12px}
.hub-date,.hub-results h3{font-weight:800}
.hub-date bdi,.hub-cards bdi{margin-inline:10px}
.hub-today small{color:var(--muted);font-size:.85rem}
.hub-groups{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin-top:12px}
.hub-category{padding:16px;background:#f9fbf8;border:1px solid var(--line);border-radius:16px}
.hub-category h3{font-size:1rem}
.hub-chips{display:flex;flex-wrap:wrap;gap:6px;margin:10px 0}
.hub-chips a{display:grid;place-items:center;border:1px solid var(--line);border-radius:24px;min-height:44px;padding-inline:10px;font-size:.88rem;background:white}
.hub-chips a:hover{background:var(--pale)}
.hub-cards{display:grid;gap:8px;margin-top:8px;padding:0;list-style:none}
.hub-cards li{padding:10px 12px;background:white;border:1px solid var(--line);border-radius:12px;overflow-wrap:anywhere}
.hub-cards strong{display:block}
.hub-cards time{color:var(--green)}
.hub-cards .tag{display:inline-block;font-size:.78rem;padding:2px 8px}
.hub-cards .source{font-size:.8rem}
.hub-results h3 span{padding-inline:8px;color:var(--muted);font-weight:400;font-size:.9rem}
.hub-results h4{font-weight:650;margin-bottom:4px}
.search-hub .hint{line-height:1.6}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
@media(max-width:840px){.hub-groups{grid-template-columns:1fr}}
@media print{header .login,.arrow,.today,.cta,footer,form{display:none}.banner,.banner p,.banner time{background:white;color:black}.landscape{display:none}.columns{display:block}}
`;
