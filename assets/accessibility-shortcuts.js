/* Keyboard access repairs from the ADT validation matrix.
 * X opens the table of contents, A opens settings, L opens language, and
 * Escape closes the currently open accessibility panel. The handler finds
 * the reader's controls by their accessible label, so it works with the
 * runtime's translated and responsive interface variants.
 */
(() => {
  'use strict';

  const isTyping = (node) => node && (
    node.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/i.test(node.tagName)
  );

  const controlFor = (terms) => Array.from(document.querySelectorAll('button, [role="button"]'))
    .find((element) => {
      const name = [
        element.getAttribute('aria-label'),
        element.getAttribute('title'),
        element.textContent
      ].filter(Boolean).join(' ').toLowerCase();
      return terms.some((term) => name.includes(term));
    });

  const activate = (terms) => {
    const control = controlFor(terms);
    if (!control) return false;
    control.click();
    return true;
  };

  document.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.altKey || event.metaKey || isTyping(event.target)) return;
    const key = event.key.toLowerCase();
    const actions = {
      x: ['main menu', 'table of contents', 'contents'],
      a: ['settings', 'accessibility'],
      l: ['language', 'translation']
    };

    if (event.key === 'Escape') {
      if (activate(['close accessibility', 'close panel', 'close'])) event.preventDefault();
      return;
    }
    if (actions[key] && activate(actions[key])) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }, true);

  // The reader runtime renders its glossary in a popover with dialog
  // semantics. Give both the term list and term-detail view a stable,
  // meaningful accessible name without modifying the compiled runtime.
  const labelGlossaryDialogs = () => {
    document.querySelectorAll('[role="dialog"][data-slot="popover-content"]').forEach((dialog) => {
      const details = dialog.querySelector('[role="region"][aria-label="Glossary term details"]');
      const heading = details?.querySelector('h4')?.textContent?.trim();
      const glossaryHeading = Array.from(dialog.querySelectorAll('h1, h2, h3, h4, h5, h6'))
        .some((element) => element.textContent.trim().toLowerCase() === 'glossary');
      const dialogHeading = dialog.querySelector('h1, h2, h3, h4, h5, h6')?.textContent?.trim();
      if (details) dialog.setAttribute('aria-label', heading ? `Glossary: ${heading}` : 'Glossary term details');
      else if (glossaryHeading) dialog.setAttribute('aria-label', 'Glossary');
      else if (dialogHeading?.toLowerCase() === 'contents') dialog.setAttribute('aria-label', 'Contents');
    });
  };

  labelGlossaryDialogs();
  new MutationObserver(labelGlossaryDialogs).observe(document.documentElement, {
    childList: true,
    subtree: true
  });
})();
