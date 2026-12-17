<p align="center">
  <img src="icons/icon-128.png" alt="CUI Feedback Helper logo" width="112">
</p>

<h1 align="center">CUI Feedback Helper</h1>

<p align="center">
  A Chrome extension that fills COMSATS University (CUI) course and faculty feedback surveys in seconds.<br>
  Pick a rating, get a personalized comment, and submit one survey or all of them in one go.
</p>

<p align="center">
  <a href="https://github.com/danish-119/cui-feedback-helper/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/danish-119/cui-feedback-helper?label=download&color=4338ca"></a>
  <img alt="Manifest V3" src="https://img.shields.io/badge/manifest-v3-2e256e">
  <img alt="Chrome" src="https://img.shields.io/badge/Chrome-102%2B-4285F4?logo=googlechrome&logoColor=white">
</p>

> [!IMPORTANT]
> Built and tested on the **CUI Lahore campus** portal (`lhr-sis.comsats.edu.pk`).
> Other campus portals load the extension too, but their feedback pages may look different, so some questions might not be detected. If something is missed on your campus, fill it by hand and please [open an issue](https://github.com/danish-119/cui-feedback-helper/issues).

## Screenshots

<p align="center">
  <img src="screenshots/popup-light.png" alt="Popup on a survey page" width="300">
  &nbsp;&nbsp;
  <img src="screenshots/popup-batch-dark.png" alt="Popup during a batch run, dark mode" width="300">
</p>

<p align="center">
  <img src="screenshots/survey-summary.png" alt="Survey filled with a summary card before submitting" width="820">
  <br><sub>Survey filled automatically, with a summary to review before submitting (demo data).</sub>
</p>

## Features

- **Auto-fill on open.** Opening a survey selects your rating for every question and writes a comment.
- **Personalized comments.** Comments mention the course and instructor, taken from your feedback list. They always stay within the portal's 200-character limit.
- **Rating choice.** Excellent (5), Very good (4) or Good (3).
- **Two submit modes.**
  - **Ask first** shows a summary with **Submit**, **Not now** and **Reset form**.
  - **Auto-submit** submits after a 3-second countdown that you can cancel.
- **Batch fill.** From the feedback list, fill and submit every survey marked *Available*, with a live progress bar and a **Stop** button.
- **Private.** Everything runs in your browser. No data is sent anywhere, and the only permission is `storage` for your settings.
- Light and dark mode.

## Installation

The extension is not on the Chrome Web Store, so you load it manually. This takes about a minute.

1. Go to the [**latest release**](https://github.com/danish-119/cui-feedback-helper/releases/latest) and download `cui-feedback-helper-vX.Y.Z.zip`.
2. Extract the zip to a folder you will keep. Chrome loads the extension from this folder, so don't delete it.
3. Open `chrome://extensions` in Chrome.
4. Turn on **Developer mode** (top-right toggle).
5. Click **Load unpacked** and select the extracted folder. It must contain `manifest.json`.
6. Optionally, click the puzzle icon in the toolbar and **pin** CUI Feedback Helper.

> Works in any Chromium browser: Chrome, Edge, Brave, Opera.

### Updating

Download the new release, replace the files in the same folder, then click the reload button on the extension's card in `chrome://extensions`.

## How to use

1. Sign in to the [CUOnline portal](https://lhr-sis.comsats.edu.pk/) and open **Feedback**.
2. Click the extension icon and choose:
   - **Rating:** Excellent, Very good or Good.
   - **When filled:** Ask first, or Auto-submit.

   Settings save as soon as you click them.

**Fill one survey:** open any *Available* survey. It fills itself, so review it and press **Submit**. You can also click **Fill this survey** in the popup to fill it again.

**Fill all surveys:** stay on the Feedback list page and click **Fill all available surveys**. The extension opens each survey, fills it, submits it, returns to the list, and moves on to the next one. Click **Stop batch** at any time.

> [!TIP]
> Try one survey in **Ask first** mode before running a batch, so you can see exactly what will be submitted.

## Troubleshooting

| Problem | Fix |
| --- | --- |
| Popup says *Open the CUOnline Feedback page* | Open the Feedback page. If it was already open before you installed the extension, reload the tab. |
| *No Available surveys found* | Make sure you are on the Feedback list and some rows show **Available**. |
| A survey was skipped in batch | The portal rejected it. The batch moves on and reports it at the end, so fill that one by hand. |
| Some questions are not filled (other campuses) | Your campus page differs from Lahore's. Fill the rest by hand and open an issue. |

To see debug logs, set `DEBUG = true` at the top of `content.js`, reload the extension, and check the page console for `CUI Feedback Helper:` messages.

## Project structure

```text
manifest.json       Extension manifest (Manifest V3)
background.js       Settings migration on install/update
content.js          Survey detection, filling, on-page UI and batch runner
popup.html/.css/.js Toolbar popup
icons/              Extension icons (16, 32, 48, 128 px)
screenshots/        Images used in this README
```

## Releasing a new version (maintainers)

1. Bump `version` in `manifest.json`, e.g. `2.1.0` → `2.2.0`.
2. Build the zip from the project root in PowerShell:

   ```powershell
   $v = (Get-Content manifest.json | ConvertFrom-Json).version
   New-Item -ItemType Directory -Force dist | Out-Null
   Compress-Archive -Force -Path manifest.json, background.js, content.js, popup.html, popup.css, popup.js, icons -DestinationPath "dist/cui-feedback-helper-v$v.zip"
   ```

3. Commit, tag and publish:

   ```bash
   git commit -am "Release vX.Y.Z"
   git tag vX.Y.Z && git push --follow-tags
   gh release create vX.Y.Z dist/cui-feedback-helper-vX.Y.Z.zip --title "vX.Y.Z" --notes "What changed"
   ```

## Disclaimer

This is an independent student project. It is **not** affiliated with or endorsed by COMSATS University Islamabad. The university name and logo belong to their owners. Feedback helps improve teaching, so review what you submit and use the extension in line with your university's policy.

## Author

Developed by **Muhammad Danish** (FA23-BSE-105), CUI Lahore · [danish-developer.vercel.app](https://danish-developer.vercel.app)
