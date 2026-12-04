# DmonPeek privacy policy

DmonPeek reads the identifier and filename of the supported Google Drive item you select or open. Opening a supported file from a folder or a direct file link requests its contents from Google's Drive download service using your existing Google session. The extension parses the bytes in browser memory and displays a sandboxed preview.

For up to one minute, the current tab can reuse its last rendered preview when you reopen the same file. Reload file requests a fresh copy. Leaving the page discards the in-memory copy. The extension has no application server, advertising, analytics, account system or persistent file cache. It makes no requests to the publisher. The preview blocks external images, fonts, scripts and stylesheets. For HTML, Enable interaction runs the selected file’s embedded scripts in a nested opaque sandbox. The document receives no extension API, Drive credentials or parent DOM access. The reader restricts networking and disables popups, form submission and top-level navigation. Switching back to static preview destroys that document. Closing the viewer removes the document from the interface. Your browser and Google continue to handle the Drive session under their own policies.

Host access to drive.google.com supplies the preview action. Access to drive.usercontent.google.com allows the background worker to read the selected file. The extension has no capability to edit or share files.

Questions can be filed in the project's public issue tracker. Please use synthetic examples and keep personal files out of public issues.
