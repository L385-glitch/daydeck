import { PHONE_MAX } from './util.js';

// Svelte action: make an element reach down to the bottom of the screen
// (minus the phone tab bar), like the Calendar page's grid. Re-measured on
// resize and whenever the page above it changes height (e.g. the timer bar
// appears).
export function fillHeight(node, { gap = 20, min = 420 } = {}) {
  let last = -1;
  const measure = () => {
    const top = node.getBoundingClientRect().top + window.scrollY; // from the top of the page
    const phoneBar = window.innerWidth <= PHONE_MAX ? 80 : 0; // md:hidden bottom tab bar
    const h = Math.max(min, Math.round(window.innerHeight - top - gap - phoneBar));
    if (h !== last) {
      last = h;
      node.style.height = `${h}px`;
    }
  };
  measure();
  const ro = new ResizeObserver(() => requestAnimationFrame(measure));
  ro.observe(document.body);
  window.addEventListener('resize', measure);
  return {
    destroy() {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    },
  };
}
