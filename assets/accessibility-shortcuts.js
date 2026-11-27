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

  const mobileDockQuery = window.matchMedia('(max-width: 640px)');
  const mobileMenuId = 'adt-mobile-accessibility-menu';
  let bypassSettingsTrigger = false;
  let mobileToolReturnPending = false;

  const dockControlFor = (terms) => Array.from(
    document.querySelectorAll('button[data-dock-trigger]')
  ).find((element) => {
    const name = [
      element.getAttribute('aria-label'),
      element.getAttribute('title'),
      element.textContent
    ].filter(Boolean).join(' ').toLowerCase();
    return terms.some((term) => name.includes(term));
  });

  const mobileAccessibilityTrigger = () => dockControlFor(['accessibility menu']);

  const installMobileDockStyles = () => {
    if (document.getElementById('adt-mobile-dock-styles')) return;
    const style = document.createElement('style');
    style.id = 'adt-mobile-dock-styles';
    style.textContent = `
      #${mobileMenuId}[hidden] { display: none !important; }
      #${mobileMenuId} {
        position: fixed;
        right: 0.5rem;
        bottom: 4.5rem;
        z-index: 80;
        width: min(15rem, calc(100vw - 1rem));
        padding: 0.5rem;
        border: 1px solid rgb(148 163 184 / 0.65);
        border-radius: 0.75rem;
        background: Canvas;
        color: CanvasText;
        box-shadow: 0 0.75rem 2rem rgb(15 23 42 / 0.3);
      }
      #${mobileMenuId} h2 {
        margin: 0;
        padding: 0.5rem 0.75rem;
        font-size: 1rem;
        font-weight: 700;
      }
      #${mobileMenuId} button {
        display: flex;
        width: 100%;
        min-height: 2.75rem;
        align-items: center;
        justify-content: flex-start;
        padding: 0.625rem 0.75rem;
        border: 0;
        border-radius: 0.5rem;
        background: transparent;
        color: inherit;
        font: inherit;
        text-align: left;
        cursor: pointer;
      }
      #${mobileMenuId} button:hover { background: rgb(148 163 184 / 0.18); }
      #${mobileMenuId} button:focus-visible {
        outline: 3px solid #2563eb;
        outline-offset: 1px;
      }
      @media (max-width: 640px) {
        button[data-dock-trigger][aria-label="Main Menu"] {
          flex: 0 0 2.75rem !important;
          width: 2.75rem !important;
          min-width: 2.75rem !important;
          max-width: 2.75rem !important;
          justify-content: center !important;
          gap: 0 !important;
          padding-left: 0 !important;
          padding-right: 0 !important;
        }
        button[data-dock-trigger][aria-label="Main Menu"] > span {
          display: none !important;
        }
        button[data-dock-trigger][aria-label="Glossary"],
        button[data-dock-trigger][aria-label$="text to speech"],
        button[data-dock-trigger][aria-label="Sign language"],
        button[data-dock-trigger][aria-label="Language"] {
          display: none !important;
        }
        button[data-dock-trigger][aria-label="Accessibility menu"] {
          display: flex !important;
          flex: 0 0 2.75rem !important;
        }
        div:has(> button[data-dock-trigger][aria-label="Accessibility menu"]) {
          flex: 0 0 2.75rem !important;
          width: 2.75rem !important;
          min-width: 2.75rem !important;
          max-width: 2.75rem !important;
          gap: 0 !important;
          padding-left: 0 !important;
        }
      }
    `;
    document.head.appendChild(style);
  };

  const closeMobileAccessibilityMenu = (restoreFocus = true) => {
    const panel = document.getElementById(mobileMenuId);
    if (!panel || panel.hidden) return false;
    panel.hidden = true;
    const trigger = mobileAccessibilityTrigger();
    trigger?.setAttribute('aria-expanded', 'false');
    if (restoreFocus) trigger?.focus();
    return true;
  };

  const activateMobileTool = (terms, settings = false) => {
    const control = settings ? mobileAccessibilityTrigger() : dockControlFor(terms);
    closeMobileAccessibilityMenu(false);
    if (!control) return;
    mobileToolReturnPending = true;
    if (settings) bypassSettingsTrigger = true;
    control.click();
  };

  const ensureMobileAccessibilityMenu = () => {
    let panel = document.getElementById(mobileMenuId);
    if (panel) return panel;
    panel = document.createElement('div');
    panel.id = mobileMenuId;
    panel.hidden = true;
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Accessibility menu');
    panel.innerHTML = `
      <h2>Accessibility menu</h2>
      <button type="button" data-adt-mobile-tool="glossary">Glossary</button>
      <button type="button" data-adt-mobile-tool="speech">Text to speech</button>
      <button type="button" data-adt-mobile-tool="sign">Sign language</button>
      <button type="button" data-adt-mobile-tool="language">Language</button>
      <button type="button" data-adt-mobile-tool="settings">Settings</button>
    `;
    const actions = {
      glossary: () => activateMobileTool(['glossary']),
      speech: () => activateMobileTool(['text to speech']),
      sign: () => activateMobileTool(['sign language']),
      language: () => activateMobileTool(['language']),
      settings: () => activateMobileTool([], true)
    };
    panel.querySelectorAll('[data-adt-mobile-tool]').forEach((button) => {
      button.addEventListener('click', () => actions[button.dataset.adtMobileTool]?.());
    });
    document.body.appendChild(panel);
    return panel;
  };

  const openMobileAccessibilityMenu = () => {
    installMobileDockStyles();
    const panel = ensureMobileAccessibilityMenu();
    const trigger = mobileAccessibilityTrigger();
    mobileToolReturnPending = false;
    panel.hidden = false;
    trigger?.setAttribute('aria-expanded', 'true');
    panel.querySelector('button')?.focus();
  };

  installMobileDockStyles();

  document.addEventListener('click', (event) => {
    const trigger = event.target.closest?.('button[data-dock-trigger][aria-label="Accessibility menu"]');
    if (trigger && mobileDockQuery.matches) {
      if (bypassSettingsTrigger) {
        bypassSettingsTrigger = false;
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      const panel = ensureMobileAccessibilityMenu();
      if (panel.hidden) openMobileAccessibilityMenu();
      else closeMobileAccessibilityMenu();
      return;
    }
    const panel = document.getElementById(mobileMenuId);
    if (mobileDockQuery.matches && panel && !panel.hidden && !panel.contains(event.target)) {
      closeMobileAccessibilityMenu(false);
    }
  }, true);

  document.addEventListener('focusin', (event) => {
    if (!mobileDockQuery.matches || !event.target.matches?.(
      'button[data-dock-trigger][aria-label="Glossary"], '
      + 'button[data-dock-trigger][aria-label$="text to speech"], '
      + 'button[data-dock-trigger][aria-label="Sign language"], '
      + 'button[data-dock-trigger][aria-label="Language"]'
    )) return;
    const hiddenControl = event.target;
    requestAnimationFrame(() => {
      if (document.activeElement === hiddenControl) {
        mobileToolReturnPending = false;
        mobileAccessibilityTrigger()?.focus();
      }
    });
  });

  mobileDockQuery.addEventListener('change', (event) => {
    if (!event.matches) closeMobileAccessibilityMenu(false);
  });

  document.addEventListener('keydown', (event) => {
    const mobilePanel = document.getElementById(mobileMenuId);
    if (event.key === 'Tab' && mobilePanel && !mobilePanel.hidden) {
      const buttons = Array.from(mobilePanel.querySelectorAll('button'));
      const current = buttons.indexOf(document.activeElement);
      if (event.shiftKey && current <= 0) {
        event.preventDefault();
        buttons.at(-1)?.focus();
      } else if (!event.shiftKey && current === buttons.length - 1) {
        event.preventDefault();
        buttons[0]?.focus();
      }
      return;
    }
    if (event.ctrlKey || event.altKey || event.metaKey || isTyping(event.target)) return;
    const key = event.key.toLowerCase();
    const actions = {
      x: ['main menu', 'table of contents', 'contents'],
      a: ['settings', 'accessibility'],
      l: ['language', 'translation']
    };

    if (event.key === 'Escape') {
      if (closeMobileAccessibilityMenu()) {
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      if (mobileDockQuery.matches && mobileToolReturnPending) {
        window.setTimeout(() => {
          mobileToolReturnPending = false;
          mobileAccessibilityTrigger()?.focus();
        }, 300);
      }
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
