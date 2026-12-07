# How to preview an HTML file in Google Drive without downloading it

If Google Drive shows your HTML report as source code, you can read the rendered report in your Drive folder with [DmonPeek for Google Drive](https://chromewebstore.google.com/detail/dmonpeek-for-google-drive/ncfadfeifcpfhlgfpocmbaollhaobfhk?utm_source=github_guide&utm_medium=referral&utm_campaign=dmonpeek_launch) in desktop Chrome. This is for viewing a file that already lives in Drive, not for publishing a website or changing how a shared link opens for other people.

![The HTML source of field-report.html beside the formatted DmonPeek table, showing East Inlet at 15.2 °C](dmonpeek-html-preview-comparison.png)

The comparison uses one synthetic report. The right panel is a screenshot from the extension's local browser test.

## Try it with a sample report

1. Install DmonPeek from the Chrome Web Store and refresh your Google Drive tab.
2. Double-click your `.html` or `.htm` file in Drive. You can also select the file and click the DmonPeek leaf-eye icon.
3. Read the report in the preview card. Press **Esc** to return to the same folder.

Don't have a report handy? Open the [sample field report on GitHub](https://github.com/QSothoth/dmonpeek/blob/84278e31297bcd26b529bb03558d3e31e150aba0/tests/fixtures/field-report.html), select **Download raw file**, and upload that sample to Drive once. Open it there and look for **North Sound field survey** and the **Station observations** table. This one-time sample download is only for the demo; you don't have to download reports already stored in Drive.

## If parts of the report are missing

Export a **single self-contained HTML file** with styles and images embedded. If an automated job generates a daily report, save its original `.html` output to Drive. A report that relies on a CDN or a sibling folder for styles, scripts or images may look incomplete. The HTML file limit is 8 MiB.

The viewer starts in static mode. For a report you created or trust, **Enable interaction** lets its inline scripts run. It does not load external libraries or nearby Drive files.

## Keep an n8n report as HTML in Google Drive

Already generating an HTML report in n8n? Save it as a file, not as a Google Doc. If your workflow already has a binary HTML output, configure the Google Drive node to use **File → Upload**. Set **Input Data Field Name** to that binary property and **File Name** to a dated name such as `research-report-2026-12-07.html` if you archive a new report each day. If the workflow outputs only a text field, first convert the HTML to a binary file with MIME type `text/html`. See the [n8n Drive upload options](https://docs.n8n.io/integrations/builtin/app-nodes/n8n-nodes-base.googledrive/file-operations/#upload-a-file).

Check that Drive shows an actual `.html` file before trying to preview it. This is useful when you save a new report every day and want to read it without downloading another copy. If you only need a fixed snapshot to send to someone else, PDF may be simpler.

## If you need to share the rendered report

DmonPeek changes the viewer in your desktop Chrome, not the contents or permissions of your Drive link. Recipients without the extension won't see its preview. For a read-only report that anyone with access can open, export a PDF. If people need to use the interactive page, use an appropriate web host with the access controls the report requires.

If your report doesn't open as expected, [report a reproducible issue](https://github.com/QSothoth/dmonpeek/issues/new) with the export tool, file size and a small synthetic example. Please don't share private Drive links or actual report data.
