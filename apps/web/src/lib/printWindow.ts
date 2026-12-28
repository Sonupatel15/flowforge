/**
 * Shows printable HTML in a pop-up and opens the print dialog from this page.
 *
 * A pop-up opened with window.open('') inherits the site's Content-Security-Policy, which blocks
 * the inline `<script>` the printable HTML carries for when it is downloaded instead. The scripts
 * are removed here and printing is started from the app, so it works with and without the policy.
 */
export function writeAndPrint(win: Window, html: string): void {
  win.document.open();
  win.document.write(html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ''));
  win.document.close();
  const print = (): void => {
    window.setTimeout(() => {
      try {
        win.focus();
        win.print();
      } catch (error) {
        console.warn('[flowforge] Could not open the print dialog:', error);
      }
    }, 250);
  };
  if (win.document.readyState === 'complete') {
    print();
  } else {
    win.addEventListener('load', print, { once: true });
  }
}
