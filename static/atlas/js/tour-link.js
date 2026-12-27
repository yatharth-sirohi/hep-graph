// Native learning links shared by panels and views; one tour player.
import { ATLAS_ROOT, VISIT_PARAMS, isPlainClick, routeHref, routeOf, routePath, visitParams } from './address.js';

// Preserve an authored Atlas destination while carrying only visit settings.
export function visitHref(href, search = '') {
  const target = new URL(href, `https://atlas.invalid${ATLAS_ROOT}`);
  const context = visitParams(search);
  for (const key of VISIT_PARAMS) {
    target.searchParams.delete(key);
    if (context.has(key)) target.searchParams.set(key,context.get(key));
  }
  return `${routePath(routeOf(target))}${target.search}`;
}

export function tourStepHref(slug, step, search = '') {
  return routeHref({ type: 'tour', slug }, { step }, search);
}

export function resultEvidenceHref(slug, search = '') {
  // Only the visit's settings: a copied link must not inherit a lab's inputs.
  return routeHref({ type: 'result', slug }, null, search);
}

export function mapStepHref(slug, year, proton, search = '') {
  return routeHref({ type: 'map', slug }, { y: year, proton }, search);
}

function nativeLearningLink(href, text, patch, navigate, marker) {
  const link = document.createElement('a');
  link.className = 'entity-link';
  link.setAttribute(marker, '');
  link.setAttribute('href', href);
  link.textContent = text;
  // Native activation wins over presenter navigation, except when any key must
  // first dismiss the presenter's black/white screen.
  link.addEventListener('keydown', event => {
    if (event.key !== 'Enter') return;
    const blank = document.getElementById('tour-blank');
    if (!blank || blank.hidden) event.stopPropagation();
  });
  link.addEventListener('click', event => {
    if (!isPlainClick(event)) return;
    event.preventDefault();
    navigate(patch);
  });
  return link;
}

export function createTourStepLink(slug, step, text, navigate) {
  return nativeLearningLink(tourStepHref(slug,step,window.location.search),text,
    {entity:{type:'tour',slug},step},navigate,'data-tour-step-link');
}

export function createResultEvidenceLink(slug, text, navigate) {
  return nativeLearningLink(resultEvidenceHref(slug,window.location.search),text,
    {entity:{type:'result',slug}},navigate,'data-result-evidence-link');
}

export function createMapStepLink(slug, year, proton, text, navigate) {
  return nativeLearningLink(mapStepHref(slug,year,proton,window.location.search),text,
    {entity:{type:'map',slug},year,range:null,proton,levels:null,sel:null},navigate,'data-map-step-link');
}

// Registered once by panels.init. Theme events precede their URL patch and do
// not remount panels/views; update live links without retaining detached nodes.
export function syncTourLinkThemes(event) {
  const theme = event.detail?.theme;
  if (!['projector', 'standard'].includes(theme)) return;
  for (const link of document.querySelectorAll('a[href^="/atlas"]')) {
    // By the attribute: a link drawn in SVG has no string in `.href`.
    const url = new URL(link.getAttribute('href'), window.location.origin);
    if (!link.hasAttribute('data-start-link') && !routeOf(url)) continue; // the About page, a file
    url.searchParams.set('theme', theme);
    link.setAttribute('href', `${url.pathname}${url.search}`);
  }
}
