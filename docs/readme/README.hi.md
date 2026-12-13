[English](../../README.md) · [简体中文](./README.zh-CN.md) · [日本語](./README.ja.md) · [한국어](./README.ko.md) · [Español](./README.es.md) · [Português](./README.pt-BR.md) · [Deutsch](./README.de.md) · [Français](./README.fr.md) · **हिन्दी**

<div align="center">
  <img src="../../.github/logo.svg" alt="commitscape" width="64" height="64" />
  <h1>commitscape</h1>
  <p>git इतिहास से रिपॉज़िटरी एनालिटिक्स: क्या हुआ, किसने बनाया, और कोड कहाँ कमज़ोर है।</p>
</div>

<p align="center">
  <a href="https://github.com/pixelactstudio/commitscape/actions/workflows/ci.yml">
    <img src="https://github.com/pixelactstudio/commitscape/actions/workflows/ci.yml/badge.svg" alt="CI" />
  </a>
  <a href="https://github.com/pixelactstudio/commitscape/actions/workflows/docker.yml">
    <img src="https://github.com/pixelactstudio/commitscape/actions/workflows/docker.yml/badge.svg" alt="Docker" />
  </a>
  <a href="#लाइसेंस">
    <img src="https://img.shields.io/badge/license-MIT%20or%20Apache--2.0-blue" alt="MIT / Apache-2.0" />
  </a>
</p>

commitscape किसी रिपॉज़िटरी का पूरा इतिहास पढ़ता है और उसे एक Report में बदलता है: समय के साथ गतिविधि, काम करने वाले लोग और क्या वे अब भी सक्रिय हैं, हर फ़ोल्डर का मालिक कौन है, Hotspots जहाँ बदलाव और आकार मिलते हैं, हमेशा साथ बदलने वाली फ़ाइलें, Knowledge Islands, रिलीज़ और डिपेंडेंसी। हर संख्या बताती है कि वह क्या गिनती है, और कोई भी अनुमान नहीं है। यह git के अपने डेटा से पढ़ता है, इसलिए बड़ी रिपॉज़िटरी का इतिहास भी कुछ ही सेकंड में पढ़ लेता है।

![commitscape की अपनी Report, commitscape द्वारा बनाई गई](../../.github/commitscape-card.svg)

इसे इस्तेमाल करने के तीन तरीके हैं:

1. **टर्मिनल में।** किसी भी git रिपॉज़िटरी में `npx commitscape` चलाएँ और उसकी Report का निजी लिंक पाएँ, या सिर्फ़ एक सवाल पूछें: `commitscape risk`, `commitscape releases`, `commitscape deps`, `commitscape health`।
2. **साइट पर।** GitHub से साइन इन करें और कोई भी सार्वजनिक रिपॉज़िटरी खोलें, या commitscape के केवल-पढ़ने वाले GitHub App से अपनी रिपॉज़िटरी चुनें, निजी भी।
3. **GitHub Actions में।** इस रिपॉज़िटरी की [actions](../../actions) से हर pull request पर रिव्यू नोट्स, हर रिलीज़ पर रिलीज़ नोट्स, जोखिम वाली डिपेंडेंसी के लिए एक issue, और README के लिए Cards।

प्रोजेक्ट अभी शुरुआती दौर में है। CLI और साइट शुरू से अंत तक काम करते हैं।

## शुरुआत

```sh
npx commitscape
```

इतिहास आपकी मशीन पर पढ़ा जाता है। Report तभी अपलोड होती है जब आप हाँ कहें (Enter का मतलब हाँ), एक ऐसी कुंजी से लॉक होकर जो सिर्फ़ लिंक में है, और लिंक आपके ब्राउज़र में खुलता है। लिंक डिफ़ॉल्ट रूप से 4 घंटे चलता है; `--expires 12` उसे 12 घंटे रखता है, `--no-open` सिर्फ़ लिंक दिखाता है, और `--yes` बिना पूछे अपलोड करता है। `commitscape share --list` इस मशीन के बनाए लिंक दिखाता है और `--delete <link>` किसी एक को हटाता है।

## इंस्टॉल

| कैसे | कमांड |
|---|---|
| npm | `npx commitscape`, `pnpm dlx commitscape`, `npm install -g commitscape` |
| Homebrew | `brew install pixelactstudio/commitscape/commitscape` |
| winget | `winget install DevTalan.Commitscape` |
| Scoop | `scoop bucket add pixelactstudio https://github.com/pixelactstudio/scoop-bucket`, `scoop install commitscape` |
| Arch (AUR) | `yay -S commitscape-bin` |
| Debian, Ubuntu | `sudo apt install ./commitscape_*_amd64.deb` |
| Fedora, RHEL | `sudo dnf install ./commitscape-*.x86_64.rpm` |
| Cargo | `cargo install commitscape` |
| Nix | `nix run github:pixelactstudio/commitscape` |
| बाइनरी | [नवीनतम रिलीज़](https://github.com/pixelactstudio/commitscape/releases/latest) से अपने प्लेटफ़ॉर्म का आर्काइव |

पहले से बनी बाइनरी x64 और ARM पर Linux (glibc या musl), Intel और Apple silicon पर macOS, और x64 पर Windows के लिए हैं। npm पैकेज सिर्फ़ आपके प्लेटफ़ॉर्म की बाइनरी इंस्टॉल करता है, इंस्टॉल के समय कुछ नहीं चलाता, और चलने के लिए Node की ज़रूरत नहीं।

## कमांड

| कमांड | क्या करता है |
|---|---|
| `commitscape [path]` | `commitscape share` जैसा ही |
| `commitscape share [path]` | इस रिपॉज़िटरी की Report का लॉक किया हुआ लिंक; `--list` और `--delete <link>` से संभालें |
| `commitscape risk [path] --window 1y` | कोड कहाँ कमज़ोर है और कौन उसे संभाल सकता है: सारांश, Hotspots, साथ बदलने वाली फ़ाइलें, ऐसा कोड जिसके मालिक जा चुके हैं, Knowledge Islands |
| `commitscape releases [path]` | किसी टैग परिवार और चैनल की हर रिलीज़, उसकी सीमा, आकार, लोग और रिलीज़ की लय के साथ |
| `commitscape release-notes [path] --tag v2.1.0` | किसी वर्शन टैग के रिलीज़ नोट्स, या टैग से पहले `--tag HEAD`: प्रकार के अनुसार कमिट और लोगों को धन्यवाद, पहली बार योगदान देने वालों का स्वागत |
| `commitscape review --base main --head <branch>` | pull request के लिए नोट्स: सुझाए गए रिव्यूअर, जिन Hotspots को वह छूता है, और वे फ़ाइलें जो आम तौर पर साथ बदलती हैं पर छूट गईं |
| `commitscape deps [path] --flagged` | HEAD पर मैनिफ़ेस्ट की हर सीधी डिपेंडेंसी, उसकी नवीनतम रिलीज़, उसकी रिपॉज़िटरी के आख़िरी कमिट, Maintainers, Bus Factor और एक स्थिति के साथ: retired, abandoned, one person, quiet, healthy या unknown |
| `commitscape health [path]` | कोई प्रोजेक्ट ज़िंदा है या नहीं और क्या वह एक ही व्यक्ति पर टिका है, किसी पाथ, GitHub URL या `owner/name` से |
| `commitscape compare <repo> <repo> [<repo> <repo>]` | 2 से 4 रिपॉज़िटरी साथ-साथ: स्थिति, Maintainers, Bus Factor, रिलीज़, जवाब देने का समय, कोड की उम्र, कौन काम करता है और 24 महीनों की गतिविधि |
| `commitscape org <folder>` | किसी फ़ोल्डर, सूची (`--repos owner/a,owner/b`) या GitHub संगठन या यूज़र (`--owner <login>`) की हर रिपॉज़िटरी की एक पंक्ति |
| `commitscape codeowners [path] --out .github/CODEOWNERS` | हर फ़ोल्डर में कमिट किसने किए, उससे एक CODEOWNERS फ़ाइल; फ़ाइल पुरानी हो तो `--check` 1 के साथ बाहर निकलता है |
| `commitscape surviving [path] --person <id>` | किसी व्यक्ति की Surviving Lines: HEAD पर वे पंक्तियाँ जो blame उसे देता है, री-फ़ॉर्मैट छोड़कर |
| `commitscape get <answer> [path]` | साइट का कोई भी जवाब, उसी JSON में, किसी लोकल रिपॉज़िटरी से: `get /api/risk?rank=complexity`, `get releases`; `get list` सब बताता है |

हर कमांड `--format table`, `json` या `markdown` में प्रिंट करती है; `--json` का मतलब `--format json` है। `compare` और `org` `--share` से लिंक भी देते हैं। किसी भी कमांड पर `--help` सारे विकल्प दिखाता है।

## GitHub Actions

| Action | क्या करता है |
|---|---|
| [review](../../actions/review) | हर pull request पर रिव्यू नोट्स कमेंट करता है: रिव्यूअर, Hotspots, छूटी फ़ाइलें |
| [release](../../actions/release) | हर प्रकाशित रिलीज़ में रिलीज़ नोट्स जोड़ता है |
| [deps](../../actions/deps) | उन डिपेंडेंसी का एक issue रखता है जो retired, abandoned या एक ही व्यक्ति के हाथ में हैं |
| [card](../../actions/card) | साइट के Cards को आपकी रिपॉज़िटरी में रखता है और शेड्यूल पर ताज़ा करता है |

```yaml
- uses: pixelactstudio/commitscape/actions/review@v1
```

## साइट पर

- **कोई भी सार्वजनिक GitHub रिपॉज़िटरी।** `/gh/<owner>/<name>` पर जाएँ। GitHub की जानकारी तुरंत दिखती है, और इतिहास पढ़ने के बाद Report आती है: ज़्यादातर रिपॉज़िटरी के लिए कुछ सेकंड।
- **आपकी अपनी रिपॉज़िटरी।** commitscape के केवल-पढ़ने वाले GitHub App से रिपॉज़िटरी चुनें। निजी रिपॉज़िटरी की Report सिर्फ़ उन्हें दिखती है जिन्हें GitHub देखने की अनुमति देता है।
- **API और MCP।** हर स्क्रीन का जवाब `/api` के तहत JSON में है, और `/mcp` से कोई MCP क्लाइंट रिपॉज़िटरी खोजकर उसकी Report पढ़ सकता है।
- **सबके लिए खुला।** Cards और साझा की गई Reports। बाकी हर पेज के लिए GitHub से साइन इन करना होता है।

## गोपनीयता

- आपकी मशीन पर, जब तक आप हाँ न कहें, commitscape किसी रिपॉज़िटरी को कहीं नहीं भेजता।
- `share` (और अकेला `commitscape`) Report को AES-256-GCM से एन्क्रिप्ट करके अपलोड करता है। कुंजी सिर्फ़ लिंक में `#` के बाद है, जिसे ब्राउज़र कभी नहीं भेजते, इसलिए साइट वह रखती है जिसे वह पढ़ नहीं सकती। कोई ईमेल पता कभी शामिल नहीं होता।
- `share`, `health` या `surviving` का हर रन एक गुमनाम उपयोग गिनती भेजता है: कमांड, कितना समय लगा, कैसे ख़त्म हुआ, वर्शन और आपका प्लेटफ़ॉर्म, एक रैंडम id के साथ। `COMMITSCAPE_TELEMETRY=0` या `DO_NOT_TRACK=1` इसे बंद करता है।
- कोई अपडेट जाँच नहीं, और इंस्टॉल के समय कुछ नहीं चलता। साइट पर कोई ईमेल पता Builder से बाहर नहीं जाता।

## यह कैसे बना है

एक Rust इंजन git इतिहास पढ़ता है, आपकी मशीन पर CLI में और साइट के लिए Builder में। साइट (Node पर TanStack Start) हर पेज सर्वर पर बनाती है और कभी git नहीं चलाती। इंजन सर्विस (Rust) हर Build के लिखे pack से साइट के सवालों का जवाब देती है। Builder रिपॉज़िटरी को क्लोन करके `commitscape build` चलाता है। डेटा Postgres और एक S3-संगत बकेट में रहता है।

![कौन किससे बात करता है: साइट, इंजन सर्विस, Builder, Postgres, बकेट और GitHub](../diagrams/system.svg)

अंग्रेज़ी README में यह कैसे बना है और इस पर कैसे काम करें, यह विस्तार से है।

- [डोमेन शब्दावली](../../CONTEXT.md)
- [आर्किटेक्चर निर्णय](../adr)
- [ख़ुद होस्ट करना](../../DEPLOY.md)

## डेवलपमेंट

ज़रूरतें: Rust (stable), Node.js 24, pnpm 12 और Docker।

```sh
git clone git@github.com:pixelactstudio/commitscape.git
cd commitscape
pnpm install
pnpm services
cargo xtask fixtures --force
cargo build --release -p commitscape
cp apps/site/.env.example apps/site/.env
cp apps/builder/.env.example apps/builder/.env
cp apps/engine/.env.example apps/engine/.env
pnpm dev:engine
pnpm dev:builder
pnpm dev:site
```

साइट [http://localhost:3100](http://localhost:3100) पर चलती है, और इंजन सर्विस पोर्ट 4100 पर। Turborepo हर टास्क चलाता है, और हर ऐप Vite+ से बिल्ड और टेस्ट होता है। CI हर pull request पर सारी जाँचें चलाता है, और Renovate डिपेंडेंसी को ताज़ा रखता है। कमिट और pull request के शीर्षक [Conventional Commits](https://www.conventionalcommits.org/) का पालन करते हैं; release-please उन्हीं से वर्शन, चेंजलॉग और रिलीज़ बनाता है।

## लाइसेंस

commitscape ओपन-सोर्स सॉफ़्टवेयर है, आपकी पसंद से [MIT लाइसेंस](../../LICENSE-MIT) या [Apache लाइसेंस 2.0](../../LICENSE-APACHE) के तहत। Copyright 2026 Dev Talan।

[Pixelact Studio](https://pixelactstudio.com) का एक ओपन-सोर्स प्रोजेक्ट।
