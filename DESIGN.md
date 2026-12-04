# The Drive reader

Select a supported file to reveal the DmonPeek icon in the lower-right corner. Click it, double-click the row, or press Space to open the reader. A direct file link opens the reader once per file. Single-click keeps the native Drive selection. The viewer opens in a centered card. Its toolbar groups the DmonPeek mark and filename on the left, with report mode, reload, fullscreen and close actions on the right. Desktop documents have a 20 px horizontal gutter. Compact screens retain the brand mark and use an 8 px gutter. Clicking the dimmed area outside dismisses the card. Keyboard focus is visible and closing the reader restores its trigger. Narrow screens retain a 10 px horizontal gutter.

The report controls follow Chrome’s display language (Simplified Chinese for Chinese locales, English otherwise). Static HTML preserves inline SVG geometry and embedded styles. A report with local scripts gets a separate Enable interaction action. Switching back discards the running document. External script and stylesheet dependencies are identified in the toolbar.

Geographic previews lead with the feature name, geometry and coordinate count. A coordinate grid, north indicator and labeled bounds supply orientation without contacting a map provider. Original filenames, feature names and author-written document content keep their original language.

## Iconography and controls

The custom mark in `icons/mark.svg` combines a rising leaf tip with an eye cut into the blade and a solid pupil. It uses a 24-unit canvas. Use the same silhouette for the preview action and the extension tile. Run `python tools/export-icons.py` after editing the mark. Inspect the 16 px export at actual size before release.

Drive owns the surrounding interface. Render the 20 px glyph in a 44 px circular target, inset 24 px from the bottom and right of the viewport. Allow dragging with a 6 px movement threshold and retain the dropped position for the tab session. Provide a localized tooltip and accessible name. Use the forest green (#254f40) and mint (#d7eade) pair for action feedback. Use a white card above a translucent neutral backdrop. Author-designed reports retain their own palettes and typography.

Use system sans-serif, a 16 px medium-weight filename, 15 px action labels and 12–13 px secondary text. Use 4 px spacing increments, 40 px toolbar icon targets and a visible 2 px keyboard focus ring. The reading surface expands to the viewport on narrow screens. Keep branding on the extension tile and file action. The viewer toolbar contains navigation, the filename and actions needed for the open file.
