<div align="center">

<img src="media/icon.png" width="128" alt="لوگوی DEVLOOM" />

# DEVLOOM — دکتر فضای کاری

**تشخیصِ فقط‌خواندنی برای پروژه‌تان — با راه‌حل‌های آمادهٔ کپی.** · [English](README.md)

</div>

DEVLOOM فضای کاری شما را اسکن می‌کند، استک شما را تشخیص می‌دهد و چک‌های
«دکتر» را برای وابستگی‌ها، بهداشت محیط، Django، TypeScript، Docker Compose،
سلامت monorepo و سلامت مخزن اجرا می‌کند و راه‌حل‌هایی پیشنهاد می‌دهد که
خودتان کپی می‌کنید. هیچ‌وقت فایل‌های فضای کاری را تغییر نمی‌دهد، هیچ‌وقت دستوری را اجرا
نمی‌کند و هیچ‌جا خبری نمی‌فرستد. در VS Code کار می‌کند، در ترمینال، و در CI —
با خروجی SARIF برای GitHub Code Scanning و یک داشبورد HTML تکی‌فایل برای
به‌اشتراک‌گذاری.

[![CI](https://github.com/Abolfazlrwm/Devloom/actions/workflows/ci.yml/badge.svg)](https://github.com/Abolfazlrwm/Devloom/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/Abolfazlrwm/Devloom?include_prereleases)](https://github.com/Abolfazlrwm/Devloom/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![VS Code engine](https://img.shields.io/badge/VS_Code-1.85%2B-007ACC.svg)](https://code.visualstudio.com/)
[![Runtime deps](https://img.shields.io/badge/runtime_deps-0-10b981.svg)](package.json)

[نصب](#نصب) · [چه چیزهایی را چک می‌کند](#چه-چیزهایی-را-چک-میکند) · [اجرا در CI](#اجرا-در-ci) · [مدل امنیتی](#مدل-امنیتی) · [توسعه](#توسعه)

---

## مطب دکتر

DEVLOOM در پنل مخصوص خودش در نوار Activity زندگی می‌کند — یک آیکن قلب
فاصله با ادیتور شما:

```
 DEVLOOM — Workspace Doctor
├─ Workspace Overview
│   ├─ Python              analyzed
│   ├─ pip                 requirements.txt
│   ├─ Django              framework detected
│   └─ dev · test           package.json scripts
├─ Findings (6)
│   ├─ Errors (3)
│   │   ├─ Hard-coded Django SECRET_KEY        mysite/settings.py:23
│   │   └─ .env is not ignored by git          .gitignore
│   ├─ Warnings (2)
│   │   └─ Django DEBUG mode is enabled        mysite/settings.py:12
│   └─ Info (1)
└─ Scan Details
    ├─ Files scanned     42
    └─ Workspace trust   trusted
```

هر ردیف یافته عملیاتی است: کلیک کنید تا به `file:line` بپرید، برای دیدن
راه‌حل به‌صورت کد، هاور کنید، و از اکشن‌های درون‌خطی برای **کپی راه‌حل** یا
پرسیدن از دستیار اختیاری **هوش مصنوعی** استفاده کنید. دستور
**Devloom: Project Overview** یک گزارش Markdown زنده در پنل پیش‌نمایش
می‌سازد؛ نتیجه‌ها به JSON، Markdown، SARIF یا یک داشبورد HTML تکی‌فایل
برای تیم‌تان خروجی می‌گیرند.

یافته‌های پنل Problems هم **quick fix** دارند: لامپ کنار تشخیص،
**Copy fix** (کپی کد به کلیپ‌بورد) و برای یافته‌هایی که فایل را تغییر می‌دهند،
**Preview fix diff** را پیشنهاد می‌دهد — ادیتور diff بومی VS Code با فایل
فعلی شما در سمت چپ و محتوای پیشنهادی در یک سند مجازیِ فقط‌خواندنی در سمت
راست. این پیش‌نمایش اکیداً فقط-کپی است: DEVLOOM مسیر نوشتن ندارد، هیچ‌وقت
تغییری اعمال نمی‌کند و فقط خطوطی را کپی می‌کنید که خودتان بخواهید.

بعد از هر اجرا، نوار وضعیت **امتیاز سلامت فضای کاری** را نشان می‌دهد — یک
عدد شفاف ۰ تا ۱۰۰ با درجه حرفی (`Devloom 87/100`) که زیر ۸۰ زرد و زیر ۶۰
قرمز می‌شود تا افت کیفیت از چشم پنهان نماند. فرمول شفاف است: هر error
۱۲ امتیاز، هر warning ۵ امتیاز، info نمرهٔ ۱٫۵ و hint نمرهٔ ۰٫۵ کم می‌کند.

نتیجه هم زنده است: یافته‌های دارای فایل در پنل بومی **Problems** کنار خروجی
کامپایلر و linter شما ظاهر می‌شوند و بعد از اولین تحلیل، DEVLOOM وقتی
فایل‌های مهم تغییر کنند (**manifest** ها، lockfile ها، tsconfig، فایل‌های
compose، `.gitignore`، `.devloomrc.json` و...) بی‌سروصدا فضای کاری را دوباره
تحلیل می‌کند — پیشرفت در نوار پنجره، بدون toast، بدون مزاحمت. رفتارها
هر دو تنظیم دارند و تیم‌ها می‌توانند خودِ دکتر را با یک
[`.devloomrc.json`](#تنظیمات-پروژه) کامیت‌شده تنظیم کنند.

فضاهای کاری چندریشه‌ای یک حکم صادق برای هر پوشه می‌گیرند: **Analyze
Workspace** دکتر را کامل در تک‌تک پوشه‌ها اجرا می‌کند — هر کدام با
`.devloomrc.json`، تشخیص‌ها و امتیاز سلامت خودش — و پنل بخش Folders با
امتیاز هر پوشه را اضافه می‌کند. هر یافته می‌داند متعلق به کدام پوشه است
(`folder/file:line`)، پنل Problems تشخیص‌ها را زیر ریشهٔ هر پوشه حل می‌کند
و خروجی SARIF به یک run برای هر پوشه تبدیل می‌شود.

## چه چیزهایی را چک می‌کند

| حوزه               | چک‌ها (شدت هنگام بروز)                                                                                                                                                                                                                                                                                                                                                         |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| وابستگی‌ها         | `package.json` نامعتبر (error) · نبودن `node_modules` (error) · نبودن lockfile (error) · lockfileهای متضاد (error) · عدم تطابق فیلد `packageManager` (error) · چند منبع وابستگی پایتون (warning) · نیازمندی‌های بدون نسخه در requirements.txt (warning) · وابستگی‌های git، تاربال و تگ متحرک (info) · نقاط ورود package.json به فایل‌های ناموجود (warning)                     |
| محیط               | gitignore نشدن `.env` (error) · نبودن یا خارج‌بودن `.env.example` از هم‌گامی (hint) · باقی‌ماندن نشانه‌های تعارض merge در فایل‌ها (error) · نبودن virtualenv پایتون (hint)                                                                                                                                                                                                     |
| Django             | `DEBUG = True` (warning) · `SECRET_KEY` هاردکد یا ناموجود (error) · خالی‌بودن `ALLOWED_HOSTS` (warning) · اپ دارای مدل بدون migration (warning)                                                                                                                                                                                                                                |
| تنظیمات TypeScript | نبودن `tsconfig.json` (warning) · فعال‌نبودن `strict` با ردیابی زنجیرهٔ `extends` (warning) · مقصد شکستهٔ `extends` (error) · مسیر `include` بدون نتیجه (warning) · `target` قدیمی (hint)                                                                                                                                                                                        |
| Docker Compose     | کلید منسوخ `version` در سطح بالا (warning) · تصاویر بدون تگ یا `:latest` (warning) · پایگاه‌داده روی `0.0.0.0` (warning) · رمز هاردکدشده در `environment` (error) · نبودن `env_file` (error)                                                                                                                                                                                   |
| کانتینرها          | Dockerfile بدون `.dockerignore` — پیشنهاد متناسب با استک، با ذکر صریح `COPY . .` (warning) · تصاویر پایه بدون تگ یا `:latest` (warning) · رمزهای `ENV` درون تصویر (warning) · دانلودهای `ADD` ریموت (info)                                                                                                                                                                     |
| بهداشت monorepo    | glob مردهٔ workspace (warning) · مسیر workspace بدون `package.json` (error) · نام تکراری پکیج‌ها (error) · پکیج بدون `name`/`version` (hint) · lockfileهای ترکیبی (warning) · ریشهٔ قابل‌انتشار (warning)                                                                                                                                                                        |
| VCS و رمزها        | نبودن `.gitignore` با پیشنهاد متناسب با استک (warning) · فایل‌های `.env` که `git add .` آن‌ها را کامیت می‌کند (error) · `node_modules`/`venv` روی دیسک ولی ignore نشده (warning) · فایل‌های آشغال OS در ردیابی git (hint) · lockfileهایی که `.gitignore` می‌پوشاندشان (warning) · کلیدهای خصوصی و فایل‌های اعتبارنامه ردیابی‌شده (error) · توکن احراز هویت در `.npmrc` (error) |
| بهداشت مخزن        | نبودن README (warning) · نبودن فایل لایسنس (hint) · نبودن `.editorconfig` با پیشنهاد متناسب با استک (hint) · `package.json` بدون اسکریپت `test` (info) · README تقریباً خالی (info)                                                                                                                                                                                             |
| CI                 | نبودن هیچ تنظیم CI در میان GitHub Actions/GitLab/CircleCI/Azure/Bitbucket/Travis/Drone/Woodpecker/Jenkins — استارتر Actions قابل‌کپی و متناسب با مدیر پکیج (info) · رمزهای تحت‌اللفظی در env ورک‌فلو (warning) · نصب وابستگی بدون کش (hint)                                                                                                                                    |

**استک‌های تشخیص‌داده‌شده:** Python، JavaScript، TypeScript (تحلیل کامل)؛
Go، Rust، Java، C#، Ruby، PHP (فقط گزارش). مدیر پکیج‌ها: pnpm، npm، yarn،
pip، Poetry، uv، Pipenv. فریم‌ورک‌ها: Django، Flask، FastAPI، Express،
NestJS، Next.js، React، Vue، Vite.

## نصب

**افزونهٔ ویرایشگر را می‌خواهی؟** [آخرین بستهٔ VSIX](https://github.com/Abolfazlrwm/Devloom/releases/latest)
را بگیر و در بخش Extensions گزینهٔ `Install from VSIX` را انتخاب کن.
برای گزارش خودکار [راهنمای CI](docs/ci.md) را ببین. [آزمون‌های مقایسه](test/baseline.test.ts)
نشان می‌دهند چرا صرفاً عوض شدن شمارهٔ خط، مورد تازه محسوب نمی‌شود.

**یک خط (macOS، Linux، WSL، Git Bash)** — آخرین نسخه را می‌گیرد و در
اولین CLI ادیتوری که پیدا کند (`code`، `codium` و...) نصب می‌کند:

```bash
curl -fsSL https://raw.githubusercontent.com/Abolfazlrwm/Devloom/main/scripts/install.sh | sh
```

**از Release گیت‌هاب (همه‌جا کار می‌کند، بدون نیاز به حساب)**

1. آخرین `devloom-<version>.vsix` را از
   [Releases](https://github.com/Abolfazlrwm/Devloom/releases) بگیرید.
2. VS Code → نمای Extensions (`Ctrl+Shift+X`) → `···` → **Install from
   VSIX...** → فایل را انتخاب کنید.

**از Open VSX** (VSCodium، Gitpod، Windsurf، Theia — با اولین انتشارِ
نگهدارنده فعال می‌شود که فقط به یک حساب رایگان ایمیلی نیاز دارد):

```bash
codium --install-extension Abolfazlrwm.devloom
```

**از سورس**

```bash
git clone https://github.com/Abolfazlrwm/Devloom.git
cd Devloom
pnpm install --frozen-lockfile
pnpm vsix
code --install-extension devloom-*.vsix
```

نیازمند VS Code 1.85 به بالا.

## اجرا در CI

افزونه یک CLI بدون وابستگی از همان هستهٔ اصلی می‌سازد — همان دکتر، بدون
نیاز به ادیتور:

```bash
node dist/cli.js analyze . --format markdown                 # گزارش متنی
node dist/cli.js analyze . --format sarif -o devloom.sarif   # برای Code Scanning
node dist/cli.js analyze . --fail-on warning                 # کد خروج ۱ برای warning به بالا
node dist/cli.js analyze . --baseline devloom-baseline.json  # فقط یافته‌های جدید شکست می‌دهند
```

می‌خواهید دکتر را روی یک پروژهٔ موجود به کار بگیرید؟ یک گزارش JSON را به‌عنوان
baseline کامیت کنید تا CI فقط روی یافته‌هایی شکست بخورد که در آن نیستند — جزئیات در
[بخش baseline در docs/ci.md](docs/ci.md#adopting-devloom-on-an-existing-codebase-baselines).
گزارش جدید را در فایلی جدا ذخیره کن. در خروجی JSON،
[فهرست `summary.baseline.newIndexes`](docs/ci.md#read-a-comparison-in-json)
جای موارد تازه را در فهرست کامل نشان می‌دهد. شمارش از صفر شروع می‌شود؛
مثلاً عدد ۲ به مورد سوم اشاره دارد. موارد قبلی هم در گزارش می‌مانند.

فایل SARIF را با `github/codeql-action/upload-sarif@v3` آپلود کنید تا هر
یافته به یک alert در code scanning تبدیل شود (rule = شناسهٔ یافته). این
مخزن همین اسکن را روی خودش اجرا می‌کند — ابزار DEVLOOM را زیر
**Security → Code scanning** ببینید. دستور کامل برای GitHub Actions و
هر CI دیگری در [docs/ci.md](docs/ci.md) است.

## دستورها

| دستور                               | توضیح                                                                                         |
| ----------------------------------- | --------------------------------------------------------------------------------------------- |
| `Devloom: Project Overview`         | آخرین تحلیل را به‌صورت پیش‌نمایش Markdown رندر می‌کند (در صورت نیاز اول دکتر را اجرا می‌کند). |
| `Devloom: Analyze Workspace`        | تحلیل کامل فقط‌خواندنی با پیشرفت و امکان لغو.                                                 |
| `Devloom: Open Finding`             | پرش به یافته در `file:line`.                                                                  |
| `Devloom: Copy Fix`                 | کپی راه‌حل یافتهٔ انتخاب‌شده به کلیپ‌بورد.                                                     |
| `Devloom: Preview Fix Diff`         | بازکردن ادیتور diff بومی برای راه‌حل یافته (فقط کپی، هرگز اعمال نمی‌شود).                     |
| `Devloom: Export Report (JSON)`     | ذخیرهٔ گزارش به‌صورت JSON.                                                                     |
| `Devloom: Export Report (Markdown)` | ذخیرهٔ گزارش به‌صورت Markdown.                                                                 |
| `Devloom: Export Report (SARIF)`    | ذخیرهٔ گزارش به‌صورت SARIF 2.1.0 برای Code Scanning و سایر مصرف‌کننده‌های CI.                  |
| `Devloom: Export Report (HTML)`     | ذخیرهٔ گزارش به‌صورت یک داشبورد HTML تکی‌فایل — بدون JS و بدون فایل خارجی، همه‌جا باز می‌شود.  |
| `Devloom: Configure AI Assistant`   | ذخیره یا حذف کلید OpenAI شما (BYOK).                                                          |
| `Devloom: Explain Finding with AI`  | توضیح یک یافته توسط دستیار اختیاری.                                                           |

## تنظیمات

| تنظیم                           | پیش‌فرض                             | توضیح                                                               |
| ------------------------------- | ----------------------------------- | ------------------------------------------------------------------- |
| `devloom.analysis.maxFiles`     | `5000`                              | بیشترین تعداد فایل جمع‌شده در هر اسکن.                              |
| `devloom.analysis.excluded`     | `node_modules`، `.git`، `venv` و... | نام پوشه‌هایی که از اسکن حذف می‌شوند.                               |
| `devloom.analysis.maxReadChars` | `200000`                            | فایل‌های بلندتر از این تعداد کاراکتر هنگام خواندن حذف می‌شوند.      |
| `devloom.ai.enabled`            | `false`                             | فعال‌سازی دستیار اختیاری هوش مصنوعی (کلید خودتان).                  |
| `devloom.ai.model`              | `gpt-4o-mini`                       | مدل چت OpenAI دستیار.                                               |
| `devloom.statusBar.enabled`     | `true`                              | نمایش امتیاز سلامت در نوار وضعیت بعد از هر تحلیل.                   |
| `devloom.problems.enabled`      | `true`                              | نمایش یافته‌ها به‌صورت Diagnostic در پنل بومی Problems.             |
| `devloom.analyze.autoRefresh`   | `true`                              | بعد از اولین تحلیل، تحلیل مجدد بی‌صدا هنگام تغییر فایل‌های تحت‌نظر. |

## تنظیمات پروژه

تنظیمات VS Code برای هر کاربر است. برای تصمیم‌هایی که مالِ **مخزن** هستند —
تنظیم شدت‌ها، خاموش‌کردن خانواده‌ها، حذف مسیرها — یک `.devloomrc.json`
کنار manifest خود کامیت کنید:

```jsonc
{
  "$schema": "./schemas/devloomrc.schema.json",
  // شناسه‌های دقیق همیشه بر wildcard اولویت دارند.
  "rules": {
    "repo.license-missing": "off", // خاموش‌کردن فقط این چک
    "tsconfig.*": "warning", // یک خانوادهٔ کامل یک‌جا
    "env.gitignore-env": "error", // error | warning | info | hint | off
  },
  // معنای gitignore؛ یافته‌های زیر این مسیرها از گزارش
  // و از امتیاز سلامت حذف می‌شوند.
  "ignore": ["vendor/", "generated/**"],
}
```

- کامنت و کاما در انتها آزاد است (با JSONC پارس می‌شود).
- فایل داخل ادیتور با یک JSON Schema همراه افزونه اعتبارسنجی می‌شود و
  خود دکتر هم دوباره آن را چک می‌کند: فایل خراب، شناسهٔ قانون ناشناخته یا
  کلید اشتباه خودش یک یافته می‌شود — تنظیم‌ اشتباه هرگز بی‌صدا نیست.
- `rules` شناسهٔ دقیق چک (`env.gitignore-env`)، wildcard خانواده
  (`tsconfig.*`) یا نام bare خانواده (`tsconfig`) را می‌پذیرد. برای دیدن
  شناسه‌های دقیق فضای کاری خودتان، گزارش JSON را خروجی بگیرید.
- `ignore` از معنای gitignore پیروی می‌کند (`vendor/`، `generated/**`، `!keep`).
- گزارش‌ها صادق‌اند: هر دو خروجی و Project Overview می‌گویند چند یافته
  حذف یا تغییر شدت داده شده — دکترِ ساکت‌شده، یک انتخابِ قابل‌مشاهده می‌ماند.

## مدل امنیتی

- **فقط‌خواندنی.** DEVLOOM هرگز فایل‌های فضای کاری را تغییر نمی‌دهد و هرگز
  دستور shell اجرا نمی‌کند. راه‌حل‌ها متنِ قابل‌کپی هستند و خودتان اعمال می‌کنید.
- **رمزها محلی می‌مانند.** از فایل‌های `.env` فقط _نام_ متغیرها خوانده
  می‌شود؛ مقادیر هرگز وارد یافته‌ها، tooltip ها، گزارش‌ها یا لاگ‌ها نمی‌شوند.
- **اعتماد فضای کاری.** اعلام‌شده به‌صورت `limited`: در فضاهای کاری
  غیرمطمئن، تحلیل فقط‌خواندنی می‌ماند و چک‌هایی که محتوای فایل‌های محیطی را
  می‌خوانند حذف می‌شوند. فضاهای کاری مجاز پشتیبانی نمی‌شوند.
- **هوش مصنوعی اختیاری و BYOK است.** پیش‌فرض خاموش. کلید در SecretStorage
  ویژوال استودیو کد ذخیره می‌شود، قبل از اولین درخواست رضایت صریح گرفته
  می‌شود و فقط متادیتای یافته‌ها و نام استک ارسال می‌شود — هرگز محتوای فایل
  یا مقادیر محیطی.
- **بدون تله‌متری.** بدون analytics، بدون گزارش خرابی، بدون دادهٔ مصرف.

سیاست کامل: [SECURITY.md](SECURITY.md).

## توسعه

نیازمند Node.js نسخهٔ 24.5 به بالا و pnpm 9 (حداقل نسخهٔ موردنیاز `@vscode/test-electron`).

```bash
pnpm install --frozen-lockfile
pnpm lint         # eslint شامل نگهبان معماری (هیچ vscode داخل src/core)
pnpm format:check # prettier
pnpm typecheck    # tsc --noEmit در حالت strict
pnpm test         # سوئیت core با vitest (fixtures + تست‌های معماری)
pnpm test:coverage # همان سوئیت با پوشش v8 و آستانه‌های اجباری
pnpm build        # باندل esbuild به dist/
pnpm vsix         # بسته‌بندی .vsix آمادهٔ انتشار
pnpm test:vsix    # اجرای VSIX بسته‌بندی‌شده داخل VS Code واقعی (چندپوشه‌ای هم)
```

با پیکربندی **Run Extension** دیباگ کنید (F5). سوئیت core روی یک
فایل‌سیستم درون‌حافظه‌ای اجرا می‌شود، پس رفتار آن روی CI لینوکس و ویندوز
یکسان است.

### معماری

```
src/
  extension.ts        نقطهٔ ورود باریک VS Code
  core/               موتور تحلیل مستقل از فریم‌ورک (بدون import از vscode)
    types.ts          FileReader، Check، Finding، ProjectContext
    fs/               walker + خواندن‌های محافظت‌شده (فقط FileReader)
    analyzer/         تشخیص زبان، مدیر پکیج، فریم‌ورک
    doctor/           موتور چک + checks/ (deps، env، django، compose،
                      tsconfig، monorepo، vcs، repo) + تطبیق‌دهندهٔ
                      gitignore و امتیازدهی سلامت
    report/           سازنده‌های گزارش overview، JSON، Markdown، SARIF و HTML
    ai/               لایهٔ اختیاری BYOK
  vscode/             چسب VS Code: دستورها، tree، documents، نوار وضعیت
  cli/                CLI بدون ادیتور (bin → dist/cli.js)
media/                آیکن + گرافیک نوار Activity (بازتولید با scripts/)
walkthroughs/         متن مراحل walkthrough خوش‌آمدگویی
test/
  fixtures/           پروژه‌های نمونهٔ node-basic، django-basic و plain
  *.test.ts           سوئیت‌های core + نگهبان‌های معماری و manifest
```

مرز core/VS Code دو بار اعمال می‌شود: با قانون restricted-imports در
ESLint و با تست‌های معماری که اگر `src/core` روزی `vscode` یا builtin های
Node را import کند CI را قرمز می‌کنند.

### انتشار

انتشارها با تگ پیش می‌روند. پوش کردن `v*` ماتریس کامل اعتبارسنجی را اجرا
می‌کند، VSIX را می‌بسند و یک GitHub Release با فایل ضمیمه منتشر می‌کند
(`.github/workflows/release.yml`). فقط Conventional Commits؛ تاریخچهٔ
`main` هرگز بازنویسی نمی‌شود.

### رجیستری‌ها

GitHub Releases کانال اصلی انتشار است — هر تگ `v*` به‌طور خودکار یک VSIX
قابل دانلود منتشر می‌کند و هیچ اعتبارنامه‌ای لازم نیست. Open VSX (رجیستری
VSCodium، Gitpod، Windsurf و Theia) فقط یک توکن رایگان فاصله دارد: یک توکن
دسترسی در [open-vsx.org](https://open-vsx.org) بسازید، آن را با نام
`OVSX_PAT` در secret های مخزن ذخیره کنید و workflow انتشار نسخه‌های بعدی را
خودکار بالا می‌برد. Marketplace ویژوال استودیو کد عمداً از خط انتشار خارج
شده است — ثبت‌نام آن به تأیید پرداخت منطقه‌ای (کارت بانکی) نیاز دارد و
DEVLOOM عمداً روی هیچ کارتی قفل نمی‌شود. جزئیات کامل در
[docs/publishing.md](docs/publishing.md) است.

## نقشهٔ راه

- 0.6 ✅ — پیش‌نمایش diff برای راه‌حل‌ها (منتشر شد: فقط کپی، هرگز خودکار اعمال‌نشدنی)
- 0.7 ✅ — فضاهای کاری چندریشه‌ای: یک حکم برای هر پوشه (منتشر شد)
- 0.8 ✅ — گزارشی که می‌شود به اشتراک گذاشت: یک داشبورد HTML تکی‌فایل (منتشر شد)
- 0.9 ✅ — سه دور جدید برای دکتر: تنظیمات CI، ‏.dockerignore، ‏.editorconfig (منتشر شد)
- 0.10 ✅ — جاروی کامل دکتر: دوازده چک جدید در رمزها، زنجیرهٔ تأمین، یکپارچگی Node، کانتینرها و CI (منتشر شد)
- بعداً — رابط چندزبانه، فضاهای کاری ریموت و container ها (خارج از محدودهٔ 0.x)

## تغییرات

مستندات کامل تغییرات در [CHANGELOG.md](CHANGELOG.md) است.

## لایسنس

MIT © Abolfazlrwm
