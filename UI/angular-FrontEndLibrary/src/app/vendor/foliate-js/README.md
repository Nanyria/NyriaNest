# foliate-js (copied in)

The in-app EPUB reader (#27) uses [foliate-js](https://github.com/johnfactotum/foliate-js) by John Factotum, MIT licence (`LICENSE`). It isn't published on npm, so its files are copied here.

- **Commit:** `78914aef4466eb960965702401634c2cb348e9b1` (2026-05-01)
- **Copied unchanged:** `view.js` and the modules it imports (`epub.js`, `epubcfi.js`, `paginator.js`, `fixed-layout.js`, `progress.js`, `overlayer.js`, `text-walker.js`, `comic-book.js`, `fb2.js`, `mobi.js`, `search.js`, `tts.js`, `vendor/zip.js`, `vendor/fflate.js`). The build needs every module `view.js` imports, even the ones for other formats; they become separate chunks that are only loaded for those formats.
- **Ours:**
  - `pdf.js` is a stand-in that refuses PDF files, so the 13 MB `vendor/pdfjs` isn't needed.
  - `view.d.ts` types the parts of `View` the app uses.

**To update:** copy the same files from a newer commit, keep our `pdf.js` and `view.d.ts`, change the commit above, and check the reader in the browser.

**Security:** EPUB files can contain scripts, and foliate-js's iframe sandbox can't stop them (its README, "Security"). The app's Content-Security-Policy has to block scripts except the app's own.
