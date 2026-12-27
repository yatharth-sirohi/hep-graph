// header-menus.js — the header's Browse and Menu popovers. Each is a disclosure (a button with
// aria-expanded over plain buttons and links in normal Tab order), not an ARIA menu.
//
// Opening one closes the other; `onOpen` closes what else floats (the Key, the save-image
// dialog). A press outside, focus leaving or Escape closes it. Escape returns focus to the
// button and goes no further, so nothing behind closes. Choosing a row closes the popover and
// puts focus on its button first, so whatever the row opens remembers a control that is still
// on screen; Projector mode and Copy share link stay open, because their result shows in the row.
//
// On a phone phone.js moves the rows into its sheet; these listeners are on the popovers, so
// they do not follow.

const STAYS = '#theme-btn, #share-link, #share-status, #kit-add-btn, #kit-status';

// The header's openers that have something floating over the page while aria-expanded is true:
// Browse, Map key, Menu (the phone's too), Start and its help row, Save image, the search list.
// Not Filters: its drawer stays open beside the map and the records.
const FLOATING = ['browse-btn', 'key-btn', 'menu-btn', 'phone-filters-btn', 'start-here-link', 'help-btn',
  'export-btn', 'atlas-search'].map((id) => `#${id}[aria-expanded="true"]`).join(', ');

/** True while the reader has one of those open. Something that only now finished loading (a view,
 * a record, the map's drawer) must not take focus then: focus leaving closes the menu. */
export function headerPopupOpen() {
  return !!document.querySelector(FLOATING);
}

export function createHeaderMenus({ pairs, onOpen }) {
  const menus = pairs.map(([buttonId, popoverId]) => ({
    button: document.getElementById(buttonId),
    popover: document.getElementById(popoverId),
  })).filter((menu) => menu.button && menu.popover);

  function setOpen(menu, open, { restoreFocus = false } = {}) {
    if (open === !menu.popover.hidden) return;
    const hadFocus = menu.popover.contains(document.activeElement);
    menu.popover.hidden = !open;
    menu.button.setAttribute('aria-expanded', String(open));
    if (!open && restoreFocus && hadFocus) menu.button.focus({ preventScroll: true });
  }

  const closeAll = (except = null) => { for (const menu of menus) if (menu !== except) setOpen(menu, false); };

  for (const menu of menus) {
    const { button, popover } = menu;
    button.addEventListener('click', () => {
      if (!popover.hidden) { setOpen(menu, false); return; }
      closeAll(menu);
      if (onOpen) onOpen(button);
      setOpen(menu, true);
    });
    const chosen = (event) => {
      const row = event.target.closest('button, a');
      return row && popover.contains(row) && !row.closest(STAYS) ? row : null;
    };
    // Before the row's own handler runs: what it opens takes focus back to this button.
    popover.addEventListener('click', (event) => {
      if (chosen(event)) button.focus({ preventScroll: true });
    }, true);
    popover.addEventListener('click', (event) => { if (chosen(event)) setOpen(menu, false); });
    // Enter or Space on a row belongs to the row (a presenter tour also listens for them).
    popover.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
    });
    // Focus moving on to something else closes it. `relatedTarget` is null when nothing
    // focusable was pressed (the outside press below answers that) or a row was rewritten.
    for (const node of [button, popover]) {
      node.addEventListener('focusout', (event) => {
        const next = event.relatedTarget;
        if (next && next !== button && !popover.contains(next)) setOpen(menu, false);
      });
    }
  }

  document.addEventListener('pointerdown', (event) => {
    for (const menu of menus) {
      if (!menu.popover.hidden && !menu.popover.contains(event.target) && !menu.button.contains(event.target)) setOpen(menu, false);
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    const open = menus.find((menu) => !menu.popover.hidden);
    if (!open) return;
    event.stopImmediatePropagation();
    setOpen(open, false);
    open.button.focus({ preventScroll: true });
  }, true);

  // Browse says which list is open, once its own buttons are not on screen to show it.
  const views = document.getElementById('mode-buttons');
  const browse = document.getElementById('browse-btn');
  if (views && browse) {
    const sync = () => {
      const active = views.querySelector('.mode-toggle.is-active');
      const mode = active && active.dataset.mode ? active.textContent.trim() : '';
      browse.classList.toggle('has-mode', !!mode);
      if (mode) browse.setAttribute('aria-label', `Browse, showing ${mode}`);
      else browse.removeAttribute('aria-label');
    };
    new MutationObserver(sync).observe(views, { subtree: true, attributes: true, attributeFilter: ['class'] });
    sync();
  }

  return {
    close(id) {
      const menu = menus.find((m) => m.button.id === id || m.popover.id === id);
      if (menu) setOpen(menu, false, { restoreFocus: true });
    },
    closeAll: () => closeAll(),
  };
}
