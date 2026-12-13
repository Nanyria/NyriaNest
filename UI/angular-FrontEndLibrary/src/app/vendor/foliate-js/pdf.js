// NyriaNest's own stand-in for foliate-js's pdf.js (see README.md): view.js imports it for PDF
// files, and the real one needs pdf.js (13 MB). NyriaNest only reads EPUB.
export const makePDF = async () => {
    throw new Error('PDF files are not supported.')
}
