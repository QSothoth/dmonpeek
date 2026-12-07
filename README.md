# DmonPeek

**DmonPeek for Google Drive** is the first DmonPeek extension. Preview specialist files inside Google Drive in desktop Chrome. Select a file and click the leaf-eye icon in the lower-right corner, double-click a supported file in a folder, select it and press Space, or visit its Drive file link. The preview opens in a card above the file list. Its toolbar offers full screen and reload. Reopening the last file in the same tab within one minute can reuse its preview. Drag the icon to reposition it. Press Escape or click outside the card to return to Drive.

**Trying to read a report that opens as source code?** [Preview an HTML file in Google Drive without downloading it](docs/preview-html-in-google-drive.md), with a sample you can try.

![A static field report in the DmonPeek reader](store/preview.png)

Viewer controls follow Chrome’s display language. Chinese locales use Simplified Chinese. Other locales use English.

## Supported files

| Files | What you can inspect |
| --- | --- |
| HTML, HTM | Single-file reports, inline SVG diagrams, tables, embedded images and optional locally scripted charts |
| EML | MIME mail, headers, text or HTML body, inline CID images and attachment names |
| MSG | Outlook message subject, sender, recipients, plain or HTML body and attachment names |
| EPUB | Book title and XHTML chapters in spine order, with packaged raster images |
| STL, OBJ | Isometric, front and top projections, plus triangle count. Accepts binary and ASCII STL and OBJ polygon faces |
| IPYNB | Jupyter v4 cell source, basic headings and saved text, HTML and raster outputs |
| GPX, GeoJSON | Locally drawn routes, points and polygon outlines with names and coordinate counts |
| ICS, VCF | Event dates, time zone labels, locations and common contact fields |
| SRT, VTT | Readable transcripts with cue times and speaker labels where supplied |
| OPML | Nested outlines and feed addresses |

HTML opens as a static preview. Choose **Enable interaction** to run a trusted report’s inline scripts in an isolated frame. **Static view** stops the interactive document. External libraries, remote media, notebook kernels and sibling Drive resources remain unavailable. Models use fixed projections without external OBJ materials. Calendar recurrences appear as rules. EPUB requires readable XHTML chapters. Outlook RTF-only bodies and DRM-protected books are outside the supported subset.

The general input limit is 8 MiB. Subtitle and outline files have a 4 MiB limit. Mesh previews accept up to 60,000 triangles. The reader needs permission to retrieve the selected file from Google. Drive account selection, download restrictions, interstitials and future changes to Drive's UI can affect availability.

## Install

Install [DmonPeek for Google Drive](https://chromewebstore.google.com/detail/dmonpeek-for-google-drive/ncfadfeifcpfhlgfpocmbaollhaobfhk?utm_source=github_readme&utm_medium=referral&utm_campaign=dmonpeek_launch) from the Chrome Web Store, then refresh your Drive tab.

### Install locally (optional)

1. Download the extension ZIP from [GitHub Releases](https://github.com/QSothoth/dmonpeek/releases/latest) and unzip it, or build it from source with the commands below.
2. In desktop Chrome, open `chrome://extensions`, enable Developer mode and choose **Load unpacked**.
3. Select the folder containing `manifest.json` (the `dist` folder for a source build). Reload your Drive tab.

## Build and verify

Use Node.js 22 or newer, npm, Python 3.10+, OpenSSL and Chromium. All runtime JavaScript is bundled in the extension.

```sh
npm ci
npm run build
python -m pip install playwright==1.62.0
python -m playwright install chromium
npm test
npm run package
```

Use a disposable development browser that permits unpacked extensions. You can set `CHROMIUM` to a compatible executable. It loads the unpacked extension into an isolated profile and serves synthetic Drive responses over local HTTPS. Every registered suffix must have a fixture and a content assertion. It also checks the file limit, permissions, unsupported files, embedded images, model projections and closing/reopening the viewer.

## Development

`src/formats.js` is the supported format registry. Each renderer takes file bytes and produces static preview content. Untrusted HTML passes through DOMPurify. The document uses an iframe sandbox and a restrictive Content Security Policy. Add a representative synthetic file and a semantic browser assertion with each supported format.

See [design decisions](DESIGN.md), the [privacy policy](PRIVACY.md) and [store submission notes](store/SUBMISSION.md). DmonPeek is an independent project. Source is available under the [MIT License](LICENSE). Bundled third-party components carry their own licenses in the extension package.

## Why these formats?

Direct user requests include [viewing an HTML file without downloading it](https://support.google.com/drive/thread/77315523/view-html-file-without-downloading?hl=en), [inspecting STL files](https://groups.google.com/g/k-12-fablabs/c/C7jKozEbOPI/m/3sIPBHMQBgAJ), [opening archived Outlook mail](https://support.google.com/drive/thread/16527411/export-emails-and-save-into-google-drive-and-open-it?hl=en) and [reading ebooks](https://support.google.com/drive/thread/59777223/why-cant-i-open-my-epub-books?hl=en). STL support currently covers inspection of one model. Browsing a collection by thumbnail is a separate use case.

Other formats serve adjacent workflows, including reading a route without importing it into a map, inspecting a calendar before importing events, and reading standalone captions. Their inclusion is a product hypothesis. Google publishes a list of [common previewable formats](https://support.google.com/drive/answer/37603); it is not an exhaustive incompatibility list. Drive already offers a [formatted Markdown preview](https://support.google.com/docs/answer/18289341).

To repeat the production test, upload the contents of tests/fixtures to a dedicated link-readable Drive folder. Run `python tests/live.py "FOLDER_URL"` with CHROMIUM set to a developer browser. Use synthetic content in that folder. The test clicks the real preview action, accepts Google's scan warning for the known synthetic email samples when shown, checks rendered contents, and closes the reader.
