# Chrome Web Store submission

## Name

DmonPeek for Google Drive

## Summary

Preview reports, email, ebooks, 3D models, notebooks, maps and other specialist files in Google Drive.

## Description

Double-click a supported file in Drive or open its file link. Read formatted HTML reports, archived email, ebook chapters and saved notebook output. Inspect model projections, geographic tracks, calendars, contacts, transcripts and outlines without manually saving a copy.

The reader supports HTML, HTM, EML, MSG, EPUB, STL, OBJ, IPYNB, GPX, GeoJSON, ICS, VCF, SRT, VTT and OPML. Documents are displayed in a sandbox. Preview content is processed on your device. HTML opens with static SVG diagrams. For reports you trust, choose Enable interaction to run their embedded scripts in an isolated viewer. External resources stay blocked.

## Single purpose

Render selected Google Drive files for inspection inside desktop Chrome.

## Host access explanations

The content script reads filenames and file identifiers on drive.google.com to offer previews. The worker requests only the selected item's content from drive.usercontent.google.com using the current Google session. Parser code ships inside the ZIP. No remote code or analytics are used.

## Publisher materials

Build the extension with npm run package. Upload the extension ZIP with manifest.json at the archive root. Use preview.png as the 1280 × 800 screenshot and icons/128.png as the store icon. Host PRIVACY.md at a public URL accessible to reviewers. Complete the publisher identity, contact, privacy disclosures and distribution settings in the developer dashboard. Use the maintained source and privacy URLs after the repository goes public.

## Reviewer instructions

Load or install the extension, open Google Drive and use an account with download access to the synthetic files in tests/fixtures. Double-click field-report.html. Check the formatted station table and close the viewer. Open observation.eml and inspect its decoded subject, embedded image and attachment name. All fixtures are generated for testing.

[Chrome publishing guide](https://developer.chrome.com/docs/webstore/publish)
